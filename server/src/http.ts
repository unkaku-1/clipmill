import type { IncomingMessage, ServerResponse } from "node:http";
import type { AuthUser } from "../../src/shared/api";
import { log } from "./config";

export interface RequestContext {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  params: Record<string, string>;
  user: AuthUser | null;
}

export type AuthMode = "public" | "user" | "admin";
export type Handler = (ctx: RequestContext) => Promise<void> | void;

interface Route {
  method: string;
  segments: string[];
  auth: AuthMode;
  handler: Handler;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function createRouter(getUser: (req: IncomingMessage) => AuthUser | null) {
  const routes: Route[] = [];

  function add(method: string, pattern: string, auth: AuthMode, handler: Handler) {
    routes.push({
      method: method.toUpperCase(),
      segments: pattern.split("/").filter(Boolean),
      auth,
      handler,
    });
  }

  function match(method: string, pathname: string): { route: Route; params: Record<string, string> } | null {
    const parts = pathname.split("/").filter(Boolean);
    for (const route of routes) {
      if (route.method !== method) continue;
      if (route.segments.length !== parts.length) continue;
      const params: Record<string, string> = {};
      let ok = true;
      for (let i = 0; i < route.segments.length; i++) {
        const want = route.segments[i];
        const got = parts[i];
        if (want.startsWith(":")) {
          params[want.slice(1)] = decodeURIComponent(got);
        } else if (want !== got) {
          ok = false;
          break;
        }
      }
      if (ok) return { route, params };
    }
    return null;
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url || "/", "http://localhost");
    const method = (req.method || "GET").toUpperCase();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    const found = match(method, url.pathname);
    if (!found) {
      sendError(res, 404, "not_found", "接口不存在");
      return;
    }

    if (isMutation(method) && !sameOrigin(req)) {
      sendError(res, 403, "bad_origin", "请求来源不合法");
      return;
    }

    const user = found.route.auth === "public" ? null : getUser(req);
    if (found.route.auth !== "public" && !user) {
      sendError(res, 401, "unauthorized", "请先登录");
      return;
    }
    if (found.route.auth === "admin" && user?.role !== "admin") {
      sendError(res, 403, "forbidden", "需要管理员权限");
      return;
    }

    try {
      await found.route.handler({ req, res, url, params: found.params, user });
    } catch (error) {
      if (error instanceof HttpError) {
        sendError(res, error.status, error.code, error.message);
        return;
      }
      log(`[http] ${method} ${url.pathname} failed: ${error instanceof Error ? error.stack || error.message : String(error)}`);
      if (!res.headersSent) sendError(res, 500, "internal_error", "服务器内部错误");
    }
  }

  return { add, handle };
}

function isMutation(method: string) {
  return method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
}

function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers.host;
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function sendJson(res: ServerResponse, status: number, data: unknown) {
  const body = JSON.stringify(data);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(body);
}

export function sendError(res: ServerResponse, status: number, code: string, message: string) {
  sendJson(res, status, { error: { code, message } });
}

export async function readJson<T = Record<string, unknown>>(req: IncomingMessage, limit = 32 * 1024): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > limit) throw new HttpError(413, "payload_too_large", "请求体过大");
    chunks.push(buf);
  }
  if (!chunks.length) return {} as T;
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(400, "bad_json", "请求格式不正确");
  }
}

export function parseCookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

export function setCookie(res: ServerResponse, name: string, value: string, maxAgeSeconds: number, secure: boolean) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (secure) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function clearCookie(res: ServerResponse, name: string, secure: boolean) {
  setCookie(res, name, "", 0, secure);
}

export function clientIp(req: IncomingMessage): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) return forwarded.split(",")[0].trim();
  return req.socket.remoteAddress || "unknown";
}

export function requireString(value: unknown, name: string, max = 500): string {
  if (typeof value !== "string" || !value.trim()) throw new HttpError(400, "invalid_input", `请填写${name}`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new HttpError(400, "invalid_input", `${name}过长`);
  return trimmed;
}

export function optionalString(value: unknown, max = 500): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new HttpError(400, "invalid_input", "字段格式不正确");
  return value.trim().slice(0, max);
}

export function numberInRange(value: unknown, name: string, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, "invalid_input", `${name}超出允许范围`);
  return n;
}