import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_BASELINE,
  actualMinutes,
  baselineMinutes,
  calibrateBaseline,
  computeSaving,
  sanitizeBaselineParams,
  summarizeSavings,
} from "../../src/shared/stats";

test("default baseline matches the documented worked example", () => {
  const minutes = baselineMinutes({
    outputSeconds: 180,
    imageCount: 30,
    videoClipCount: 0,
    subtitleCueCount: 30,
    totalExportMs: 0,
  });
  assert.equal(minutes, 98);
});

test("actual time includes editing and export wait", () => {
  assert.equal(actualMinutes({ activeMs: 22 * 60_000, totalExportMs: 3 * 60_000 }), 25);
});

test("saving, rate and speedup", () => {
  const saving = computeSaving({
    baselineMinutes: 98,
    activeMs: 22 * 60_000,
    totalExportMs: 3 * 60_000,
    excluded: false,
  });
  assert.equal(saving.quality, "ok");
  assert.equal(saving.savedMinutes, 73);
  assert.equal(Math.round(saving.savingRate! * 1000) / 10, 74.5);
  assert.equal(Math.round(saving.speedup! * 100) / 100, 3.92);
});

test("overrun is negative, not clamped", () => {
  const saving = computeSaving({
    baselineMinutes: 60,
    activeMs: 100 * 60_000,
    totalExportMs: 0,
    excluded: false,
  });
  assert.equal(saving.savedMinutes, -40);
  assert.ok(saving.savedMinutes < 0);
});

test("insufficient editing time is excluded from headline totals", () => {
  const summary = summarizeSavings([
    { baselineMinutes: 90, activeMs: 30_000, totalExportMs: 2 * 60_000, excluded: false },
    { baselineMinutes: 90, activeMs: 30 * 60_000, totalExportMs: 0, excluded: false },
    { baselineMinutes: 90, activeMs: 30 * 60_000, totalExportMs: 0, excluded: true },
  ]);
  assert.equal(summary.totalCount, 3);
  assert.equal(summary.validCount, 1);
  assert.equal(summary.insufficientCount, 1);
  assert.equal(summary.excludedCount, 1);
  assert.equal(summary.baselineMinutes, 90);
  assert.equal(summary.actualMinutes, 30);
  assert.equal(summary.savedMinutes, 60);
  assert.equal(summary.positiveMinutes, 60);
  assert.equal(summary.overrunMinutes, 0);
  assert.equal(summary.credibility, 1 / 3);
});

test("summary separates positive savings from overrun", () => {
  const summary = summarizeSavings([
    { baselineMinutes: 100, activeMs: 40 * 60_000, totalExportMs: 0, excluded: false },
    { baselineMinutes: 50, activeMs: 90 * 60_000, totalExportMs: 0, excluded: false },
  ]);
  assert.equal(summary.savedMinutes, 20);
  assert.equal(summary.positiveMinutes, 60);
  assert.equal(summary.overrunMinutes, -40);
  assert.equal(summary.savingRate, 20 / 150);
});

test("calibration scales variable terms and clamps the factor", () => {
  const result = calibrateBaseline(DEFAULT_BASELINE, [
    { baselineMinutes: 100, manualMinutes: 150 },
    { baselineMinutes: 80, manualMinutes: 120 },
    { baselineMinutes: 60, manualMinutes: 90 },
  ]);
  assert.equal(result.count, 3);
  assert.equal(result.factor, 1.5);
  assert.equal(result.next.perPhotoMin, 2.25);
  assert.equal(result.next.fixedMin, DEFAULT_BASELINE.fixedMin);
  assert.equal(result.next.exportOverheadMin, DEFAULT_BASELINE.exportOverheadMin);
});

test("calibration needs three samples and keeps params otherwise", () => {
  const result = calibrateBaseline(DEFAULT_BASELINE, [{ baselineMinutes: 100, manualMinutes: 200 }]);
  assert.equal(result.factor, null);
  assert.deepEqual(result.next, DEFAULT_BASELINE);
});

test("sanitize clamps hostile parameter input", () => {
  const params = sanitizeBaselineParams({ fixedMin: -5, perPhotoMin: 999, perOutputMin: Number.NaN });
  assert.equal(params.fixedMin, 0);
  assert.equal(params.perPhotoMin, 60);
  assert.equal(params.perOutputMin, DEFAULT_BASELINE.perOutputMin);
});