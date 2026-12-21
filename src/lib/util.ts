/** Logical design space. Every coordinate in a project lives in this space. */
export const DESIGN_W = 1920;
export const DESIGN_H = 1080;
export const FPS = 60;
export const FRAME = 1 / FPS;
export const PEAKS_PER_SECOND = 40;

/** Size of generated proxy (preview) images and thumbnails. */
export const PROXY_MAX = 1600;
export const THUMB_MAX = 240;
export const BLUR_MAX = 120;

export const MIN_CLIP = 0.4;
/** Allowed range for per-clip playback speed (video only). */
export const MIN_SPEED = 0.25;
export const MAX_SPEED = 4;

/** Normalised playback speed of a clip; older projects have no `speed` field. */
export function clipSpeed(clip: { speed?: number }): number {
  const value = Number(clip.speed ?? 1);
  return Number.isFinite(value) ? clamp(value, MIN_SPEED, MAX_SPEED) : 1;
}

/** Smallest/largest on-canvas scale for a shot (see Clip.frame). */
export const MIN_FRAME_SCALE = 0.05;
export const MAX_FRAME_SCALE = 4;

export interface NormalFrame {
  sx: number;
  sy: number;
  x: number;
  y: number;
  locked: boolean;
}

/** Normalise an optional Clip.frame, tolerating old projects and bad values. */
export function clipFrame(clip: { frame?: { sx?: number; sy?: number; x?: number; y?: number; locked?: boolean } }): NormalFrame {
  const f = clip.frame;
  const num = (v: unknown, fallback: number) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
  return {
    sx: clamp(num(f?.sx, 1), MIN_FRAME_SCALE, MAX_FRAME_SCALE),
    sy: clamp(num(f?.sy, 1), MIN_FRAME_SCALE, MAX_FRAME_SCALE),
    x: num(f?.x, 0),
    y: num(f?.y, 0),
    locked: f?.locked !== false,
  };
}

export function isFullFrame(f: NormalFrame): boolean {
  return Math.abs(f.sx - 1) < 1e-6 && Math.abs(f.sy - 1) < 1e-6 && Math.abs(f.x) < 1e-6 && Math.abs(f.y) < 1e-6;
}

/** The shot rectangle in 1920x1080 design space. */
export function frameRect(clip: { frame?: { sx?: number; sy?: number; x?: number; y?: number; locked?: boolean } }): { x: number; y: number; w: number; h: number } {
  const f = clipFrame(clip);
  const w = DESIGN_W * f.sx;
  const h = DESIGN_H * f.sy;
  return { x: (DESIGN_W - w) / 2 + f.x, y: (DESIGN_H - h) / 2 + f.y, w, h };
}

export function uid(prefix = ""): string {
  // crypto.randomUUID() is only exposed in secure contexts; LAN HTTP still works.
  const raw =
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");
  return prefix ? `${prefix}_${raw}` : raw;
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Snap a time to the nearest frame boundary. */
export const snapFrame = (t: number) => Math.round(t * FPS) / FPS;

/* Easing ------------------------------------------------------------ */

export const ease = {
  linear: (t: number) => t,
  inQuad: (t: number) => t * t,
  outQuad: (t: number) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inCubic: (t: number) => t * t * t,
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outQuart: (t: number) => 1 - Math.pow(1 - t, 4),
  outExpo: (t: number) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
  outBack: (t: number) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  outElastic: (t: number) => {
    if (t === 0 || t === 1) return t;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
  },
};

/* Deterministic pseudo random ------------------------------------- */

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Colors ------------------------------------------------------------- */

export function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function shade(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = (c: number) => Math.round(clamp(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount, 0, 255));
  return `#${[f(r), f(g), f(b)].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/* Formatting --------------------------------------------------------- */

export function formatTimecode(t: number, withFrames = true): string {
  const safe = Math.max(0, t);
  const totalFrames = Math.round(safe * FPS);
  const frames = totalFrames % FPS;
  const totalSec = Math.floor(totalFrames / FPS);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  const pad = (n: number) => String(n).padStart(2, "0");
  const base = h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  return withFrames ? `${base}.${pad(frames)}` : base;
}

export function formatDuration(t: number): string {
  const s = Math.round(t);
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}分${String(s % 60).padStart(2, "0")}秒` : `${s}秒`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function nextFrame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => r()));
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
