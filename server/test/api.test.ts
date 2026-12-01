import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";

const dataDir = mkdtempSync(join(tmpdir(), "clipmill-api-test-"));
process.env.CLIPMILL_DATA_DIR = dataDir;
process.env.CLIPMILL_SECRET = "test-secret";
process.env.CLIPMILL_COOKIE_SECURE = "false";

const { openDatabase } = await import("../src/db");
const { seedSettings } = await import("../src/settings");
const { seedAdmin } = await import("../src/auth");
const { createApp } = await import("../src/app");

const db = openDatabase();
seedSettings(db);
seedAdmin(db);
const router = createApp(db);
const server = createServer((req, res) => void router.handle(req, res));
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
const address = server.address() as AddressInfo;
const base = `http://127.0.0.1:${address.port}`;

interface CallOptions {
  method?: string;
  body?: unknown;
  cookie?: string;
  origin?: string;
}

interface CallResult {
  status: number;
  data: unknown;
  text: string;
  cookie: string | null;
  setCookie: string[];
}

async function call(path: string, options: CallOptions = {}): Promise<CallResult> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookie) headers.cookie = options.cookie;
  if (options.origin) headers.origin = options.origin;
  const response = await fetch(base + path, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    // CSV and plain-text responses stay strings.
  }
  const setCookie = response.headers.getSetCookie?.() ?? [];
  const session = setCookie.find((value) => value.startsWith("clipmill_session=")) ?? null;
  return {
    status: response.status,
    data,
    text,
    cookie: session ? session.split(";")[0] : null,
    setCookie,
  };
}

function rangeQuery(days = 2): string {
  const to = Date.now() + 24 * 60 * 60 * 1000;
  const from = to - days * 24 * 60 * 60 * 1000;
  return `from=${from}&to=${to}`;
}

let adminCookie = "";
let adminId = 0;

test("health is public", async () => {
  const result = await call("/api/health");
  assert.equal(result.status, 200);
  assert.equal((result.data as { ok: boolean }).ok, true);
});

test("wrong password is rejected", async () => {
  const result = await call("/api/auth/login", {
    method: "POST",
    body: { username: "admin", password: "wrong" },
  });
  assert.equal(result.status, 401);
});

test("seeded admin can log in and read its profile", async () => {
  const login = await call("/api/auth/login", {
    method: "POST",
    body: { username: "admin", password: "clipmill" },
  });
  assert.equal(login.status, 200);
  assert.ok(login.cookie);
  assert.ok(login.setCookie.some((value) => value.includes("HttpOnly")));
  assert.ok(login.setCookie.some((value) => value.includes("SameSite=Lax")));
  assert.ok(!login.setCookie.some((value) => value.includes("Secure")));
  adminCookie = login.cookie!;

  const me = await call("/api/auth/me", { cookie: adminCookie });
  assert.equal(me.status, 200);
  const user = (me.data as { user: { username: string; role: string; usingDefaultPassword: boolean; storageKey: string } }).user;
  assert.equal(user.username, "admin");
  assert.equal(user.role, "admin");
  assert.equal(user.usingDefaultPassword, true);
  assert.equal(user.storageKey, "admin");
  adminId = (me.data as { user: { id: number } }).user.id;
});

test("stats require authentication", async () => {
  const result = await call(`/api/stats/me?${rangeQuery()}`);
  assert.equal(result.status, 401);
});

test("mutations from a foreign origin are rejected", async () => {
  const result = await call("/api/activity/start", {
    method: "POST",
    body: { projectId: "p_origin", projectName: "origin" },
    cookie: adminCookie,
    origin: "http://evil.example",
  });
  assert.equal(result.status, 403);
});

test("activity heartbeat accrues server-observed time", async () => {
  const start = await call("/api/activity/start", {
    method: "POST",
    body: { projectId: "p_test1", projectName: "测试工程" },
    cookie: adminCookie,
  });
  assert.equal(start.status, 200);
  const sessionId = (start.data as { sessionId: string }).sessionId;
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const beat = await call("/api/activity/beat", {
    method: "POST",
    body: { sessionId },
    cookie: adminCookie,
  });
  assert.equal(beat.status, 200);
  const activeMs = (beat.data as { activeMs: number }).activeMs;
  assert.ok(activeMs >= 500, `expected some active time, got ${activeMs}`);
  assert.ok(activeMs < 5_000, `unexpectedly large active time: ${activeMs}`);
  const stop = await call("/api/activity/stop", {
    method: "POST",
    body: { sessionId },
    cookie: adminCookie,
  });
  assert.equal(stop.status, 200);
});

