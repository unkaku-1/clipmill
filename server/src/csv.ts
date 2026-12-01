import type { ProductionRow } from "../../src/shared/api";
import { TZ_NAME } from "./config";

const DATE_FORMAT = new Intl.DateTimeFormat("zh-CN", {
  timeZone: TZ_NAME,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function csvCell(value: string | number | null): string {
  if (value === null) return "";
  let text = String(value);
  // Excel formula injection: a leading = + - @ or tab/CR is executed as a formula.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function qualityLabel(row: ProductionRow): string {
  if (row.quality === "excluded") return "已排除";
  if (row.quality === "insufficient") return "数据不足";
  return "有效";
}

export function productionsCsv(rows: ProductionRow[]): string {
  const headers = [
    "成片日期",
    "用户名",
    "姓名",
    "部门",
    "工程名称",
    "输出时长(秒)",
    "图片数",
    "视频片段数",
    "字幕条数",
    "分辨率",
    "编码",
    "导出次数",
    "编辑有效(分钟)",
    "导出等待(分钟)",
    "实际工时(分钟)",
    "手工基准(分钟)",
    "净节省(分钟)",
    "节省率",
    "手工自评(分钟)",
    "数据质量",
    "是否排除",
  ];
  const lines = [headers.map(csvCell).join(",")];
  for (const row of rows) {
    lines.push(
      [
        csvCell(DATE_FORMAT.format(new Date(row.firstExportAt))),
        csvCell(row.username),
        csvCell(row.displayName),
        csvCell(row.department || "未设置"),
        csvCell(row.projectName),
        csvCell(round1(row.outputSeconds)),
        csvCell(row.imageCount),
        csvCell(row.videoClipCount),
        csvCell(row.subtitleCueCount),
        csvCell(row.resolution),
        csvCell(row.codec),
        csvCell(row.exportCount),
        csvCell(round1(row.activeMs / 60_000)),
        csvCell(round1(row.totalExportMs / 60_000)),
        csvCell(round1(row.actualMinutes)),
        csvCell(round1(row.baselineMinutes)),
        csvCell(round1(row.savedMinutes)),
        csvCell(row.savingRate === null ? "" : `${round1(row.savingRate * 100)}%`),
        csvCell(row.manualEstimateMinutes === null ? "" : round1(row.manualEstimateMinutes)),
        csvCell(qualityLabel(row)),
        csvCell(row.excluded ? "是" : "否"),
      ].join(","),
    );
  }
  // BOM so Excel opens Chinese headers correctly.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}