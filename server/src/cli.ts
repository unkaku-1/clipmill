import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { DB_PATH, ensureDataDir } from "./config";
import { openDatabase, now } from "./db";
import { hashPassword } from "./crypto";
import { findUserByUsername, seedAdmin } from "./auth";
import { seedSettings } from "./settings";

async function promptPassword(label: string): Promise<string> {
  const fromEnv = process.env.ADMIN_PASSWORD;
  if (fromEnv) return fromEnv;
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    const first = await rl.question(`${label}（至少 8 位）: `);
    const second = await rl.question("再输入一次: ");
    if (first !== second) throw new Error("两次输入不一致");
    return first;
  } finally {
    rl.close();
  }
}

async function resetAdmin(db: ReturnType<typeof openDatabase>) {
  seedSettings(db);
  seedAdmin(db);
  const password = await promptPassword("新的管理员密码");
  if (password.length < 8) throw new Error("密码至少需要 8 位");
  const admin = findUserByUsername(db, "admin");
  if (admin) {
    db.prepare("UPDATE users SET password_hash = ?, password_changed_at = ?, auth_source = 'local', is_active = 1, role = 'admin' WHERE id = ?").run(
      hashPassword(password),
      now(),
      admin.id,
    );
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(admin.id);
    console.log(`管理员密码已重置：admin（${admin.id}）`);
  } else {
    const result = db
      .prepare(
        `INSERT INTO users (username, password_hash, display_name, role, auth_source, is_active, password_changed_at, created_at)
         VALUES ('admin', ?, '系统管理员', 'admin', 'local', 1, ?, ?)`,
      )
      .run(hashPassword(password), now(), now());
    console.log(`已创建管理员：admin（${result.lastInsertRowid}）`);
  }
}

function backup(db: ReturnType<typeof openDatabase>, target: string) {
  ensureDataDir();
  const destination = resolve(target);
  if (existsSync(destination)) throw new Error(`目标文件已存在：${destination}`);
  mkdirSync(dirname(destination), { recursive: true });
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  copyFileSync(DB_PATH, destination);
  console.log(`数据库已备份到：${destination}`);
}

async function main() {
  const [command, argument] = process.argv.slice(2);
  if (!command || command === "--help" || command === "-h") {
    console.log(`用法:
  node server/dist/cli.js reset-admin             重置本地管理员密码（交互式）
  node server/dist/cli.js backup <目标文件>        备份 SQLite 数据库
环境变量:
  CLIPMILL_DATA_DIR  数据目录（默认 ./.data）
  ADMIN_PASSWORD     非交互式重置密码（可选，避免交互）`);
    return;
  }

  const db = openDatabase();
  try {
    if (command === "reset-admin") {
      await resetAdmin(db);
      return;
    }
    if (command === "backup") {
      if (!argument) throw new Error("请指定备份文件路径");
      backup(db, argument);
      return;
    }
    throw new Error(`未知命令：${command}`);
  } finally {
    db.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});