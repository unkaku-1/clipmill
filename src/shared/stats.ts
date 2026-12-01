/**
 * Shared "work-hour saving" model.
 *
 * The browser uses these functions for the live baseline preview; the API uses
 * the exact same code for every number it stores or reports. Keep this module
 * free of DOM and Node APIs so both sides can import it.
 *
 * Baseline (what the same deliverable would take by hand):
 *
 *   B = fixed + photos*perPhoto + videoClips*perVideo + cues*perCue
 *       + outputMinutes*perOutput + exportOverhead
 *
 * Actual (what it took with ClipMill):
 *
 *   A = (activeEditMs + totalExportMs) / 60000
 *
 * Net saving:
 *
 *   S = B - A
 */

export interface BaselineParams {
  /** Fixed setup: intro/outro, logo, template, software. */
  fixedMin: number;
  /** Per imported still image. */
  perPhotoMin: number;
  /** Per video clip. */
  perVideoClipMin: number;
  /** Per subtitle cue (timing/formatting only, not translation). */
  perSubtitleCueMin: number;
  /** Per minute of finished video: transitions, titles, music, review. */
  perOutputMin: number;
  /** Manual export/check/re-export overhead. */
  exportOverheadMin: number;
}

export const DEFAULT_BASELINE: BaselineParams = {
  fixedMin: 15,
  perPhotoMin: 1.5,
  perVideoClipMin: 3,
  perSubtitleCueMin: 0.3,
  perOutputMin: 8,
  exportOverheadMin: 5,
};

/** A production needs at least this much *editing* time to count as measured. */
export const MIN_VALID_ACTIVE_MS = 60_000;

export type DataQuality = "ok" | "insufficient" | "excluded";

export interface ProductionFacts {
  outputSeconds: number;
  imageCount: number;
  videoClipCount: number;
  subtitleCueCount: number;
  totalExportMs: number;
}

export interface SavingRecord {
  baselineMinutes: number;
  activeMs: number;
  totalExportMs: number;
  excluded: boolean;
}

export interface SavingBreakdown {
  baselineMinutes: number;
  actualMinutes: number;
  savedMinutes: number;
  savingRate: number | null;
  speedup: number | null;
  quality: DataQuality;
}

export interface StatsSummary {
  /** Every production in the range, including excluded / insufficient ones. */
  totalCount: number;
  /** Productions that enter the headline numbers. */
  validCount: number;
  insufficientCount: number;
  excludedCount: number;
  baselineMinutes: number;
  actualMinutes: number;
  /** Net = baseline - actual. Can be negative. */
  savedMinutes: number;
  /** Sum of only the positive per-production savings. */
  positiveMinutes: number;
  /** Sum of only the negative per-production savings (<= 0). */
  overrunMinutes: number;
  savingRate: number | null;
  speedup: number | null;
  /** validCount / totalCount, 0 when there is nothing yet. */
  credibility: number;
}

export function clamp(n: number, lo: number, hi: number): number {
  return n < lo ? lo : n > hi ? hi : n;
}

function finite(n: unknown, fallback: number): number {
  const v = typeof n === "number" ? n : Number(n);
  return Number.isFinite(v) ? v : fallback;
}

/** Clamp admin input into a safe, explainable range. */
export function sanitizeBaselineParams(input: Partial<BaselineParams> | null | undefined): BaselineParams {
  const p = input ?? {};
  return {
    fixedMin: clamp(finite(p.fixedMin, DEFAULT_BASELINE.fixedMin), 0, 600),
    perPhotoMin: clamp(finite(p.perPhotoMin, DEFAULT_BASELINE.perPhotoMin), 0, 60),
    perVideoClipMin: clamp(finite(p.perVideoClipMin, DEFAULT_BASELINE.perVideoClipMin), 0, 120),
    perSubtitleCueMin: clamp(finite(p.perSubtitleCueMin, DEFAULT_BASELINE.perSubtitleCueMin), 0, 10),
    perOutputMin: clamp(finite(p.perOutputMin, DEFAULT_BASELINE.perOutputMin), 0, 300),
    exportOverheadMin: clamp(finite(p.exportOverheadMin, DEFAULT_BASELINE.exportOverheadMin), 0, 300),
  };
}

