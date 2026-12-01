import { Client, InvalidCredentialsError, type Entry } from "ldapts";
import type { LdapTestResult, LdapTestStage } from "../../src/shared/api";
import type { LdapConfig } from "./settings";

const OPERATION_TIMEOUT_MS = 8_000;

export interface LdapUser {
  username: string;
  displayName: string;
  email: string;
  department: string;
  title: string;
  dn: string;
  memberOf: string[];
  disabled: boolean;
}

/** RFC 4515 escaping for a value inserted into a search filter. */
export function escapeLdapFilter(value: string): string {
  return value
    .replace(/\\/g, "\\5c")
    .replace(/\*/g, "\\2a")
    .replace(/\(/g, "\\28")
    .replace(/\)/g, "\\29")
    .replace(/\0/g, "\\00");
}

function client(config: LdapConfig): Client {
  return new Client({
    url: config.url,
    timeout: OPERATION_TIMEOUT_MS,
    connectTimeout: OPERATION_TIMEOUT_MS,
    tlsOptions: { rejectUnauthorized: config.tlsRejectUnauthorized },
  });
}

async function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} 超时（${OPERATION_TIMEOUT_MS / 1000} 秒）`)), OPERATION_TIMEOUT_MS + 2_000);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function firstValue(entry: Entry, attribute: string): string {
  const value = entry[attribute];
  if (value === undefined) return "";
  if (Array.isArray(value)) {
    for (const item of value) {
      if (Buffer.isBuffer(item)) {
        const text = item.toString("utf8").trim();
        if (text) return text;
      } else if (typeof item === "string" && item.trim()) {
        return item.trim();
      }
    }
    return "";
  }
  if (Buffer.isBuffer(value)) return value.toString("utf8").trim();
  return String(value).trim();
}

function allValues(entry: Entry, attribute: string): string[] {
  const value = entry[attribute];
  if (value === undefined) return [];
  const list = Array.isArray(value) ? value : [value];
  return list
    .map((item) => (Buffer.isBuffer(item) ? item.toString("utf8") : String(item)).trim())
    .filter(Boolean);
}

function userFromEntry(entry: Entry, typedUsername: string, config: LdapConfig): LdapUser {
  const phonetic = firstValue(entry, "msDS-PhoneticDisplayName");
  const configured = firstValue(entry, config.displayNameAttr);
  const displayName = phonetic || configured || firstValue(entry, "displayName") || firstValue(entry, "cn") || typedUsername;
  const accountControl = Number(firstValue(entry, "userAccountControl") || "0");
  return {
    username: firstValue(entry, "sAMAccountName") || typedUsername,
    displayName,
    email: firstValue(entry, config.emailAttr) || firstValue(entry, "mail"),
    department: firstValue(entry, config.departmentAttr) || firstValue(entry, "department"),
    title: firstValue(entry, config.titleAttr) || firstValue(entry, "title"),
    dn: entry.dn,
    memberOf: allValues(entry, "memberOf"),
    disabled: Number.isFinite(accountControl) && (accountControl & 0x2) !== 0,
  };
}

function isConfigured(config: LdapConfig): boolean {
  return Boolean(config.url && config.bindDn && config.baseDn && config.userFilter.includes("{username}"));
}

function configurationProblem(config: LdapConfig): string | null {
  if (!config.url) return "未填写 LDAP 服务器地址";
  if (!/^ldaps?:\/\//i.test(config.url)) return "LDAP 地址必须以 ldap:// 或 ldaps:// 开头";
  if (!config.bindDn) return "未填写 Bind DN";
  if (!config.bindPassword) return "未填写 Bind 密码";
  if (!config.baseDn) return "未填写 Base DN";
  if (!config.userFilter.includes("{username}")) return "用户过滤器必须包含 {username}";
  return null;
}

function searchAttributes(config: LdapConfig): string[] {
  return [
    "sAMAccountName",
    "displayName",
    "msDS-PhoneticDisplayName",
    "cn",
    "mail",
    "department",
    "title",
    "userAccountControl",
    "memberOf",
    config.displayNameAttr,
    config.emailAttr,
    config.departmentAttr,
    config.titleAttr,
  ].filter((value, index, all) => value && all.indexOf(value) === index);
}

function stage(stages: LdapTestStage[], stageName: LdapTestStage["stage"], ok: boolean, message: string, detail?: string) {
  stages.push({ stage: stageName, ok, message, ...(detail ? { detail } : {}) });
  return ok;
}

/**
 * Authenticate a user with the classic admin-bind -> search -> user-bind flow.
 * Returns null for "user not found" or "wrong password"; throws for transport /
 * configuration problems so the caller can distinguish 401 from 503.
 */
export async function authenticateLdap(config: LdapConfig, typedUsername: string, password: string): Promise<LdapUser | null> {
  if (!isConfigured(config)) throw new Error("LDAP 配置不完整");
  const filter = config.userFilter.replace(/\{username\}/g, escapeLdapFilter(typedUsername));
  const admin = client(config);
  try {
    await withTimeout(admin.bind(config.bindDn, config.bindPassword), "LDAP 服务账号绑定");
    const { searchEntries } = await withTimeout(
      admin.search(config.baseDn, {
        scope: "sub",
        filter,
        attributes: searchAttributes(config),
        sizeLimit: 10,
      }),
      "LDAP 用户搜索",
    );
    if (!searchEntries.length) return null;

    const exact = searchEntries.find((entry) => firstValue(entry, "sAMAccountName").toLowerCase() === typedUsername.toLowerCase());
    const entry = exact ?? searchEntries[0];
    const user = userFromEntry(entry, typedUsername, config);
    if (user.disabled) return null;

    const userClient = client(config);
    try {
      await withTimeout(userClient.bind(user.dn, password), "LDAP 用户密码校验");
    } catch (error) {
      if (error instanceof InvalidCredentialsError) return null;
      throw error;
    } finally {
      await userClient.unbind().catch(() => undefined);
    }
    return user;
  } finally {
    await admin.unbind().catch(() => undefined);
  }
}

export async function testLdapConnection(config: LdapConfig): Promise<LdapTestResult> {
  const stages: LdapTestStage[] = [];
  const problem = configurationProblem(config);
  if (problem) {
    stage(stages, "config", false, problem);
    return { ok: false, stages };
  }
  stage(stages, "config", true, "配置字段完整");

  const admin = client(config);
  try {
    try {
      await withTimeout(admin.bind(config.bindDn, config.bindPassword), "LDAP 服务账号绑定");
      stage(stages, "adminBind", true, "服务账号绑定成功");
    } catch (error) {
      stage(stages, "adminBind", false, `服务账号绑定失败：${errorText(error)}`);
      return { ok: false, stages };
    }

    try {
      const { searchEntries } = await withTimeout(
        admin.search(config.baseDn, { scope: "base", filter: "(objectClass=*)", attributes: ["dn"], sizeLimit: 1 }),
        "LDAP Base DN 搜索",
      );
      stage(stages, "search", true, `Base DN 可访问（${searchEntries.length} 条）`);
    } catch (error) {
      stage(stages, "search", false, `Base DN 搜索失败：${errorText(error)}`);
      return { ok: false, stages };
    }

    stage(stages, "done", true, "连接测试通过");
    return { ok: true, stages };
  } finally {
    await admin.unbind().catch(() => undefined);
  }
}

export async function testLdapLogin(config: LdapConfig, username: string, password: string): Promise<LdapTestResult> {
  const stages: LdapTestStage[] = [];
  const problem = configurationProblem(config);
  if (problem) {
    stage(stages, "config", false, problem);
    return { ok: false, stages };
  }
  stage(stages, "config", true, "配置字段完整");

  const filter = config.userFilter.replace(/\{username\}/g, escapeLdapFilter(username));
  const admin = client(config);
  try {
    try {
      await withTimeout(admin.bind(config.bindDn, config.bindPassword), "LDAP 服务账号绑定");
      stage(stages, "adminBind", true, "服务账号绑定成功");
    } catch (error) {
      stage(stages, "adminBind", false, `服务账号绑定失败：${errorText(error)}`);
      return { ok: false, stages };
    }

    let user: LdapUser | null = null;
    try {
      const { searchEntries } = await withTimeout(
        admin.search(config.baseDn, { scope: "sub", filter, attributes: searchAttributes(config), sizeLimit: 10 }),
        "LDAP 用户搜索",
      );
      if (!searchEntries.length) {
        stage(stages, "search", false, "没有找到该用户，请检查 Base DN / 用户过滤器");
        return { ok: false, stages };
      }
      const exact = searchEntries.find((entry) => firstValue(entry, "sAMAccountName").toLowerCase() === username.toLowerCase());
      user = userFromEntry(exact ?? searchEntries[0], username, config);
      stage(stages, "search", true, `找到用户：${user.displayName}（${user.dn}）`);
    } catch (error) {
      stage(stages, "search", false, `用户搜索失败：${errorText(error)}`);
      return { ok: false, stages };
    }

    if (user.disabled) {
      stage(stages, "userBind", false, "该账号在 AD 中已禁用");
      return { ok: false, stages };
    }

    const userClient = client(config);
    try {
      await withTimeout(userClient.bind(user.dn, password), "LDAP 用户密码校验");
      stage(stages, "userBind", true, "用户密码校验成功");
    } catch (error) {
      stage(stages, "userBind", false, `用户密码校验失败：${errorText(error)}`);
      return { ok: false, stages };
    } finally {
      await userClient.unbind().catch(() => undefined);
    }

    stage(stages, "done", true, "LDAP 登录测试通过");
    return { ok: true, stages };
  } finally {
    await admin.unbind().catch(() => undefined);
  }
}

function errorText(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}