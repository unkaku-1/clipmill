import { asNumber, asString, type Db } from "./db";
import { VERSION } from "./config";
import { getUserFromRequest, login, destroySession, changeLocalPassword, setSessionCookie, assertPassword } from "./auth";
import { createRouter, readJson, sendJson, clientIp, requireString, optionalString, HttpError } from "./http";
import { loadLdapConfig } from "./settings";
import { testLdapConnection, testLdapLogin } from "./ldap";
import { startActivity, beatActivity, stopActivity } from "./activity";
import { reportProduction, setManualEstimate } from "./productions";
import { parseRange, myStats, adminOverview, queryProductions, allProductions, userStats } from "./stats";
import { productionsCsv } from "./csv";
import {
  addLocalUser,
  getSettings,
  listUsers,
  recalculate,
  resetPassword,
  saveSettings,
  updateProduction,
  updateUser,
  ensureUserExists,
} from "./admin";
import type { BaselineParams } from "../../src/shared/stats";
import type { LdapSettingsInput } from "./settings";
import type { ProductionReport } from "../../src/shared/api";

/** Build the API router. Exported separately so tests can run it on a temp DB. */
export function createApp(db: Db) {
  const router = createRouter((req) => getUserFromRequest(db, req));

  /* Health & auth ------------------------------------------------------ */

  router.add("GET", "/api/health", "public", (ctx) => {
    try {
      db.prepare("SELECT 1").get();
      sendJson(ctx.res, 200, { ok: true, db: "ok", version: VERSION });
    } catch (error) {
      sendJson(ctx.res, 503, {
        ok: false,
        db: "error",
        version: VERSION,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  });

  router.add("GET", "/api/auth/config", "public", (ctx) => {
    sendJson(ctx.res, 200, { ldapEnabled: loadLdapConfig(db).enabled, version: VERSION });
  });

  router.add("POST", "/api/auth/login", "public", async (ctx) => {
    const body = await readJson<{ username?: unknown; password?: unknown }>(ctx.req);
    const username = requireString(body.username, "用户名", 200);
    const password = typeof body.password === "string" ? body.password : "";
    const result = await login(db, username, password, clientIp(ctx.req));
    setSessionCookie(ctx.res, result.token, result.maxAgeSeconds);
    sendJson(ctx.res, 200, { user: result.user });
  });

  router.add("POST", "/api/auth/logout", "public", (ctx) => {
    destroySession(db, ctx.req, ctx.res);
    sendJson(ctx.res, 200, { ok: true });
  });

  router.add("GET", "/api/auth/me", "user", (ctx) => {
    sendJson(ctx.res, 200, { user: ctx.user });
  });

  router.add("POST", "/api/auth/password", "user", async (ctx) => {
    const body = await readJson<{ currentPassword?: unknown; newPassword?: unknown }>(ctx.req);
    const current = typeof body.currentPassword === "string" ? body.currentPassword : "";
    const next = typeof body.newPassword === "string" ? body.newPassword : "";
    changeLocalPassword(db, ctx.user!.id, current, next);
    sendJson(ctx.res, 200, { ok: true });
  });

  /* Activity & productions --------------------------------------------- */

  router.add("POST", "/api/activity/start", "user", async (ctx) => {
    const body = await readJson<{ projectId?: unknown; projectName?: unknown }>(ctx.req);
    const projectId = requireString(body.projectId, "工程 id", 120);
    const projectName = optionalString(body.projectName, 200);
    sendJson(ctx.res, 200, startActivity(db, ctx.user!.id, { projectId, projectName }));
  });

  router.add("POST", "/api/activity/beat", "user", async (ctx) => {
    const body = await readJson<{ sessionId?: unknown }>(ctx.req);
    const sessionId = requireString(body.sessionId, "计时会话", 80);
    sendJson(ctx.res, 200, beatActivity(db, ctx.user!.id, sessionId));
  });

  router.add("POST", "/api/activity/stop", "user", async (ctx) => {
    const body = await readJson<{ sessionId?: unknown }>(ctx.req);
    const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
    sendJson(ctx.res, 200, sessionId ? stopActivity(db, ctx.user!.id, sessionId) : { activeMs: 0 });
  });

  router.add("POST", "/api/productions", "user", async (ctx) => {
    const body = await readJson<Partial<ProductionReport>>(ctx.req);
    const result = reportProduction(db, ctx.user!.id, {
      projectId: asString(body.projectId),
      projectName: asString(body.projectName),
      outputSeconds: asNumber(body.outputSeconds),
      clipCount: asNumber(body.clipCount),
      imageCount: asNumber(body.imageCount),
      videoClipCount: asNumber(body.videoClipCount),
      subtitleCueCount: asNumber(body.subtitleCueCount),
      resolution: body.resolution === "4k" ? "4k" : "1080p",
      codec: asString(body.codec, "avc"),
      exportMs: asNumber(body.exportMs),
      bytes: asNumber(body.bytes),
    });
    sendJson(ctx.res, 200, result);
  });

  router.add("PUT", "/api/productions/:projectId/manual-estimate", "user", async (ctx) => {
    const body = await readJson<{ minutes?: unknown }>(ctx.req);
    const minutes = body.minutes === null || body.minutes === undefined ? null : Number(body.minutes);
    if (minutes !== null && !Number.isFinite(minutes)) throw new HttpError(400, "invalid_input", "手工耗时格式不正确");
    setManualEstimate(db, ctx.user!.id, ctx.params.projectId, minutes);
    sendJson(ctx.res, 200, { ok: true });
  });

  router.add("GET", "/api/stats/me", "user", (ctx) => {
    const range = parseRange(ctx.url);
    sendJson(ctx.res, 200, myStats(db, ctx.user!.id, range));
  });

  /* Admin: settings & LDAP --------------------------------------------- */

  router.add("GET", "/api/admin/settings", "admin", (ctx) => {
    sendJson(ctx.res, 200, getSettings(db));
  });

  router.add("PUT", "/api/admin/settings", "admin", async (ctx) => {
    const body = await readJson<{ ldap?: LdapSettingsInput; baseline?: Partial<BaselineParams> }>(ctx.req);
    const settings = saveSettings(db, ctx.user!.id, { ldap: body.ldap, baseline: body.baseline });
    sendJson(ctx.res, 200, settings);
  });

  router.add("POST", "/api/admin/ldap/test", "admin", async (ctx) => {
    const body = await readJson<{ mode?: unknown; username?: unknown; password?: unknown }>(ctx.req);
    const config = loadLdapConfig(db);
    if (body.mode === "login") {
      const username = requireString(body.username, "测试用户名", 200);
      const password = typeof body.password === "string" ? body.password : "";
      if (!password) throw new HttpError(400, "invalid_input", "请输入测试密码");
      sendJson(ctx.res, 200, await testLdapLogin(config, username, password));
      return;
    }
    sendJson(ctx.res, 200, await testLdapConnection(config));
  });

  /* Admin: users ------------------------------------------------------- */

  router.add("GET", "/api/admin/users", "admin", (ctx) => {
    const range = parseRange(ctx.url);
    sendJson(ctx.res, 200, { users: listUsers(db), stats: userStats(db, range) });
  });

  router.add("POST", "/api/admin/users", "admin", async (ctx) => {
    const body = await readJson<{
      username?: unknown;
      password?: unknown;
      displayName?: unknown;
      department?: unknown;
      role?: unknown;
    }>(ctx.req);
    const username = requireString(body.username, "用户名", 64);
    const password = typeof body.password === "string" ? body.password : "";
    assertPassword(password);
    const user = addLocalUser(db, ctx.user!.id, {
      username,
      password,
      displayName: optionalString(body.displayName, 100),
      department: optionalString(body.department, 100),
      role: body.role === "admin" ? "admin" : "user",
    });
    sendJson(ctx.res, 200, { user });
  });

  router.add("PATCH", "/api/admin/users/:id", "admin", async (ctx) => {
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "invalid_input", "用户 id 不正确");
    ensureUserExists(db, id);
    const body = await readJson<{ role?: unknown; isActive?: unknown }>(ctx.req);
    const user = updateUser(db, ctx.user!.id, id, {
      role: body.role === "admin" ? "admin" : body.role === "user" ? "user" : undefined,
      isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
    });
    sendJson(ctx.res, 200, { user });
  });

  router.add("POST", "/api/admin/users/:id/password", "admin", async (ctx) => {
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "invalid_input", "用户 id 不正确");
    const body = await readJson<{ password?: unknown }>(ctx.req);
    const password = typeof body.password === "string" ? body.password : "";
    assertPassword(password);
    resetPassword(db, ctx.user!.id, id, password);
    sendJson(ctx.res, 200, { ok: true });
  });

  /* Admin: stats ------------------------------------------------------- */

  router.add("GET", "/api/admin/overview", "admin", (ctx) => {
    const range = parseRange(ctx.url);
    const department = ctx.url.searchParams.get("department") || undefined;
    const includeExcluded = ctx.url.searchParams.get("includeExcluded") === "true";
    sendJson(ctx.res, 200, adminOverview(db, range, department, includeExcluded));
  });

  router.add("GET", "/api/admin/productions", "admin", (ctx) => {
    const range = parseRange(ctx.url);
    const pageRaw = Number(ctx.url.searchParams.get("page") || 1);
    const pageSizeRaw = Number(ctx.url.searchParams.get("pageSize") || 50);
    const page = Number.isFinite(pageRaw) ? Math.max(1, Math.floor(pageRaw)) : 1;
    const pageSize = Number.isFinite(pageSizeRaw) ? Math.min(200, Math.max(1, Math.floor(pageSizeRaw))) : 50;
    const userIdRaw = ctx.url.searchParams.get("userId");
    const userId = userIdRaw ? Number(userIdRaw) : undefined;
    if (userId !== undefined && (!Number.isInteger(userId) || userId <= 0)) throw new HttpError(400, "invalid_input", "用户筛选不正确");
    const result = queryProductions(db, {
      from: range.from,
      to: range.to,
      userId,
      department: ctx.url.searchParams.get("department") || undefined,
      q: ctx.url.searchParams.get("q") || undefined,
      page,
      pageSize,
    });
    sendJson(ctx.res, 200, result);
  });

  router.add("GET", "/api/admin/productions.csv", "admin", (ctx) => {
    const range = parseRange(ctx.url);
    const userIdRaw = ctx.url.searchParams.get("userId");
    const userId = userIdRaw ? Number(userIdRaw) : undefined;
    if (userId !== undefined && (!Number.isInteger(userId) || userId <= 0)) throw new HttpError(400, "invalid_input", "用户筛选不正确");
    const rows = allProductions(db, {
      from: range.from,
      to: range.to,
      userId,
      department: ctx.url.searchParams.get("department") || undefined,
      q: ctx.url.searchParams.get("q") || undefined,
    });
    const csv = productionsCsv(rows);
    const stamp = new Date().toISOString().slice(0, 10);
    ctx.res.statusCode = 200;
    ctx.res.setHeader("Content-Type", "text/csv; charset=utf-8");
    ctx.res.setHeader("Content-Disposition", `attachment; filename="clipmill-stats-${stamp}.csv"`);
    ctx.res.end(csv);
  });

  router.add("PATCH", "/api/admin/productions/:id", "admin", async (ctx) => {
    const body = await readJson<{ excluded?: unknown; manualEstimateMinutes?: unknown }>(ctx.req);
    const manual =
      body.manualEstimateMinutes === undefined
        ? undefined
        : body.manualEstimateMinutes === null
          ? null
          : Number(body.manualEstimateMinutes);
    if (manual !== undefined && manual !== null && !Number.isFinite(manual)) {
      throw new HttpError(400, "invalid_input", "手工耗时格式不正确");
    }
    updateProduction(db, ctx.params.id, {
      excluded: typeof body.excluded === "boolean" ? body.excluded : undefined,
      manualEstimateMinutes: manual,
    });
    sendJson(ctx.res, 200, { ok: true });
  });

  router.add("POST", "/api/admin/recalc", "admin", (ctx) => {
    const changed = recalculate(db, ctx.user!.id);
    sendJson(ctx.res, 200, { changed });
  });

  return router;
}