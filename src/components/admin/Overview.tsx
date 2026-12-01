import { useEffect, useMemo, useState } from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";
import type { AdminOverviewResult } from "@/shared/api";
import { api, errorMessage } from "@/lib/api";
import { formatHours, formatPercent, formatSpeedup } from "@/lib/formatStats";
import { rangeForPreset, RANGE_OPTIONS, type RangePreset } from "@/lib/dateRanges";
import { Button, IconButton, Segmented, Select } from "@/components/ui/controls";
import { MonthlySavingsChart } from "@/components/ui/charts";
import { AdminEmpty, AdminError, AdminKpi, AdminLoading, AdminPanel } from "@/components/admin/shared";

export function Overview() {
  const [preset, setPreset] = useState<RangePreset>("half");
  const [department, setDepartment] = useState("");
  const [data, setData] = useState<AdminOverviewResult | null>(null);
  const [departments, setDepartments] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const range = useMemo(() => rangeForPreset(preset), [preset]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ from: String(range.from), to: String(range.to) });
      if (department) params.set("department", department);
      const result = await api<AdminOverviewResult>(`/api/admin/overview?${params}`);
      setData(result);
      if (result.departments.length) {
        setDepartments((current) => (current.length ? current : result.departments.map((item) => item.department)));
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, department]);

  const summary = data?.summary;
  const saved = summary?.savedMinutes ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={preset} onChange={setPreset} options={RANGE_OPTIONS} />
        <div className="w-52">
          <Select
            value={department}
            onChange={setDepartment}
            options={[{ id: "", label: "全部部门" }, ...departments.map((item) => ({ id: item, label: item }))]}
          />
        </div>
        <IconButton label="刷新" onClick={() => void load()}>
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
        </IconButton>
        <div className="flex-1" />
        <div className="text-[11px] text-fog">手工基准为可配置估算值，请结合「基准与校准」使用</div>
      </div>

      {error && <AdminError message={error} onRetry={() => void load()} />}
      {!data && loading ? (
        <AdminLoading />
      ) : data && summary ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpi
              label="净节省工时"
              value={`${saved >= 0 ? "+" : ""}${formatHours(saved)}`}
              hint={`${summary.validCount} 条有效成片`}
              tone={saved >= 0 ? "moss" : "danger"}
            />
            <AdminKpi label="实际工时" value={formatHours(summary.actualMinutes)} hint="编辑 + 导出等待" tone="fog" />
            <AdminKpi label="手工基准" value={formatHours(summary.baselineMinutes)} hint="按当前参数估算" tone="amber" />
            <AdminKpi label="节省率" value={formatPercent(summary.savingRate)} hint={`效率提升 ${formatSpeedup(summary.speedup)}`} tone="safelight" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpi label="正向节省" value={formatHours(summary.positiveMinutes)} hint="只统计节省为正的成片" tone="moss" />
            <AdminKpi
              label="超支"
              value={summary.overrunMinutes < 0 ? formatHours(Math.abs(summary.overrunMinutes)) : "0.00 小时"}
              hint="实际超过手工基准的部分"
              tone={summary.overrunMinutes < 0 ? "danger" : "fog"}
            />
            <AdminKpi label="数据可信度" value={formatPercent(summary.credibility)} hint={`${summary.insufficientCount} 条数据不足 · ${summary.excludedCount} 条已排除`} tone="paper" />
            <AdminKpi label="人天换算" value={`${(summary.savedMinutes / 60 / 8).toFixed(1)} 人天`} hint="按 8 小时/人天" tone="fog" />
          </div>

          <MonthlySavingsChart data={data.monthly} height={200} />

          {summary.insufficientCount + summary.excludedCount > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-amber/35 bg-amber/[0.07] px-4 py-3 text-[12px] leading-relaxed text-amber">
              <TriangleAlert size={15} className="mt-0.5 shrink-0" />
              <div>
                {summary.insufficientCount > 0 && <span>{summary.insufficientCount} 条记录的有效编辑不足 1 分钟，未计入头条。</span>}
                {summary.excludedCount > 0 && <span className="ml-2">{summary.excludedCount} 条被管理员排除。</span>}
                <span className="ml-2 text-amber/80">可在「成片明细」查看原始记录并恢复。</span>
              </div>
            </div>
          )}

          <div className="grid gap-5 xl:grid-cols-2">
            <AdminPanel title="部门汇总" description="按用户当前 LDAP 部门归集">
              {data.departments.length === 0 ? (
                <AdminEmpty>这个时间段还没有成片</AdminEmpty>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[460px] text-left text-xs">
                    <thead className="border-b border-line/70 bg-ink-1/60 text-[10px] tracking-[0.08em] text-fog uppercase">
                      <tr>
                        <th className="px-4 py-2 font-medium">部门</th>
                        <th className="px-3 py-2 text-right font-medium">人数</th>
                        <th className="px-3 py-2 text-right font-medium">成片</th>
                        <th className="px-4 py-2 text-right font-medium">净节省</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.departments.map((item) => (
                        <tr key={item.department} className="border-b border-line/40 last:border-0">
                          <td className="px-4 py-2.5 text-mist">{item.department}</td>
                          <td className="px-3 py-2.5 text-right font-mono text-fog">{item.users}</td>
                          <td className="px-3 py-2.5 text-right font-mono text-fog">{item.productions}</td>
                          <td className={`px-4 py-2.5 text-right font-mono ${item.savedMinutes >= 0 ? "text-moss" : "text-danger"}`}>
                            {formatHours(item.savedMinutes)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </AdminPanel>

            <AdminPanel title="用户排行" description="按净节省排序，最多 10 人">
              {data.topUsers.length === 0 ? (
                <AdminEmpty>这个时间段还没有成片</AdminEmpty>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[460px] text-left text-xs">
                    <thead className="border-b border-line/70 bg-ink-1/60 text-[10px] tracking-[0.08em] text-fog uppercase">
                      <tr>
                        <th className="px-4 py-2 font-medium">用户</th>
                        <th className="px-3 py-2 font-medium">部门</th>
                        <th className="px-3 py-2 text-right font-medium">成片</th>
                        <th className="px-4 py-2 text-right font-medium">净节省</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.topUsers.map((user) => (
                        <tr key={user.id} className="border-b border-line/40 last:border-0">
                          <td className="px-4 py-2.5">
                            <div className="text-mist">{user.displayName || user.username}</div>
                            <div className="font-mono text-[10px] text-fog">@{user.username}</div>
                          </td>
                          <td className="px-3 py-2.5 text-fog">{user.department || "未设置"}</td>
                          <td className="px-3 py-2.5 text-right font-mono text-fog">{user.productions}</td>
                          <td className={`px-4 py-2.5 text-right font-mono ${user.savedMinutes >= 0 ? "text-moss" : "text-danger"}`}>
                            {formatHours(user.savedMinutes)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </AdminPanel>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-line bg-ink-2 px-4 py-3 text-[11px] text-fog">
            <span>
              统计区间：{new Date(range.from).toLocaleDateString("zh-CN")} – {new Date(range.to).toLocaleDateString("zh-CN")}，按时区 Asia/Shanghai 分月
            </span>
            <Button size="sm" variant="ghost" onClick={() => void load()}>
              <RefreshCw size={13} /> 刷新
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}