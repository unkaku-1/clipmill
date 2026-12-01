import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, Clock3, RefreshCw, TrendingDown, TrendingUp } from "lucide-react";
import type { MyStatsResult } from "@/shared/api";
import { api, errorMessage } from "@/lib/api";
import { navigate } from "@/lib/router";
import { formatDate, formatHours, formatOutput, formatPercent, formatSpeedup, qualityLabel } from "@/lib/formatStats";
import { RANGE_OPTIONS, rangeForPreset, type RangePreset } from "@/lib/dateRanges";
import { IconButton, Segmented } from "@/components/ui/controls";
import { Wordmark } from "@/components/ui/feedback";
import { AuthMenu } from "@/components/auth/AuthMenu";
import { MonthlySavingsChart } from "@/components/ui/charts";

type Preset = RangePreset;

function rangeFor(preset: Preset): { from: number; to: number } {
  return rangeForPreset(preset);
}

export function MyStats() {
  const [preset, setPreset] = useState<Preset>("month");
  const [data, setData] = useState<MyStatsResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const range = useMemo(() => rangeFor(preset), [preset]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api<MyStatsResult>(`/api/stats/me?from=${range.from}&to=${range.to}`);
      setData(result);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to]);

  const summary = data?.summary;
  const saved = summary?.savedMinutes ?? 0;
  const positive = saved >= 0;

  return (
    <div className="noise h-full overflow-y-auto bg-ink-1">
      <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-line/70 bg-ink-1/90 px-6 backdrop-blur">
        <IconButton label="返回工程列表" onClick={() => navigate("#/")}>
          <ArrowLeft size={17} />
        </IconButton>
        <Wordmark />
        <div className="ml-2 text-[13px] font-medium text-mist">我的工时统计</div>
        <div className="flex-1" />
        <Segmented
          value={preset}
          onChange={(value) => setPreset(value)}
          options={RANGE_OPTIONS}
        />
        <IconButton label="刷新" onClick={() => void load()}>
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
        </IconButton>
        <AuthMenu />
      </header>

      <main className="mx-auto max-w-[1180px] px-6 py-8 pb-16">
        {error && (
          <div className="mb-6 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-[13px] text-[#ff9b9f]">
            {error}
            <button className="ml-3 underline" onClick={() => void load()}>
              重试
            </button>
          </div>
        )}

        {!data && loading ? (
          <div className="grid gap-4 md:grid-cols-4">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="h-28 animate-pulse rounded-xl border border-line bg-ink-2" />
            ))}
          </div>
        ) : data && summary ? (
          <>
            <section className="mb-6 overflow-hidden rounded-2xl border border-line bg-ink-2">
              <div className="film-edge" />
              <div className="flex flex-col gap-6 px-7 py-6 lg:flex-row lg:items-end lg:justify-between">
                <div>
                  <div className="mb-2 text-[11px] font-semibold tracking-[0.14em] text-fog uppercase">Net saving</div>
                  <div className={`flex items-end gap-3 ${positive ? "text-moss" : "text-danger"}`}>
                    <span className="font-mono text-[46px] leading-none font-bold tracking-tight">
                      {saved >= 0 ? "+" : ""}
                      {formatHours(saved)}
                    </span>
                    <span className="mb-1 text-xs text-fog">
                      {positive ? "净节省" : "超支"} · {summary.validCount} 条成片
                    </span>
                  </div>
                  <div className="mt-3 max-w-[560px] text-[12px] leading-relaxed text-fog">
                    按当前手工基准参数估算。实际工时为编辑器前台有效操作 + 导出等待，不含发布与审核。
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <MiniStat label="成片" value={`${summary.validCount}`} unit="条" />
                  <MiniStat label="实际工时" value={formatHours(summary.actualMinutes)} />
                  <MiniStat label="手工基准" value={formatHours(summary.baselineMinutes)} />
                  <MiniStat label="节省率" value={formatPercent(summary.savingRate)} />
                </div>
              </div>
              <div className="film-edge" />
            </section>

            <div className="mb-6 grid gap-4 md:grid-cols-4">
              <MetricCard
                icon={<Clock3 size={15} />}
                label="实际投入"
                value={formatHours(summary.actualMinutes)}
                hint={`${summary.validCount} 条有效成片`}
                tone="moss"
              />
              <MetricCard
                icon={<TrendingUp size={15} />}
                label="效率提升"
                value={formatSpeedup(summary.speedup)}
                hint="手工基准 ÷ 实际工时"
                tone="amber"
              />
              <MetricCard
                icon={<TrendingDown size={15} />}
                label="正向节省"
                value={formatHours(summary.positiveMinutes)}
                hint="只统计节省为正的成片"
                tone="moss"
              />
              <MetricCard
                icon={<TrendingDown size={15} />}
                label="超支"
                value={summary.overrunMinutes < 0 ? formatHours(Math.abs(summary.overrunMinutes)) : "0.00 小时"}
                hint={`${summary.insufficientCount} 条数据不足 · ${summary.excludedCount} 条已排除`}
                tone={summary.overrunMinutes < 0 ? "danger" : "fog"}
              />
            </div>

            <div className="mb-8">
              <MonthlySavingsChart data={data.monthly} />
            </div>

            <section className="overflow-hidden rounded-xl border border-line bg-ink-2">
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <div>
                  <div className="text-[13px] font-semibold text-paper">最近成片</div>
                  <div className="mt-0.5 text-[11px] text-fog">只显示当前账号；重复导出合并为一条</div>
                </div>
                <div className="font-mono text-[11px] text-fog">{summary.totalCount} 条记录</div>
              </div>
              {data.productions.length === 0 ? (
                <div className="px-4 py-12 text-center text-xs text-fog">导出第一条视频后，这里会自动出现。</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-left text-xs">
                    <thead className="border-b border-line/70 bg-ink-1/60 text-[10px] tracking-[0.08em] text-fog uppercase">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">日期</th>
                        <th className="px-3 py-2.5 font-medium">工程</th>
                        <th className="px-3 py-2.5 text-right font-medium">输出</th>
                        <th className="px-3 py-2.5 text-right font-medium">实际</th>
                        <th className="px-3 py-2.5 text-right font-medium">基准</th>
                        <th className="px-3 py-2.5 text-right font-medium">净节省</th>
                        <th className="px-3 py-2.5 text-right font-medium">导出</th>
                        <th className="px-4 py-2.5 text-right font-medium">质量</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.productions.map((row) => (
                        <tr key={row.id} className="border-b border-line/40 last:border-0 hover:bg-ink-3/50">
                          <td className="px-4 py-2.5 font-mono text-[11px] text-fog">{formatDate(row.firstExportAt)}</td>
                          <td className="max-w-[260px] truncate px-3 py-2.5 text-mist" title={row.projectName}>
                            {row.projectName}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-fog">{formatOutput(row.outputSeconds)}</td>
                          <td className="px-3 py-2.5 text-right font-mono text-mist">{Math.round(row.actualMinutes)} 分</td>
                          <td className="px-3 py-2.5 text-right font-mono text-fog">{Math.round(row.baselineMinutes)} 分</td>
                          <td className={`px-3 py-2.5 text-right font-mono ${row.savedMinutes >= 0 ? "text-moss" : "text-danger"}`}>
                            {row.savedMinutes >= 0 ? "+" : ""}
                            {Math.round(row.savedMinutes)} 分
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-fog">{row.exportCount}×</td>
                          <td className="px-4 py-2.5 text-right">
                            <QualityBadge quality={row.quality} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <details className="mt-6 rounded-xl border border-line bg-ink-2 px-4 py-3 text-xs text-fog">
              <summary className="cursor-pointer text-[13px] font-medium text-mist">统计口径与默认参数</summary>
              <div className="mt-3 space-y-2 leading-relaxed">
                <p>
                  手工基准 B = 固定开销 + 图片数 × 单图 + 视频片段 × 单段 + 字幕条数 × 单条 + 输出分钟 × 每分钟 + 导出开销。默认：
                  固定 {data.params.fixedMin} 分钟，单图 {data.params.perPhotoMin} 分钟，单段 {data.params.perVideoClipMin} 分钟，单字幕{" "}
                  {data.params.perSubtitleCueMin} 分钟，每分钟成片 {data.params.perOutputMin} 分钟，导出 {data.params.exportOverheadMin} 分钟。
                </p>
                <p>实际工时 A =（有效编辑毫秒 + 导出等待毫秒）÷ 60000；有效编辑要求页面前台且有操作，连续 2 分钟无操作自动暂停。</p>
                <p>净节省 S = B − A，可以为负；负值会显示为超支，不会被截断。编辑不足 1 分钟的记录标为「数据不足」，不计入头条。</p>
                <p>统计用于评估工具收益，不建议直接作为个人绩效考核依据。</p>
              </div>
            </details>
          </>
        ) : null}
      </main>
    </div>
  );
}

function MiniStat({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="rounded-lg border border-line/70 bg-ink-1/60 px-3 py-2">
      <div className="text-[10px] tracking-[0.08em] text-fog uppercase">{label}</div>
      <div className="mt-1 font-mono text-[15px] font-semibold text-paper">
        {value}
        {unit ? <span className="ml-1 text-[10px] font-normal text-fog">{unit}</span> : null}
      </div>
    </div>
  );
}

function MetricCard({
  icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint: string;
  tone: "moss" | "amber" | "safelight" | "danger" | "fog";
}) {
  const color =
    tone === "moss" ? "text-moss" : tone === "amber" ? "text-amber" : tone === "safelight" ? "text-safelight" : tone === "danger" ? "text-danger" : "text-mist";
  return (
    <div className="rounded-xl border border-line bg-ink-2 px-4 py-3.5">
      <div className="flex items-center gap-2 text-[11px] text-fog">
        <span className={color}>{icon}</span>
        {label}
      </div>
      <div className={`mt-2 font-mono text-[22px] font-semibold tracking-tight ${color}`}>{value}</div>
      <div className="mt-1 text-[10px] text-fog">{hint}</div>
    </div>
  );
}

function QualityBadge({ quality }: { quality: "ok" | "insufficient" | "excluded" }) {
  const style =
    quality === "ok"
      ? "border-moss/40 text-moss"
      : quality === "insufficient"
        ? "border-amber/40 text-amber"
        : "border-line text-fog";
  return <span className={`inline-flex rounded-full border px-2 py-px text-[10px] ${style}`}>{qualityLabel(quality)}</span>;
}