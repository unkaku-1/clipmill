import type {
  AdminOverviewResult,
  DepartmentStats,
  MonthlyPoint,
  MyStatsResult,
  ProductionListResult,
  ProductionRow,
  RangeInfo,
  UserStatsRow,
} from "../../src/shared/api";
import {
  baselineMinutes as baselineMinutesShared,
  computeSaving,
  summarizeSavings,
  type BaselineParams,
  type SavingRecord,
  type StatsSummary,
} from "../../src/shared/stats";
import { asNumber, asString, type Db } from "./db";
import { HttpError } from "./http";
import { getBaselineParams } from "./settings";
import { TZ_NAME } from "./config";

const MONTH_FORMAT = new Intl.DateTimeFormat("en-CA", { timeZone: TZ_NAME, year: "numeric", month: "2-digit" });

export function parseRange(url: URL): RangeInfo {
  const nowMs = Date.now();
  const rawFrom = url.searchParams.get("from");
  const rawTo = url.searchParams.get("to");
  const from = rawFrom ? Number(rawFrom) : nowMs - 30 * 24 * 60 * 60 * 1000;
  const to = rawTo ? Number(rawTo) : nowMs;
  if (!Number.isFinite(from) || !Number.isFinite(to) || from <= 0 || to <= 0) {
    throw new HttpError(400, "invalid_range", "时间范围不正确");
  }
  if (from >= to) throw new HttpError(400, "invalid_range", "开始时间必须早于结束时间");
  if (to - from > 5 * 365 * 24 * 60 * 60 * 1000) throw new HttpError(400, "invalid_range", "时间范围过大");
  return { from: Math.floor(from), to: Math.floor(to) };
}

interface RawProductionRow extends Record<string, unknown> {
  id: string;
  user_id: number;
  project_id: string;
  project_name: string;
  first_export_at: number;
  last_export_at: number;
  export_count: number;
  output_seconds: number;
  clip_count: number;
  image_count: number;
  video_clip_count: number;
  subtitle_cue_count: number;
  resolution: string;
  codec: string;
  total_export_ms: number;
  bytes: number;
  active_ms: number;
  baseline_minutes: number;
  manual_estimate_minutes: number | null;
  excluded: number;
  username: string;
  display_name: string;
  department: string;
}

function productionFromRow(row: RawProductionRow): ProductionRow {
  const baseline = asNumber(row.baseline_minutes);
  const activeMs = asNumber(row.active_ms);
  const totalExportMs = asNumber(row.total_export_ms);
  const excluded = asNumber(row.excluded) !== 0;
  const saving = computeSaving({ baselineMinutes: baseline, activeMs, totalExportMs, excluded });
  return {
    id: asString(row.id),
    userId: asNumber(row.user_id),
    username: asString(row.username),
    displayName: asString(row.display_name),
    department: asString(row.department),
    projectId: asString(row.project_id),
    projectName: asString(row.project_name),
    firstExportAt: asNumber(row.first_export_at),
    lastExportAt: asNumber(row.last_export_at),
    exportCount: asNumber(row.export_count, 1),
    outputSeconds: asNumber(row.output_seconds),
    clipCount: asNumber(row.clip_count),
    imageCount: asNumber(row.image_count),
    videoClipCount: asNumber(row.video_clip_count),
    subtitleCueCount: asNumber(row.subtitle_cue_count),
    resolution: asString(row.resolution, "1080p"),
    codec: asString(row.codec, "avc"),
    totalExportMs,
    bytes: asNumber(row.bytes),
    activeMs,
    baselineMinutes: baseline,
    manualEstimateMinutes: row.manual_estimate_minutes === null ? null : asNumber(row.manual_estimate_minutes),
    excluded,
    quality: saving.quality,
    actualMinutes: saving.actualMinutes,
    savedMinutes: saving.savedMinutes,
    savingRate: saving.savingRate,
    speedup: saving.speedup,
  };
}

function savingRecord(row: ProductionRow): SavingRecord {
  return {
    baselineMinutes: row.baselineMinutes,
    activeMs: row.activeMs,
    totalExportMs: row.totalExportMs,
    excluded: row.excluded,
  };
}

export interface ProductionFilter {
  from: number;
  to: number;
  userId?: number;
  department?: string;
  includeExcluded?: boolean;
  q?: string;
}

