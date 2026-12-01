import { randomUUID } from "node:crypto";
import { asNumber, asString, now, type Db } from "./db";
import { HttpError } from "./http";
import { log } from "./config";

const MAX_HEARTBEAT_GAP_MS = 45_000;
const MAX_BEAT_CREDIT_MS = 30_000;
const STALE_AFTER_MS = 30 * 60 * 1000;

export interface ActivityStart {
  projectId: string;
  projectName: string;
}

export function startActivity(db: Db, userId: number, input: ActivityStart): { sessionId: string; activeMs: number } {
  const projectId = input.projectId.trim();
  if (!projectId) throw new HttpError(400, "invalid_input", "缺少工程 id");
  if (projectId.length > 120) throw new HttpError(400, "invalid_input", "工程 id 过长");
  const projectName = input.projectName.trim().slice(0, 200);
  const at = now();

  // One open tracker per project and user: a second tab must not double-count.
  db.prepare("UPDATE activity_sessions SET ended_at = ? WHERE user_id = ? AND project_id = ? AND ended_at IS NULL").run(at, userId, projectId);

  const id = randomUUID();
  db.prepare(
    `INSERT INTO activity_sessions (id, user_id, project_id, project_name, started_at, last_beat_at, active_ms)
     VALUES (?, ?, ?, ?, ?, ?, 0)`,
  ).run(id, userId, projectId, projectName, at, at);
  cleanupStale(db);
  return { sessionId: id, activeMs: 0 };
}

export function beatActivity(db: Db, userId: number, sessionId: string): { activeMs: number } {
  const row = db
    .prepare("SELECT * FROM activity_sessions WHERE id = ? AND user_id = ?")
    .get(sessionId, userId);
  if (!row) throw new HttpError(404, "session_not_found", "计时会话不存在");
  if (row.ended_at !== null) throw new HttpError(409, "session_ended", "计时会话已结束");

  const at = now();
  const lastBeat = asNumber(row.last_beat_at);
  const elapsed = at - lastBeat;
  const credit = elapsed > MAX_HEARTBEAT_GAP_MS ? 0 : Math.min(Math.max(0, elapsed), MAX_BEAT_CREDIT_MS);
  const activeMs = asNumber(row.active_ms) + credit;
  db.prepare("UPDATE activity_sessions SET active_ms = ?, last_beat_at = ? WHERE id = ?").run(activeMs, at, sessionId);
  return { activeMs };
}

export function stopActivity(db: Db, userId: number, sessionId: string): { activeMs: number } {
  const row = db
    .prepare("SELECT * FROM activity_sessions WHERE id = ? AND user_id = ?")
    .get(sessionId, userId);
  if (!row) return { activeMs: 0 };
  if (row.ended_at !== null) return { activeMs: asNumber(row.active_ms) };

  const at = now();
  const elapsed = at - asNumber(row.last_beat_at);
  const credit = elapsed > MAX_HEARTBEAT_GAP_MS ? 0 : Math.min(Math.max(0, elapsed), MAX_BEAT_CREDIT_MS);
  const activeMs = asNumber(row.active_ms) + credit;
  db.prepare("UPDATE activity_sessions SET active_ms = ?, last_beat_at = ?, ended_at = ? WHERE id = ?").run(activeMs, at, at, sessionId);
  return { activeMs };
}

export function stopSessionByProject(db: Db, userId: number, projectId: string) {
  db.prepare("UPDATE activity_sessions SET ended_at = ? WHERE user_id = ? AND project_id = ? AND ended_at IS NULL").run(now(), userId, projectId);
}

export function sumActiveMs(db: Db, userId: number, projectId: string): number {
  const row = db
    .prepare("SELECT COALESCE(SUM(active_ms), 0) AS total FROM activity_sessions WHERE user_id = ? AND project_id = ?")
    .get(userId, projectId);
  return row ? asNumber(row.total) : 0;
}

export function cleanupStale(db: Db) {
  const cutoff = now() - STALE_AFTER_MS;
  const result = db.prepare("UPDATE activity_sessions SET ended_at = last_beat_at WHERE ended_at IS NULL AND last_beat_at < ?").run(cutoff);
  if (asNumber(result.changes) > 0) log(`[activity] closed ${asNumber(result.changes)} stale sessions`);
}

export function activityProjectName(db: Db, userId: number, projectId: string): string {
  const row = db
    .prepare("SELECT project_name FROM activity_sessions WHERE user_id = ? AND project_id = ? ORDER BY started_at DESC LIMIT 1")
    .get(userId, projectId);
  return row ? asString(row.project_name) : "";
}