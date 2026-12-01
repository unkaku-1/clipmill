import { create } from "zustand";
import { api, ApiError } from "@/lib/api";
import type { ActivityBeatResult, ActivityStartResult, ProductionReport, ProductionResult } from "@/shared/api";

interface TelemetryState {
  running: boolean;
  activeMs: number;
  projectId: string | null;
}

export const useTelemetry = create<TelemetryState>(() => ({
  running: false,
  activeMs: 0,
  projectId: null,
}));

interface Current {
  projectId: string;
  projectName: string;
  sessionId: string | null;
}

const HEARTBEAT_MS = 20_000;
const IDLE_MS = 120_000;
const STOP_URL = "/api/activity/stop";

let current: Current | null = null;
let paused = false;
let timer: ReturnType<typeof setInterval> | null = null;
let lastInput = Date.now();
let listenersReady = false;
let starting = false;

function markInput() {
  lastInput = Date.now();
}

function ensureListeners() {
  if (listenersReady || typeof window === "undefined") return;
  listenersReady = true;
  const touch = () => markInput();
  window.addEventListener("pointerdown", touch, { passive: true });
  window.addEventListener("keydown", touch);
  window.addEventListener("wheel", touch, { passive: true });
  window.addEventListener("touchstart", touch, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") markInput();
  });
  window.addEventListener("pagehide", () => {
    const session = current;
    if (!session?.sessionId) return;
    try {
      const body = new Blob([JSON.stringify({ sessionId: session.sessionId })], { type: "application/json" });
      navigator.sendBeacon(STOP_URL, body);
      session.sessionId = null;
    } catch {
      // The page is going away; losing the last few seconds is acceptable.
    }
  });
  window.addEventListener("pageshow", () => {
    if (current && !current.sessionId) void startSession();
  });
}

async function startSession() {
  if (!current || starting) return;
  starting = true;
  try {
    const result = await api<ActivityStartResult>("/api/activity/start", {
      method: "POST",
      body: { projectId: current.projectId, projectName: current.projectName },
      skipUnauthorized: true,
    });
    if (current) current.sessionId = result.sessionId;
    useTelemetry.setState({ activeMs: result.activeMs });
  } catch {
    // The next heartbeat retries; auth failures are handled by the API layer.
  } finally {
    starting = false;
  }
}

function isActive() {
  return !paused && document.visibilityState === "visible" && Date.now() - lastInput < IDLE_MS;
}

async function flushBeat() {
  const session = current;
  if (!session?.sessionId || !isActive()) return;
  const sessionId = session.sessionId;
  try {
    const result = await api<ActivityBeatResult>("/api/activity/beat", {
      method: "POST",
      body: { sessionId },
      skipUnauthorized: true,
    });
    if (current?.sessionId === sessionId) useTelemetry.setState({ activeMs: result.activeMs });
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 409)) {
      if (current?.sessionId === sessionId) current.sessionId = null;
      void startSession();
    }
  }
}

async function tick() {
  if (!current) return;
  if (!current.sessionId) {
    if (isActive()) void startSession();
    return;
  }
  if (!isActive()) return;
  await flushBeat();
}

export async function attachTelemetry(projectId: string, projectName: string) {
  ensureListeners();
  if (current?.projectId === projectId) return;
  await detachTelemetry();
  current = { projectId, projectName, sessionId: null };
  paused = false;
  lastInput = Date.now();
  useTelemetry.setState({ running: true, activeMs: 0, projectId });
  await startSession();
  if (timer) clearInterval(timer);
  timer = setInterval(() => void tick(), HEARTBEAT_MS);
}

export async function detachTelemetry() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  const sessionId = current?.sessionId;
  current = null;
  useTelemetry.setState({ running: false, activeMs: 0, projectId: null });
  if (!sessionId) return;
  try {
    await api("/api/activity/stop", {
      method: "POST",
      body: { sessionId },
      skipUnauthorized: true,
    });
  } catch {
    // Best effort: the server closes stale sessions on its own.
  }
}

/** Kill the timer before starting an export, so export wait is not double-counted. */
export function pauseTelemetry() {
  void flushBeat();
  paused = true;
}

export function resumeTelemetry() {
  paused = false;
  lastInput = Date.now();
}

export async function reportProduction(payload: ProductionReport): Promise<ProductionResult> {
  await flushBeat();
  const send = () =>
    api<ProductionResult>("/api/productions", {
      method: "POST",
      body: payload,
      skipUnauthorized: true,
    });
  try {
    return await send();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) throw error;
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    return await send();
  }
}

export async function reportManualEstimate(projectId: string, minutes: number | null) {
  await api(`/api/productions/${encodeURIComponent(projectId)}/manual-estimate`, {
    method: "PUT",
    body: { minutes },
    skipUnauthorized: true,
  });
}

export function formatActiveClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}