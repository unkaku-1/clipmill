export type RangePreset = "month" | "last" | "half" | "year";

export function rangeForPreset(preset: RangePreset, now = new Date()): { from: number; to: number } {
  const year = now.getFullYear();
  const month = now.getMonth();
  if (preset === "last") {
    const from = new Date(year, month - 1, 1).getTime();
    const to = new Date(year, month, 1).getTime() - 1;
    return { from, to };
  }
  if (preset === "half") {
    return { from: new Date(year, month - 5, 1).getTime(), to: now.getTime() };
  }
  if (preset === "year") {
    return { from: new Date(year, 0, 1).getTime(), to: now.getTime() };
  }
  return { from: new Date(year, month, 1).getTime(), to: now.getTime() };
}

export const RANGE_OPTIONS: { id: RangePreset; label: string }[] = [
  { id: "month", label: "本月" },
  { id: "last", label: "上月" },
  { id: "half", label: "近 6 个月" },
  { id: "year", label: "今年" },
];