import type { IncomingMessage, ServerResponse } from "node:http";
import type { AuthUser, Role } from "../../src/shared/api";
import { asNullableNumber, asNumber, asString, now, type Db } from "./db";
import { hashPassword, randomToken, sha256, verifyPassword } from "./crypto";
import { COOKIE_SECURE, SESSION_DAYS, log, warn } from "./config";
import { clearCookie, clientIp, HttpError, parseCookies, setCookie } from "./http";
import { loadLdapConfig } from "./settings";
import { authenticateLdap, type LdapUser } from "./ldap";

export const SESSION_COOKIE = "clipmill_session";
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

export interface DbUser {
  id: number;
  username: string;
  passwordHash: string | null;
  displayName: string;
  email: string;
  department: string;
  title: string;
  role: Role;
  authSource: "local" | "ldap";
  isActive: boolean;
  passwordChangedAt: number | null;
  lastLoginAt: number | null;
}

function userFromRow(row: Record<string, unknown>): DbUser {
  return {
    id: asNumber(row.id),
    username: asString(row.username),
    passwordHash: (row.password_hash as string | null) ?? null,
    displayName: asString(row.display_name),
    email: asString(row.email),
    department: asString(row.department),
    title: asString(row.title),
    role: asString(row.role, "user") === "admin" ? "admin" : "user",
    authSource: asString(row.auth_source, "ldap") === "local" ? "local" : "ldap",
    isActive: asNumber(row.is_active, 1) !== 0,
    passwordChangedAt: asNullableNumber(row.password_changed_at),
    lastLoginAt: asNullableNumber(row.last_login_at),
  };
}

export function toAuthUser(user: DbUser): AuthUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    email: user.email,
    department: user.department,
    title: user.title,
    role: user.role,
    authSource: user.authSource,
    storageKey: user.username.toLowerCase(),
    usingDefaultPassword: user.role === "admin" && user.authSource === "local" && user.passwordChangedAt === null,
  };
}

export function findUserByUsername(db: Db, username: string): DbUser | null {
  const row = db.prepare("SELECT * FROM users WHERE username = ?").get(username);
  return row ? userFromRow(row) : null;
}

export function findUserById(db: Db, id: number): DbUser | null {
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  return row ? userFromRow(row) : null;
}

export function seedAdmin(db: Db) {
  const row = db.prepare("SELECT COUNT(*) AS n FROM users").get();
  const count = row ? asNumber(row.n) : 0;
  if (count > 0) return;
  const createdAt = now();
  db.prepare(
    `INSERT INTO users (username, password_hash, display_name, role, auth_source, is_active, password_changed_at, created_at)
     VALUES (?, ?, ?, 'admin', 'local', 1, NULL, ?)`,
  ).run("admin", hashPassword("clipmill"), "系统管理员", createdAt);
  warn("已创建初始管理员 admin / clipmill，请登录后立即修改密码");
}

export function createSession(db: Db, userId: number): { token: string; maxAgeSeconds: number } {
  const token = randomToken(32);
  const createdAt = now();
  const expiresAt = createdAt + SESSION_MS;
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(createdAt);
  db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)").run(
    sha256(token),
    userId,
    createdAt,
    expiresAt,
    createdAt,
  );
  return { token, maxAgeSeconds: Math.floor(SESSION_MS / 1000) };
}

export function setSessionCookie(res: ServerResponse, token: string, maxAgeSeconds: number) {
  setCookie(res, SESSION_COOKIE, token, maxAgeSeconds, COOKIE_SECURE);
}

export function clearSessionCookie(res: ServerResponse) {
  clearCookie(res, SESSION_COOKIE, COOKIE_SECURE);
}

