import type { BaselineParams } from "../../src/shared/stats";
import { DEFAULT_BASELINE, sanitizeBaselineParams } from "../../src/shared/stats";
import type { AppSettings, LdapSettings } from "../../src/shared/api";
import { decryptSecret, encryptSecret } from "./crypto";
import { asString, now, type Db } from "./db";
import { loadSecret } from "./config";

export interface LdapConfig extends Omit<LdapSettings, "hasBindPassword"> {
  bindPassword: string;
}

const DEFAULT_LDAP: Omit<LdapConfig, "bindPassword"> & { bindPassword: string } = {
  enabled: false,
  url: "",
  bindDn: "",
  baseDn: "",
  userFilter: "(|(sAMAccountName={username})(mail={username}))",
  displayNameAttr: "displayName",
  departmentAttr: "department",
  emailAttr: "mail",
  titleAttr: "title",
  tlsRejectUnauthorized: false,
  adminGroup: "",
  bindPassword: "",
};

let secretCache: string | null = null;

function secret(): string {
  if (!secretCache) secretCache = loadSecret();
  return secretCache;
}

export function getSetting<T>(db: Db, key: string, fallback: T): T {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
  if (!row) return fallback;
  const raw = asString(row.value, "");
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function setSetting(db: Db, key: string, value: unknown) {
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(key, JSON.stringify(value), now());
}

export function seedSettings(db: Db) {
  const defaults: Record<string, unknown> = {
    "ldap.enabled": DEFAULT_LDAP.enabled,
    "ldap.url": DEFAULT_LDAP.url,
    "ldap.bindDn": DEFAULT_LDAP.bindDn,
    "ldap.bindPassword": "",
    "ldap.baseDn": DEFAULT_LDAP.baseDn,
    "ldap.userFilter": DEFAULT_LDAP.userFilter,
    "ldap.displayNameAttr": DEFAULT_LDAP.displayNameAttr,
    "ldap.departmentAttr": DEFAULT_LDAP.departmentAttr,
    "ldap.emailAttr": DEFAULT_LDAP.emailAttr,
    "ldap.titleAttr": DEFAULT_LDAP.titleAttr,
    "ldap.tlsRejectUnauthorized": DEFAULT_LDAP.tlsRejectUnauthorized,
    "ldap.adminGroup": DEFAULT_LDAP.adminGroup,
    "stats.baseline": DEFAULT_BASELINE,
  };
  const insert = db.prepare("INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)");
  for (const [key, value] of Object.entries(defaults)) insert.run(key, JSON.stringify(value), now());

  // Optional first-boot bootstrap. Existing admin-edited values always win.
  bootstrapFromEnv(db, "ldap.url", "LDAP_URL");
  bootstrapFromEnv(db, "ldap.bindDn", "LDAP_BIND_DN");
  bootstrapFromEnv(db, "ldap.baseDn", "LDAP_BASE_DN");
  bootstrapFromEnv(db, "ldap.userFilter", "LDAP_USER_FILTER");
  const enabled = process.env.LDAP_ENABLED;
  if (enabled === "true" || enabled === "1") {
    if (!getSetting(db, "ldap.enabled", false)) setSetting(db, "ldap.enabled", true);
  }
  const bindPassword = process.env.LDAP_BIND_PASSWORD?.trim();
  if (bindPassword && !getSetting<string>(db, "ldap.bindPassword", "")) {
    setSetting(db, "ldap.bindPassword", encryptSecret(bindPassword, secret()));
  }
}

function bootstrapFromEnv(db: Db, key: string, envName: string) {
  const value = process.env[envName]?.trim();
  if (!value) return;
  if (getSetting<string>(db, key, "").trim() !== "") return;
  setSetting(db, key, value);
}

export function loadLdapConfig(db: Db): LdapConfig {
  return {
    enabled: getSetting(db, "ldap.enabled", false),
    url: getSetting(db, "ldap.url", ""),
    bindDn: getSetting(db, "ldap.bindDn", ""),
    baseDn: getSetting(db, "ldap.baseDn", ""),
    userFilter: getSetting(db, "ldap.userFilter", DEFAULT_LDAP.userFilter),
    displayNameAttr: getSetting(db, "ldap.displayNameAttr", DEFAULT_LDAP.displayNameAttr),
    departmentAttr: getSetting(db, "ldap.departmentAttr", DEFAULT_LDAP.departmentAttr),
    emailAttr: getSetting(db, "ldap.emailAttr", DEFAULT_LDAP.emailAttr),
    titleAttr: getSetting(db, "ldap.titleAttr", DEFAULT_LDAP.titleAttr),
    tlsRejectUnauthorized: getSetting(db, "ldap.tlsRejectUnauthorized", false),
    adminGroup: getSetting(db, "ldap.adminGroup", ""),
    bindPassword: decryptSecret(getSetting<string>(db, "ldap.bindPassword", ""), secret()),
  };
}

export function publicLdapSettings(config: LdapConfig): LdapSettings {
  return {
    enabled: config.enabled,
    url: config.url,
    bindDn: config.bindDn,
    baseDn: config.baseDn,
    userFilter: config.userFilter,
    displayNameAttr: config.displayNameAttr,
    departmentAttr: config.departmentAttr,
    emailAttr: config.emailAttr,
    titleAttr: config.titleAttr,
    tlsRejectUnauthorized: config.tlsRejectUnauthorized,
    adminGroup: config.adminGroup,
    hasBindPassword: config.bindPassword.trim().length > 0,
  };
}

export function getBaselineParams(db: Db): BaselineParams {
  return sanitizeBaselineParams(getSetting<Partial<BaselineParams>>(db, "stats.baseline", DEFAULT_BASELINE));
}

export function setBaselineParams(db: Db, input: Partial<BaselineParams>): BaselineParams {
  const next = sanitizeBaselineParams(input);
  setSetting(db, "stats.baseline", next);
  return next;
}

export function getAppSettings(db: Db): AppSettings {
  return {
    ldap: publicLdapSettings(loadLdapConfig(db)),
    baseline: getBaselineParams(db),
  };
}

export interface LdapSettingsInput extends Partial<Omit<LdapSettings, "hasBindPassword">> {
  bindPassword?: string;
}

export function saveLdapSettings(db: Db, input: LdapSettingsInput): LdapSettings {
  const current = loadLdapConfig(db);
  const next: LdapConfig = {
    ...current,
    enabled: input.enabled ?? current.enabled,
    url: (input.url ?? current.url).trim(),
    bindDn: (input.bindDn ?? current.bindDn).trim(),
    baseDn: (input.baseDn ?? current.baseDn).trim(),
    userFilter: (input.userFilter ?? current.userFilter).trim(),
    displayNameAttr: (input.displayNameAttr ?? current.displayNameAttr).trim(),
    departmentAttr: (input.departmentAttr ?? current.departmentAttr).trim(),
    emailAttr: (input.emailAttr ?? current.emailAttr).trim(),
    titleAttr: (input.titleAttr ?? current.titleAttr).trim(),
    tlsRejectUnauthorized: input.tlsRejectUnauthorized ?? current.tlsRejectUnauthorized,
    adminGroup: (input.adminGroup ?? current.adminGroup).trim(),
  };

  if (input.bindPassword !== undefined && input.bindPassword !== "" && input.bindPassword !== "******") {
    next.bindPassword = input.bindPassword;
  }

  if (next.enabled) {
    if (!next.url) throw new Error("启用 LDAP 前请填写服务器地址");
    if (!/^ldaps?:\/\//i.test(next.url)) throw new Error("LDAP 地址必须以 ldap:// 或 ldaps:// 开头");
    if (!next.bindDn) throw new Error("启用 LDAP 前请填写 Bind DN");
    if (!next.baseDn) throw new Error("启用 LDAP 前请填写 Base DN");
    if (!next.userFilter.includes("{username}")) throw new Error("用户过滤器必须包含 {username}");
    if (!next.bindPassword) throw new Error("启用 LDAP 前请填写 Bind 密码");
  }

  setSetting(db, "ldap.enabled", next.enabled);
  setSetting(db, "ldap.url", next.url);
  setSetting(db, "ldap.bindDn", next.bindDn);
  setSetting(db, "ldap.baseDn", next.baseDn);
  setSetting(db, "ldap.userFilter", next.userFilter);
  setSetting(db, "ldap.displayNameAttr", next.displayNameAttr);
  setSetting(db, "ldap.departmentAttr", next.departmentAttr);
  setSetting(db, "ldap.emailAttr", next.emailAttr);
  setSetting(db, "ldap.titleAttr", next.titleAttr);
  setSetting(db, "ldap.tlsRejectUnauthorized", next.tlsRejectUnauthorized);
  setSetting(db, "ldap.adminGroup", next.adminGroup);
  if (next.bindPassword !== current.bindPassword) {
    setSetting(db, "ldap.bindPassword", next.bindPassword ? encryptSecret(next.bindPassword, secret()) : "");
  }

  return publicLdapSettings(next);
}