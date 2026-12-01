import type { MonthlyPoint } from "@/shared/api";
import { formatMonthLabel } from "@/lib/formatStats";

export function MonthlySavingsChart({ data, height = 170 }: { data: MonthlyPoint[]; height?: number }) {
  const max = Math.max(1, ...data.flatMap((point) => [point.baselineMinutes, point.actualMinutes]));
  const hasData = data.some((point) => point.baselineMinutes > 0 || point.actualMinutes > 0);
  const baselineTotal = data.reduce((sum, point) => sum + point.baselineMinutes, 0);
  const actualTotal = data.reduce((sum, point) => sum + point.actualMinutes, 0);

  return (
    <div className="rounded-xl border border-line bg-ink-2 p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[13px] font-semibold text-paper">月度工时对比</div>
          <div className="mt-0.5 text-[11px] text-fog">手工基准（估算） vs 实际投入；单位：分钟</div>
        </div>
        <div className="flex items-center gap-4 text-[11px] text-fog">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm bg-amber" /> 手工基准
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm bg-moss" /> 实际
          </span>
        </div>
      </div>

      {!hasData ? (
        <div className="flex h-[120px] items-center justify-center rounded-lg border border-dashed border-line text-xs text-fog">
          这个时间段还没有成片数据
        </div>
      ) : (
        <div className="flex items-end gap-3 overflow-x-auto pb-1" style={{ height }} role="img" aria-label="月度手工基准与实际工时柱状图">
          {data.map((point) => {
            const baselineHeight = Math.max(2, (point.baselineMinutes / max) * (height - 42));
            const actualHeight = Math.max(2, (point.actualMinutes / max) * (height - 42));
            return (
              <div key={point.month} className="flex min-w-[48px] flex-1 flex-col items-center justify-end gap-1.5">
                <div className="flex h-[calc(100%-20px)] w-full items-end justify-center gap-1">
                  <div
                    className="w-3 rounded-t-sm bg-amber/80 transition-[height] duration-300"
                    style={{ height: baselineHeight }}
                    title={`${point.month} 手工基准 ${Math.round(point.baselineMinutes)} 分钟`}
                  />
                  <div
                    className="w-3 rounded-t-sm bg-moss/80 transition-[height] duration-300"
                    style={{ height: actualHeight }}
                    title={`${point.month} 实际 ${Math.round(point.actualMinutes)} 分钟`}
                  />
                </div>
                <div className="text-[10px] text-fog">{formatMonthLabel(point.month)}</div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-line/70 pt-3 font-mono text-[11px] text-fog">
        <span>基准合计 {Math.round(baselineTotal)} 分钟</span>
        <span>实际合计 {Math.round(actualTotal)} 分钟</span>
        <span className={baselineTotal - actualTotal >= 0 ? "text-moss" : "text-danger"}>
          净节省 {Math.round(baselineTotal - actualTotal)} 分钟
        </span>
      </div>
    </div>
  );
}