export function formatHours(minutes: number): string {
  const hours = minutes / 60;
  if (Math.abs(hours) >= 10) return `${hours.toFixed(1)} 小时`;
  return `${hours.toFixed(2)} 小时`;
}

export function formatMinutes(minutes: number): string {
  const rounded = Math.round(minutes * 10) / 10;
  if (Math.abs(rounded) >= 60) {
    const hours = Math.floor(Math.abs(rounded) / 60);
    const rest = Math.round(Math.abs(rounded) % 60);
    return `${rounded < 0 ? "-" : ""}${hours} 小时 ${rest} 分`;
  }
  return `${rounded} 分钟`;
}

export function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

export function formatSpeedup(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1)}×`;
}

export function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });
}

export function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function formatMonthLabel(month: string): string {
  const [, m] = month.split("-");
  return m ? `${Number(m)}月` : month;
}

export function formatOutput(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return minutes > 0 ? `${minutes}:${String(rest).padStart(2, "0")}` : `0:${String(rest).padStart(2, "0")}`;
}

export function qualityLabel(quality: "ok" | "insufficient" | "excluded"): string {
  if (quality === "excluded") return "已排除";
  if (quality === "insufficient") return "数据不足";
  return "有效";
}