export function getUserFromRequest(db: Db, req: IncomingMessage): AuthUser | null {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const hash = sha256(token);
  const row = db
    .prepare(
      `SELECT u.*, s.expires_at AS session_expires_at, s.last_seen_at AS session_last_seen_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(hash);
  if (!row) return null;

  const expiresAt = asNumber(row.session_expires_at);
  if (expiresAt <= now()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash);
    return null;
  }
  const user = userFromRow(row);
  if (!user.isActive) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash);
    return null;
  }
  const lastSeen = asNumber(row.session_last_seen_at);
  if (now() - lastSeen > 60 * 60 * 1000) {
    db.prepare("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?").run(now(), hash);
  }
  return toAuthUser(user);
}

export function destroySession(db: Db, req: IncomingMessage, res: ServerResponse) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
  clearSessionCookie(res);
}

/* Login throttling -------------------------------------------------- */

interface Attempt {
  count: number;
  resetAt: number;
}

const attempts = new Map<string, Attempt>();
const MAX_ATTEMPTS = 10;
const WINDOW_MS = 5 * 60 * 1000;

function attemptKey(ip: string, username: string) {
  return `${ip}|${username.toLowerCase()}`;
}

export function checkLoginRate(ip: string, username: string) {
  const key = attemptKey(ip, username);
  const entry = attempts.get(key);
  if (!entry) return;
  if (entry.resetAt <= now()) {
    attempts.delete(key);
    return;
  }
  if (entry.count >= MAX_ATTEMPTS) {
    const retryAfter = Math.ceil((entry.resetAt - now()) / 1000);
    throw new HttpError(429, "too_many_attempts", `尝试次数过多，请 ${retryAfter} 秒后再试`);
  }
}

function recordFailure(ip: string, username: string) {
  const key = attemptKey(ip, username);
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now()) {
    attempts.set(key, { count: 1, resetAt: now() + WINDOW_MS });
    return;
  }
  entry.count++;
}

function clearFailures(ip: string, username: string) {
  attempts.delete(attemptKey(ip, username));
}

/* Login ------------------------------------------------------------- */

export interface LoginResult {
  user: AuthUser;
  token: string;
  maxAgeSeconds: number;
}

export async function login(db: Db, usernameRaw: string, password: string, ip: string): Promise<LoginResult> {
  const username = usernameRaw.trim();
  if (!username || !password) throw new HttpError(400, "invalid_input", "请输入用户名和密码");
  checkLoginRate(ip, username);

  const existing = findUserByUsername(db, username);

  if (existing && existing.authSource === "local") {
    if (!existing.isActive) throw new HttpError(403, "inactive", "账号已停用，请联系管理员");
    if (!verifyPassword(password, existing.passwordHash)) {
      recordFailure(ip, username);
      log(`[auth] local password rejected: ${username}`);
      throw new HttpError(401, "invalid_credentials", "用户名或密码错误");
    }
    clearFailures(ip, username);
    db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(now(), existing.id);
    const session = createSession(db, existing.id);
    log(`[auth] local login ok: ${existing.username}`);
    return { user: toAuthUser(existing), ...session };
  }

  if (existing && !existing.isActive) throw new HttpError(403, "inactive", "账号已停用，请联系管理员");

  const config = loadLdapConfig(db);
  if (!config.enabled) {
    recordFailure(ip, username);
    log(`[auth] LDAP disabled, no local account for: ${username}`);
    throw new HttpError(401, "invalid_credentials", "用户名或密码错误");
  }

  log(`[auth] LDAP bind attempt: ${username} url=${config.url}`);
  let ldapUser: LdapUser | null;
  try {
    ldapUser = await authenticateLdap(config, username, password);
  } catch (error) {
    recordFailure(ip, username);
    log(`[auth] LDAP exception: ${error instanceof Error ? error.name + ": " + error.message : String(error)}`);
    throw new HttpError(503, "ldap_unavailable", "LDAP 服务暂时不可用，请联系管理员");
  }

  if (!ldapUser) {
    recordFailure(ip, username);
    log(`[auth] LDAP rejected (not found, disabled or bad password): ${username}`);
    throw new HttpError(401, "invalid_credentials", "用户名或密码错误");
  }

  clearFailures(ip, username);
  const user = upsertLdapUser(db, ldapUser, config.adminGroup);
  db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(now(), user.id);
  const session = createSession(db, user.id);
  log(`[auth] LDAP login ok: ${user.username} (${user.displayName})`);
  return { user: toAuthUser(user), ...session };
}

function upsertLdapUser(db: Db, ldapUser: LdapUser, adminGroup: string): DbUser {
  const existing = findUserByUsername(db, ldapUser.username);
  const memberOfAdmin = adminGroup
    ? ldapUser.memberOf.some((dn) => dn.toLowerCase().includes(adminGroup.toLowerCase()))
    : false;

  if (existing) {
    db.prepare(
      `UPDATE users SET display_name = ?, email = ?, department = ?, title = ?, auth_source = 'ldap', last_login_at = ?
       WHERE id = ?`,
    ).run(ldapUser.displayName, ldapUser.email, ldapUser.department, ldapUser.title, now(), existing.id);
    return { ...existing, displayName: ldapUser.displayName, email: ldapUser.email, department: ldapUser.department, title: ldapUser.title, authSource: "ldap" };
  }

  const createdAt = now();
  const result = db
    .prepare(
      `INSERT INTO users (username, password_hash, display_name, email, department, title, role, auth_source, is_active, created_at, last_login_at)
       VALUES (?, NULL, ?, ?, ?, ?, ?, 'ldap', 1, ?, ?)`,
    )
    .run(
      ldapUser.username,
      ldapUser.displayName,
      ldapUser.email,
      ldapUser.department,
      ldapUser.title,
      memberOfAdmin ? "admin" : "user",
      createdAt,
      createdAt,
    );
  const id = asNumber(result.lastInsertRowid);
  const created = findUserById(db, id);
  if (!created) throw new Error("failed to create LDAP user");
  return created;
}

/* Password management ---------------------------------------------- */

export function changeLocalPassword(db: Db, userId: number, currentPassword: string, nextPassword: string) {
  const user = findUserById(db, userId);
  if (!user) throw new HttpError(404, "not_found", "账号不存在");
  if (user.authSource !== "local") throw new HttpError(400, "ldap_password", "LDAP 账号的密码由域控管理");
  if (!verifyPassword(currentPassword, user.passwordHash)) throw new HttpError(401, "invalid_credentials", "当前密码不正确");
  assertPassword(nextPassword);
  db.prepare("UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?").run(hashPassword(nextPassword), now(), userId);
  log(`[auth] local password changed: ${user.username}`);
}

export function resetLocalPassword(db: Db, userId: number, nextPassword: string) {
  const user = findUserById(db, userId);
  if (!user) throw new HttpError(404, "not_found", "账号不存在");
  if (user.authSource !== "local") throw new HttpError(400, "ldap_password", "LDAP 账号的密码由域控管理");
  assertPassword(nextPassword);
  db.prepare("UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?").run(hashPassword(nextPassword), now(), userId);
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  log(`[auth] local password reset by admin: ${user.username}`);
}

export function createLocalUser(
  db: Db,
  input: { username: string; password: string; displayName?: string; department?: string; role?: Role },
): DbUser {
  const username = input.username.trim();
  if (!/^[A-Za-z0-9._-]{3,64}$/.test(username)) {
    throw new HttpError(400, "invalid_username", "用户名只能包含字母、数字、点、下划线和短横线（3–64 位）");
  }
  if (findUserByUsername(db, username)) throw new HttpError(409, "user_exists", "用户名已存在");
  assertPassword(input.password);
  const role: Role = input.role === "admin" ? "admin" : "user";
  const result = db
    .prepare(
      `INSERT INTO users (username, password_hash, display_name, department, role, auth_source, is_active, password_changed_at, created_at)
       VALUES (?, ?, ?, ?, ?, 'local', 1, ?, ?)`,
    )
    .run(username, hashPassword(input.password), (input.displayName || username).trim(), (input.department || "").trim(), role, now(), now());
  const created = findUserById(db, asNumber(result.lastInsertRowid));
  if (!created) throw new Error("failed to create local user");
  log(`[admin] local user created: ${created.username} (${created.role})`);
  return created;
}

export function assertPassword(password: string) {
  if (typeof password !== "string" || password.length < 8) throw new HttpError(400, "weak_password", "密码至少需要 8 位");
  if (password.length > 200) throw new HttpError(400, "weak_password", "密码过长");
}

export function requestIp(req: IncomingMessage): string {
  return clientIp(req);
}