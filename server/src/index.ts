import { createServer } from "node:http";
import { HOST, PORT, VERSION, ensureDataDir, log, warn } from "./config";
import { openDatabase } from "./db";
import { seedAdmin } from "./auth";
import { seedSettings } from "./settings";
import { cleanupStale } from "./activity";
import { createApp } from "./app";

ensureDataDir();
const db = openDatabase();
seedSettings(db);
seedAdmin(db);

const router = createApp(db);
export const server = createServer((req, res) => {
  void router.handle(req, res);
});

server.listen(PORT, HOST, () => {
  log(`ClipMill API ${VERSION} listening on http://${HOST}:${PORT}`);
});

const cleanupTimer = setInterval(() => cleanupStale(db), 60 * 60 * 1000);
cleanupTimer.unref();

function shutdown(signal: string) {
  log(`received ${signal}, closing`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
  warn(`unhandled rejection: ${reason instanceof Error ? reason.stack || reason.message : String(reason)}`);
});