function whereClause(filter: ProductionFilter): { sql: string; params: (string | number)[] } {
  const clauses: string[] = ["p.first_export_at >= ?", "p.first_export_at <= ?"];
  const params: (string | number)[] = [filter.from, filter.to];
  if (filter.userId !== undefined) {
    clauses.push("p.user_id = ?");
    params.push(filter.userId);
  }
  if (filter.department) {
    clauses.push("COALESCE(NULLIF(u.department, ''), '未设置') = ?");
    params.push(filter.department);
  }
  if (filter.q?.trim()) {
    const term = `%${filter.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    clauses.push("(p.project_name LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\' OR u.display_name LIKE ? ESCAPE '\\')");
    params.push(term, term, term);
  }
  return { sql: clauses.join(" AND "), params };
}

function fetchRows(db: Db, filter: ProductionFilter): ProductionRow[] {
  const where = whereClause(filter);
  const rows = db
    .prepare(
      `SELECT p.*, u.username, u.display_name, u.department
       FROM productions p JOIN users u ON u.id = p.user_id
       WHERE ${where.sql}
       ORDER BY p.first_export_at DESC`,
    )
    .all(...where.params) as unknown as RawProductionRow[];
  return rows.map(productionFromRow);
}

export function queryProductions(
  db: Db,
  filter: ProductionFilter & { page: number; pageSize: number },
): ProductionListResult {
  const where = whereClause(filter);
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS n FROM productions p JOIN users u ON u.id = p.user_id WHERE ${where.sql}`)
    .get(...where.params);
  const rows = db
    .prepare(
      `SELECT p.*, u.username, u.display_name, u.department
       FROM productions p JOIN users u ON u.id = p.user_id
       WHERE ${where.sql}
       ORDER BY p.first_export_at DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...where.params, filter.pageSize, (filter.page - 1) * filter.pageSize) as unknown as RawProductionRow[];
  return {
    rows: rows.map(productionFromRow),
    total: totalRow ? asNumber(totalRow.n) : 0,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

export function allProductions(db: Db, filter: ProductionFilter): ProductionRow[] {
  return fetchRows(db, filter);
}

export function myStats(db: Db, userId: number, range: RangeInfo): MyStatsResult {
  const rows = fetchRows(db, { from: range.from, to: range.to, userId });
  return {
    range,
    summary: summarizeRows(rows),
    monthly: monthlyPoints(rows, range),
    productions: rows,
    params: getBaselineParams(db),
  };
}

export function adminOverview(
  db: Db,
  range: RangeInfo,
  department?: string,
  includeExcluded = false,
): AdminOverviewResult {
  const rows = fetchRows(db, { from: range.from, to: range.to, department, includeExcluded });
  const users = userStats(db, range, department);
  return {
    range,
    summary: summarizeRows(rows),
    monthly: monthlyPoints(rows, range),
    departments: departmentStats(rows),
    topUsers: users.filter((u) => u.productions > 0).slice(0, 10),
    params: getBaselineParams(db),
  };
}

function summarizeRows(rows: ProductionRow[]): StatsSummary {
  return summarizeSavings(rows.map(savingRecord));
}

function monthKey(timestamp: number): string {
  return MONTH_FORMAT.format(new Date(timestamp));
}

function monthKeys(from: number, to: number): string[] {
  const startKey = monthKey(from);
  const endKey = monthKey(to);
  const [startYear, startMonth] = startKey.split("-").map(Number);
  const [endYear, endMonth] = endKey.split("-").map(Number);
  if (!startYear || !startMonth || !endYear || !endMonth) return [];
  const keys: string[] = [];
  let year = startYear;
  let month = startMonth;
  for (let guard = 0; guard < 120; guard++) {
    keys.push(`${year}-${String(month).padStart(2, "0")}`);
    if (year === endYear && month === endMonth) break;
    month++;
    if (month > 12) {
      month = 1;
      year++;
    }
  }
  return keys;
}

function monthlyPoints(rows: ProductionRow[], range: RangeInfo): MonthlyPoint[] {
  const buckets = new Map<string, ProductionRow[]>();
  for (const key of monthKeys(range.from, range.to)) buckets.set(key, []);
  for (const row of rows) {
    const key = monthKey(row.firstExportAt);
    const list = buckets.get(key);
    if (list) list.push(row);
    else buckets.set(key, [row]);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, list]) => {
      const summary = summarizeSavings(list.map(savingRecord));
      return {
        month,
        productions: summary.validCount,
        baselineMinutes: summary.baselineMinutes,
        actualMinutes: summary.actualMinutes,
        savedMinutes: summary.savedMinutes,
      };
    });
}

function departmentStats(rows: ProductionRow[]): DepartmentStats[] {
  const groups = new Map<string, ProductionRow[]>();
  for (const row of rows) {
    const key = row.department.trim() || "未设置";
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.entries()]
    .map(([department, list]) => {
      const summary = summarizeSavings(list.map(savingRecord));
      return {
        department,
        users: new Set(list.map((r) => r.userId)).size,
        productions: summary.validCount,
        baselineMinutes: summary.baselineMinutes,
        actualMinutes: summary.actualMinutes,
        savedMinutes: summary.savedMinutes,
      };
    })
    .sort((a, b) => b.savedMinutes - a.savedMinutes);
}

interface UserRow extends Record<string, unknown> {
  id: number;
  username: string;
  display_name: string;
  department: string;
  role: string;
  auth_source: string;
  is_active: number;
  last_login_at: number | null;
}

export function userStats(db: Db, range: RangeInfo, department?: string): UserStatsRow[] {
  const users = db.prepare("SELECT * FROM users ORDER BY display_name, username").all() as unknown as UserRow[];
  const rows = fetchRows(db, { from: range.from, to: range.to, department, includeExcluded: true });
  const byUser = new Map<number, ProductionRow[]>();
  for (const row of rows) {
    const list = byUser.get(row.userId);
    if (list) list.push(row);
    else byUser.set(row.userId, [row]);
  }
  return users
    .map((u) => {
      const list = byUser.get(asNumber(u.id)) ?? [];
      const summary = summarizeSavings(list.map(savingRecord));
      return {
        id: asNumber(u.id),
        username: asString(u.username),
        displayName: asString(u.display_name),
        department: asString(u.department),
        role: (asString(u.role) === "admin" ? "admin" : "user") as UserStatsRow["role"],
        authSource: (asString(u.auth_source) === "local" ? "local" : "ldap") as UserStatsRow["authSource"],
        isActive: asNumber(u.is_active, 1) !== 0,
        lastLoginAt: u.last_login_at === null ? null : asNumber(u.last_login_at),
        productions: summary.validCount,
        baselineMinutes: summary.baselineMinutes,
        actualMinutes: summary.actualMinutes,
        savedMinutes: summary.savedMinutes,
      };
    })
    .sort((a, b) => b.savedMinutes - a.savedMinutes || a.username.localeCompare(b.username));
}

export function recalcBaselines(db: Db): number {
  const params = getBaselineParams(db);
  const rows = db.prepare("SELECT * FROM productions").all() as unknown as RawProductionRow[];
  const update = db.prepare("UPDATE productions SET baseline_minutes = ?, baseline_params_json = ? WHERE id = ?");
  let changed = 0;
  for (const row of rows) {
    const baseline = baselineFor(row, params);
    update.run(baseline, JSON.stringify(params), asString(row.id));
    changed++;
  }
  return changed;
}

function baselineFor(row: RawProductionRow, params: BaselineParams): number {
  const outputSeconds = asNumber(row.output_seconds);
  const imageCount = asNumber(row.image_count);
  const videoClipCount = asNumber(row.video_clip_count);
  const subtitleCueCount = asNumber(row.subtitle_cue_count);
  // Keep the formula in one place: delegate to the shared implementation.
  const facts = { outputSeconds, imageCount, videoClipCount, subtitleCueCount, totalExportMs: 0 };
  return baselineMinutesShared(facts, params);
}

export function setExcluded(db: Db, productionId: string, excluded: boolean): ProductionRow {
  const result = db.prepare("UPDATE productions SET excluded = ?, updated_at = ? WHERE id = ?").run(excluded ? 1 : 0, Date.now(), productionId);
  if (asNumber(result.changes) === 0) throw new HttpError(404, "not_found", "成片记录不存在");
  const row = db
    .prepare(
      `SELECT p.*, u.username, u.display_name, u.department
       FROM productions p JOIN users u ON u.id = p.user_id WHERE p.id = ?`,
    )
    .get(productionId) as unknown as RawProductionRow | undefined;
  if (!row) throw new HttpError(404, "not_found", "成片记录不存在");
  return productionFromRow(row);
}

