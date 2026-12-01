import { DatabaseSync } from "node:sqlite";
import { DB_PATH, ensureDataDir, log } from "./config";

export type Db = DatabaseSync;

export function now(): number {
  return Date.now();
}

export function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "bigint") return Number(value);
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function asNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function openDatabase(): Db {
  ensureDataDir();
  const db = new DatabaseSync(DB_PATH, { timeout: 5000 });
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  log(`sqlite ready: ${DB_PATH}`);
  return db;
}

function migrate(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT,
      display_name TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
      auth_source TEXT NOT NULL DEFAULT 'ldap' CHECK (auth_source IN ('local', 'ldap')),
      is_active INTEGER NOT NULL DEFAULT 1,
      password_changed_at INTEGER,
      created_at INTEGER NOT NULL,
      last_login_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL,
      project_name TEXT NOT NULL DEFAULT '',
      started_at INTEGER NOT NULL,
      last_beat_at INTEGER NOT NULL,
      active_ms INTEGER NOT NULL DEFAULT 0,
      ended_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_activity_user_project ON activity_sessions(user_id, project_id);

    CREATE TABLE IF NOT EXISTS productions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL,
      project_name TEXT NOT NULL DEFAULT '',
      first_export_at INTEGER NOT NULL,
      last_export_at INTEGER NOT NULL,
      export_count INTEGER NOT NULL DEFAULT 1,
      output_seconds REAL NOT NULL DEFAULT 0,
      clip_count INTEGER NOT NULL DEFAULT 0,
      image_count INTEGER NOT NULL DEFAULT 0,
      video_clip_count INTEGER NOT NULL DEFAULT 0,
      subtitle_cue_count INTEGER NOT NULL DEFAULT 0,
      resolution TEXT NOT NULL DEFAULT '1080p',
      codec TEXT NOT NULL DEFAULT 'avc',
      total_export_ms INTEGER NOT NULL DEFAULT 0,
      bytes INTEGER NOT NULL DEFAULT 0,
      active_ms INTEGER NOT NULL DEFAULT 0,
      baseline_minutes REAL NOT NULL DEFAULT 0,
      baseline_params_json TEXT NOT NULL DEFAULT '{}',
      manual_estimate_minutes REAL,
      excluded INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(user_id, project_id)
    );
    CREATE INDEX IF NOT EXISTS idx_productions_first_export ON productions(first_export_at);
    CREATE INDEX IF NOT EXISTS idx_productions_user ON productions(user_id);
  `);
}