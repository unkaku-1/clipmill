import { randomUUID } from "node:crypto";
import type { ProductionReport, ProductionResult } from "../../src/shared/api";
import { baselineMinutes, dataQuality, sanitizeBaselineParams, type BaselineParams, type ProductionFacts } from "../../src/shared/stats";
import { asNumber, asString, now, type Db } from "./db";
import { HttpError, numberInRange, optionalString, requireString } from "./http";
import { sumActiveMs } from "./activity";
import { getBaselineParams } from "./settings";

export interface ProductionInput extends ProductionReport {}

function validProjectId(value: unknown): string {
  const projectId = requireString(value, "工程 id", 120);
  if (!/^[A-Za-z0-9._:-]+$/.test(projectId)) throw new HttpError(400, "invalid_input", "工程 id 格式不正确");
  return projectId;
}

export function reportProduction(db: Db, userId: number, input: ProductionInput): ProductionResult {
  const projectId = validProjectId(input.projectId);
  const projectName = (optionalString(input.projectName, 200) || "未命名工程").trim();
  const outputSeconds = numberInRange(input.outputSeconds, "成片时长", 0.1, 7_200);
  const clipCount = numberInRange(input.clipCount, "镜头数", 0, 10_000);
  const imageCount = numberInRange(input.imageCount, "图片数", 0, 10_000);
  const videoClipCount = numberInRange(input.videoClipCount, "视频片段数", 0, 10_000);
  const subtitleCueCount = numberInRange(input.subtitleCueCount, "字幕条数", 0, 10_000);
  const exportMs = numberInRange(input.exportMs, "导出耗时", 0, 6 * 60 * 60 * 1000);
  const bytes = numberInRange(input.bytes, "文件大小", 0, 1e12);
  const resolution = input.resolution === "4k" ? "4k" : "1080p";
  const codec = optionalString(input.codec, 20) || "avc";
  const at = now();

  const existing = db
    .prepare("SELECT * FROM productions WHERE user_id = ? AND project_id = ?")
    .get(userId, projectId);

  let params: BaselineParams;
  if (existing) {
    try {
      params = sanitizeBaselineParams(JSON.parse(asString(existing.baseline_params_json, "{}")));
    } catch {
      params = getBaselineParams(db);
    }
  } else {
    params = getBaselineParams(db);
  }

  const facts: ProductionFacts = { outputSeconds, imageCount, videoClipCount, subtitleCueCount, totalExportMs: exportMs };
  const baseline = baselineMinutes(facts, params);
  const activeMs = sumActiveMs(db, userId, projectId);
  const paramsJson = JSON.stringify(params);

  if (existing) {
    db.prepare(
      `UPDATE productions SET
        project_name = ?, last_export_at = ?, export_count = export_count + 1,
        output_seconds = ?, clip_count = ?, image_count = ?, video_clip_count = ?, subtitle_cue_count = ?,
        resolution = ?, codec = ?, total_export_ms = total_export_ms + ?, bytes = ?,
        active_ms = ?, baseline_minutes = ?, baseline_params_json = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      projectName,
      at,
      outputSeconds,
      clipCount,
      imageCount,
      videoClipCount,
      subtitleCueCount,
      resolution,
      codec,
      exportMs,
      bytes,
      activeMs,
      baseline,
      paramsJson,
      at,
      asString(existing.id),
    );
    return resultOf(asString(existing.id), baseline, activeMs, asNumber(existing.total_export_ms) + exportMs, asNumber(existing.export_count) + 1);
  }

  const id = randomUUID();
  db.prepare(
    `INSERT INTO productions (
      id, user_id, project_id, project_name, first_export_at, last_export_at, export_count,
      output_seconds, clip_count, image_count, video_clip_count, subtitle_cue_count,
      resolution, codec, total_export_ms, bytes, active_ms,
      baseline_minutes, baseline_params_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    userId,
    projectId,
    projectName,
    at,
    at,
    outputSeconds,
    clipCount,
    imageCount,
    videoClipCount,
    subtitleCueCount,
    resolution,
    codec,
    exportMs,
    bytes,
    activeMs,
    baseline,
    paramsJson,
    at,
    at,
  );
  return resultOf(id, baseline, activeMs, exportMs, 1);
}

function resultOf(id: string, baseline: number, activeMs: number, totalExportMs: number, exportCount: number): ProductionResult {
  const actual = (activeMs + totalExportMs) / 60_000;
  return {
    productionId: id,
    baselineMinutes: round1(baseline),
    actualMinutes: round1(actual),
    savedMinutes: round1(baseline - actual),
    quality: dataQuality({ activeMs, excluded: false }),
    exportCount,
  };
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}

export function setManualEstimate(db: Db, userId: number, projectId: string, minutes: number | null) {
  const value = minutes === null ? null : numberInRange(minutes, "手工耗时", 1, 10_000);
  const result = db
    .prepare("UPDATE productions SET manual_estimate_minutes = ?, updated_at = ? WHERE user_id = ? AND project_id = ?")
    .run(value, now(), userId, projectId);
  if (asNumber(result.changes) === 0) throw new HttpError(404, "not_found", "成片记录不存在");
}