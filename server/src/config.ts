import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";

export const VERSION = "1.1.0";

export const DATA_DIR = resolve(process.env.CLIPMILL_DATA_DIR || join(process.cwd(), ".data"));
export const DB_PATH = join(DATA_DIR, "clipmill.db");
export const SECRET_PATH = join(DATA_DIR, "clipmill.secret");

export const HOST = process.env.HOST || "0.0.0.0";
export const PORT = Number(process.env.PORT || 8081);

export const SESSION_DAYS = Math.max(1, Math.min(90, Number(process.env.CLIPMILL_SESSION_DAYS || 7)));
export const COOKIE_SECURE =
  process.env.CLIPMILL_COOKIE_SECURE !== undefined
    ? process.env.CLIPMILL_COOKIE_SECURE === "true" || process.env.CLIPMILL_COOKIE_SECURE === "1"
    : process.env.NODE_ENV === "production";

export const TZ_NAME = process.env.CLIPMILL_TZ || "Asia/Shanghai";

export function ensureDataDir() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
}

/**
 * Secret used to encrypt the LDAP bind password. Prefer CLIPMILL_SECRET;
 * otherwise generate one next to the database so a container restart keeps it.
 */
export function loadSecret(): string {
  const fromEnv = process.env.CLIPMILL_SECRET?.trim();
  if (fromEnv) return fromEnv;
  ensureDataDir();
  if (existsSync(SECRET_PATH)) {
    const value = readFileSync(SECRET_PATH, "utf8").trim();
    if (value) return value;
  }
  const generated = randomBytes(32).toString("base64url");
  writeFileSync(SECRET_PATH, `${generated}\n`, { encoding: "utf8", mode: 0o600 });
  return generated;
}

export function log(message: string) {
  const time = new Date().toISOString();
  console.log(`[${time}] ${message}`);
}

export function warn(message: string) {
  const time = new Date().toISOString();
  console.warn(`[${time}] ${message}`);
}