test("production report computes the documented saving", async () => {
  // Add a realistic 20-minute editing session for the same project/user.
  const at = Date.now() - 20 * 60 * 1000;
  db.prepare(
    `INSERT INTO activity_sessions (id, user_id, project_id, project_name, started_at, last_beat_at, active_ms, ended_at)
     VALUES ('sess-valid', ?, 'p_test1', '测试工程', ?, ?, ?, ?)`,
  ).run(adminId, at, at, 20 * 60_000, at + 20 * 60_000);

  const result = await call("/api/productions", {
    method: "POST",
    cookie: adminCookie,
    body: {
      projectId: "p_test1",
      projectName: "测试工程",
      outputSeconds: 180,
      clipCount: 30,
      imageCount: 30,
      videoClipCount: 0,
      subtitleCueCount: 30,
      resolution: "1080p",
      codec: "avc",
      exportMs: 180_000,
      bytes: 1024,
    },
  });
  assert.equal(result.status, 200);
  const data = result.data as { baselineMinutes: number; actualMinutes: number; savedMinutes: number; exportCount: number };
  assert.equal(data.baselineMinutes, 98);
  assert.ok(Math.abs(data.actualMinutes - 23) < 0.1, `actual ${data.actualMinutes}`);
  assert.ok(Math.abs(data.savedMinutes - 75) < 0.1, `saved ${data.savedMinutes}`);
  assert.equal(data.exportCount, 1);
});

test("re-export updates the same production instead of duplicating it", async () => {
  const result = await call("/api/productions", {
    method: "POST",
    cookie: adminCookie,
    body: {
      projectId: "p_test1",
      projectName: "测试工程",
      outputSeconds: 180,
      clipCount: 30,
      imageCount: 30,
      videoClipCount: 0,
      subtitleCueCount: 30,
      resolution: "4k",
      codec: "hevc",
      exportMs: 180_000,
      bytes: 2048,
    },
  });
  assert.equal(result.status, 200);
  const data = result.data as { exportCount: number; baselineMinutes: number };
  assert.equal(data.exportCount, 2);
  assert.equal(data.baselineMinutes, 98);

  const stats = await call(`/api/stats/me?${rangeQuery()}`, { cookie: adminCookie });
  assert.equal(stats.status, 200);
  const summary = (stats.data as { summary: { totalCount: number; validCount: number }; productions: unknown[] }).summary;
  assert.equal(summary.totalCount, 1);
  assert.equal(summary.validCount, 1);
});

test("manual estimate can be recorded by the owner", async () => {
  const result = await call("/api/productions/p_test1/manual-estimate", {
    method: "PUT",
    cookie: adminCookie,
    body: { minutes: 120 },
  });
  assert.equal(result.status, 200);
  const stats = await call(`/api/stats/me?${rangeQuery()}`, { cookie: adminCookie });
  const productions = (stats.data as { productions: { manualEstimateMinutes: number | null }[] }).productions;
  assert.equal(productions[0].manualEstimateMinutes, 120);
});

test("admin can create a local user, who cannot read admin endpoints", async () => {
  const created = await call("/api/admin/users", {
    method: "POST",
    cookie: adminCookie,
    body: { username: "user1", password: "password1", displayName: "普通用户", department: "QA" },
  });
  assert.equal(created.status, 200);

  const login = await call("/api/auth/login", {
    method: "POST",
    body: { username: "user1", password: "password1" },
  });
  assert.equal(login.status, 200);
  const userCookie = login.cookie!;

  const forbidden = await call(`/api/admin/overview?${rangeQuery()}`, { cookie: userCookie });
  assert.equal(forbidden.status, 403);

  const own = await call(`/api/stats/me?${rangeQuery()}`, { cookie: userCookie });
  assert.equal(own.status, 200);
  assert.equal((own.data as { summary: { totalCount: number } }).summary.totalCount, 0);
});

