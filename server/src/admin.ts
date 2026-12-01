import type { AdminUserRow, Role, UpdateProductionInput, UpdateUserInput } from "../../src/shared/api";
import { asNullableNumber, asNumber, asString, now, type Db } from "./db";
import { HttpError } from "./http";
import { createLocalUser, findUserById, resetLocalPassword, type DbUser } from "./auth";
import { setExcluded, recalcBaselines } from "./stats";
import { setManualEstimate } from "./productions";
import { getBaselineParams, setBaselineParams, saveLdapSettings, getAppSettings, type LdapSettingsInput } from "./settings";
import type { BaselineParams } from "../../src/shared/stats";
import { log } from "./config";

function toAdminUser(user: DbUser): AdminUserRow {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    department: user.department,
    title: user.title,
    role: user.role,
    authSource: user.authSource,
    isActive: user.isActive,
    createdAt: 0,
    lastLoginAt: user.lastLoginAt,
    usingDefaultPassword: user.role === "admin" && user.authSource === "local" && user.passwordChangedAt === null,
  };
}

export function listUsers(db: Db): AdminUserRow[] {
  const rows = db.prepare("SELECT * FROM users ORDER BY role = 'admin' DESC, display_name, username").all();
  return rows.map((row) => {
    const user = {
      id: asNumber(row.id),
      username: asString(row.username),
      passwordHash: (row.password_hash as string | null) ?? null,
      displayName: asString(row.display_name),
      email: asString(row.email),
      department: asString(row.department),
      title: asString(row.title),
      role: (asString(row.role) === "admin" ? "admin" : "user") as Role,
      authSource: (asString(row.auth_source) === "local" ? "local" : "ldap") as "local" | "ldap",
      isActive: asNumber(row.is_active, 1) !== 0,
      passwordChangedAt: asNullableNumber(row.password_changed_at),
      lastLoginAt: asNullableNumber(row.last_login_at),
    } satisfies DbUser;
    return { ...toAdminUser(user), createdAt: asNumber(row.created_at) };
  });
}

function activeAdminCount(db: Db, excludeId?: number): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND is_active = 1 AND id != ?")
    .get(excludeId ?? -1);
  return row ? asNumber(row.n) : 0;
}

export function updateUser(db: Db, actorId: number, targetId: number, input: UpdateUserInput): AdminUserRow {
  const target = findUserById(db, targetId);
  if (!target) throw new HttpError(404, "not_found", "用户不存在");

  const nextRole: Role = input.role === "admin" ? "admin" : input.role === "user" ? "user" : target.role;
  const nextActive = input.isActive === undefined ? target.isActive : Boolean(input.isActive);

  const losingAdmin = target.role === "admin" && (nextRole !== "admin" || !nextActive);
  if (losingAdmin && activeAdminCount(db, targetId) === 0) {
    throw new HttpError(400, "last_admin", "至少需要保留一个启用状态的管理员");
  }

  db.prepare("UPDATE users SET role = ?, is_active = ? WHERE id = ?").run(nextRole, nextActive ? 1 : 0, targetId);
  if (!nextActive) db.prepare("DELETE FROM sessions WHERE user_id = ?").run(targetId);
  log(`[admin] user updated by ${actorId}: ${target.username} role=${nextRole} active=${nextActive}`);
  const updated = findUserById(db, targetId);
  if (!updated) throw new HttpError(404, "not_found", "用户不存在");
  return { ...toAdminUser(updated), createdAt: 0 };
}

export function addLocalUser(
  db: Db,
  actorId: number,
  input: { username: string; password: string; displayName?: string; department?: string; role?: Role },
): AdminUserRow {
  const user = createLocalUser(db, input);
  log(`[admin] local user added by ${actorId}: ${user.username}`);
  return { ...toAdminUser(user), createdAt: 0 };
}

export function resetPassword(db: Db, actorId: number, targetId: number, password: string) {
  resetLocalPassword(db, targetId, password);
  log(`[admin] local password reset by ${actorId}: user=${targetId}`);
}

export function updateProduction(db: Db, productionId: string, input: UpdateProductionInput) {
  if (input.excluded !== undefined) {
    setExcluded(db, productionId, Boolean(input.excluded));
  }
  if (input.manualEstimateMinutes !== undefined) {
    const row = db.prepare("SELECT user_id, project_id FROM productions WHERE id = ?").get(productionId);
    if (!row) throw new HttpError(404, "not_found", "成片记录不存在");
    setManualEstimate(db, asNumber(row.user_id), asString(row.project_id), input.manualEstimateMinutes);
  }
  log(`[admin] production updated: ${productionId} ${JSON.stringify(input)}`);
}

export function saveSettings(
  db: Db,
  actorId: number,
  input: { ldap?: LdapSettingsInput; baseline?: Partial<BaselineParams> },
) {
  if (input.ldap) {
    saveLdapSettings(db, input.ldap);
    log(`[admin] LDAP settings updated by ${actorId}`);
  }
  if (input.baseline) {
    setBaselineParams(db, input.baseline);
    log(`[admin] baseline parameters updated by ${actorId}`);
  }
  return getAppSettings(db);
}

export function getSettings(db: Db) {
  return getAppSettings(db);
}

export function recalculate(db: Db, actorId: number) {
  const count = recalcBaselines(db);
  log(`[admin] baselines recalculated by ${actorId}: ${count} rows (params now ${JSON.stringify(getBaselineParams(db))})`);
  return count;
}

export function ensureUserExists(db: Db, id: number) {
  const user = findUserById(db, id);
  if (!user) throw new HttpError(404, "not_found", "用户不存在");
  return user;
}

export function touchLastLogin(db: Db, userId: number) {
  db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(now(), userId);
}