export function baselineMinutes(facts: ProductionFacts, params: BaselineParams = DEFAULT_BASELINE): number {
  const seconds = Math.max(0, finite(facts.outputSeconds, 0));
  const photos = Math.max(0, finite(facts.imageCount, 0));
  const videos = Math.max(0, finite(facts.videoClipCount, 0));
  const cues = Math.max(0, finite(facts.subtitleCueCount, 0));
  return (
    params.fixedMin +
    photos * params.perPhotoMin +
    videos * params.perVideoClipMin +
    cues * params.perSubtitleCueMin +
    (seconds / 60) * params.perOutputMin +
    params.exportOverheadMin
  );
}

export function actualMinutes(record: Pick<SavingRecord, "activeMs" | "totalExportMs">): number {
  return (Math.max(0, finite(record.activeMs, 0)) + Math.max(0, finite(record.totalExportMs, 0))) / 60_000;
}

export function dataQuality(record: Pick<SavingRecord, "activeMs" | "excluded">): DataQuality {
  if (record.excluded) return "excluded";
  return record.activeMs < MIN_VALID_ACTIVE_MS ? "insufficient" : "ok";
}

export function computeSaving(record: SavingRecord): SavingBreakdown {
  const actual = actualMinutes(record);
  const baseline = Math.max(0, finite(record.baselineMinutes, 0));
  const saved = baseline - actual;
  return {
    baselineMinutes: baseline,
    actualMinutes: actual,
    savedMinutes: saved,
    savingRate: baseline > 0 ? saved / baseline : null,
    speedup: actual > 0 ? baseline / actual : null,
    quality: dataQuality(record),
  };
}

/**
 * Aggregate rows for a KPI card set. Only `ok` rows enter the headline numbers;
 * insufficient and excluded rows stay visible as data-quality counters.
 */
export function summarizeSavings(records: SavingRecord[]): StatsSummary {
  const summary: StatsSummary = {
    totalCount: records.length,
    validCount: 0,
    insufficientCount: 0,
    excludedCount: 0,
    baselineMinutes: 0,
    actualMinutes: 0,
    savedMinutes: 0,
    positiveMinutes: 0,
    overrunMinutes: 0,
    savingRate: null,
    speedup: null,
    credibility: 0,
  };

  for (const record of records) {
    const saving = computeSaving(record);
    if (saving.quality === "excluded") {
      summary.excludedCount++;
      continue;
    }
    if (saving.quality === "insufficient") {
      summary.insufficientCount++;
      continue;
    }
    summary.validCount++;
    summary.baselineMinutes += saving.baselineMinutes;
    summary.actualMinutes += saving.actualMinutes;
    summary.savedMinutes += saving.savedMinutes;
    if (saving.savedMinutes > 0) summary.positiveMinutes += saving.savedMinutes;
    else summary.overrunMinutes += saving.savedMinutes;
  }

  summary.savingRate = summary.baselineMinutes > 0 ? summary.savedMinutes / summary.baselineMinutes : null;
  summary.speedup = summary.actualMinutes > 0 ? summary.baselineMinutes / summary.actualMinutes : null;
  summary.credibility = summary.totalCount > 0 ? summary.validCount / summary.totalCount : 0;
  return summary;
}

export interface CalibrationSample {
  baselineMinutes: number;
  manualMinutes: number;
}

export interface CalibrationResult {
  count: number;
  /** median(manual / formula), null when there are not enough usable samples. */
  factor: number | null;
  /** Parameters with the variable terms scaled by factor. */
  next: BaselineParams;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Scale the variable coefficients so the formula median matches what people
 * reported for hand-editing. Fixed setup and export overhead stay put.
 * Needs at least three usable samples; factor is limited to 0.5x..2x.
 */
export function calibrateBaseline(
  params: BaselineParams,
  samples: CalibrationSample[],
  minSamples = 3,
): CalibrationResult {
  const ratios = samples
    .filter((s) => s.baselineMinutes > 0 && s.manualMinutes > 0)
    .map((s) => s.manualMinutes / s.baselineMinutes);
  if (ratios.length < minSamples) {
    return { count: ratios.length, factor: null, next: params };
  }
  const factor = clamp(median(ratios), 0.5, 2);
  return {
    count: ratios.length,
    factor,
    next: {
      ...params,
      perPhotoMin: Math.round(params.perPhotoMin * factor * 100) / 100,
      perVideoClipMin: Math.round(params.perVideoClipMin * factor * 100) / 100,
      perSubtitleCueMin: Math.round(params.perSubtitleCueMin * factor * 100) / 100,
      perOutputMin: Math.round(params.perOutputMin * factor * 100) / 100,
    },
  };
}