test("last active admin cannot be demoted", async () => {
  const result = await call(`/api/admin/users/${adminId}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { role: "user" },
  });
  assert.equal(result.status, 400);
});

test("settings never return the LDAP bind password", async () => {
  const before = await call("/api/admin/settings", { cookie: adminCookie });
  assert.equal(before.status, 200);
  const ldap = (before.data as { ldap: Record<string, unknown> }).ldap;
  assert.equal(ldap.bindPassword, undefined);
  assert.equal(ldap.hasBindPassword, false);

  const saved = await call("/api/admin/settings", {
    method: "PUT",
    cookie: adminCookie,
    body: {
      ldap: {
        enabled: true,
        url: "ldaps://127.0.0.1:1",
        bindDn: "CN=svc,DC=example,DC=local",
        baseDn: "OU=Users,DC=example,DC=local",
        bindPassword: "secret",
      },
    },
  });
  assert.equal(saved.status, 200);
  assert.equal((saved.data as { ldap: { hasBindPassword: boolean } }).ldap.hasBindPassword, true);

  const after = await call("/api/admin/settings", { cookie: adminCookie });
  assert.equal((after.data as { ldap: Record<string, unknown> }).ldap.bindPassword, undefined);

  // Empty password means "keep the saved one".
  const keep = await call("/api/admin/settings", {
    method: "PUT",
    cookie: adminCookie,
    body: { ldap: { enabled: true, url: "ldaps://127.0.0.1:1", bindPassword: "" } },
  });
  assert.equal(keep.status, 200);
  assert.equal((keep.data as { ldap: { hasBindPassword: boolean } }).ldap.hasBindPassword, true);
});

test("LDAP test endpoint reports a connection failure without hanging", async () => {
  const result = await call("/api/admin/ldap/test", {
    method: "POST",
    cookie: adminCookie,
    body: { mode: "connection" },
  });
  assert.equal(result.status, 200);
  const data = result.data as { ok: boolean; stages: { stage: string; ok: boolean }[] };
  assert.equal(data.ok, false);
  assert.equal(data.stages[0].stage, "config");
  assert.equal(data.stages[0].ok, true);
  assert.ok(data.stages.some((stage) => stage.stage === "adminBind" && !stage.ok));
});

test("CSV is Excel-safe and escapes formulas", async () => {
  await call("/api/productions", {
    method: "POST",
    cookie: adminCookie,
    body: {
      projectId: "p_csv",
      projectName: "=cmd()",
      outputSeconds: 60,
      clipCount: 1,
      imageCount: 1,
      videoClipCount: 0,
      subtitleCueCount: 0,
      resolution: "1080p",
      codec: "avc",
      exportMs: 1000,
      bytes: 1,
    },
  });
  const csv = await call(`/api/admin/productions.csv?${rangeQuery()}`, { cookie: adminCookie });
  assert.equal(csv.status, 200);
  const raw = await fetch(`${base}/api/admin/productions.csv?${rangeQuery()}`, { headers: { cookie: adminCookie } });
  const bytes = Buffer.from(await raw.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], "CSV should start with a UTF-8 BOM");
  assert.ok(csv.text.includes("'=cmd()"), "formula should be prefixed with an apostrophe");
  assert.ok(csv.text.includes("用户") || csv.text.includes("用户名"));
});

test("admin overview filters and aggregates", async () => {
  const result = await call(`/api/admin/overview?${rangeQuery()}&department=QA`, { cookie: adminCookie });
  assert.equal(result.status, 200);
  const data = result.data as { summary: { totalCount: number }; departments: { department: string }[] };
  assert.equal(data.summary.totalCount, 0);
  assert.equal(data.departments.length, 0);
});

test("excluding a production removes it from the headline but keeps it visible", async () => {
  const stats = await call(`/api/stats/me?${rangeQuery()}`, { cookie: adminCookie });
  const production = (stats.data as { productions: { id: string; projectId: string }[] }).productions.find(
    (row) => row.projectId === "p_test1",
  );
  assert.ok(production, "p_test1 production should exist");
  const patch = await call(`/api/admin/productions/${production.id}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { excluded: true },
  });
  assert.equal(patch.status, 200);

  const after = await call(`/api/stats/me?${rangeQuery()}`, { cookie: adminCookie });
  const summary = (after.data as { summary: { validCount: number; excludedCount: number; totalCount: number } }).summary;
  assert.equal(summary.excludedCount, 1);
  assert.equal(summary.validCount, 0);
  assert.equal(summary.totalCount, 2);
});

test("recalculate returns the number of productions touched", async () => {
  const result = await call("/api/admin/recalc", { method: "POST", cookie: adminCookie });
  assert.equal(result.status, 200);
  assert.ok((result.data as { changed: number }).changed >= 2);
});

test("logout invalidates the session cookie", async () => {
  const logout = await call("/api/auth/logout", { method: "POST", cookie: adminCookie });
  assert.equal(logout.status, 200);
  const me = await call("/api/auth/me", { cookie: adminCookie });
  assert.equal(me.status, 401);
});

after(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});