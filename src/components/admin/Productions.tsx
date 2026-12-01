import { useEffect, useMemo, useState } from "react";
import { Download, Pencil, RefreshCw } from "lucide-react";
import type { ProductionListResult, ProductionRow } from "@/shared/api";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, formatMinutes, formatOutput, formatPercent } from "@/lib/formatStats";
import { rangeForPreset, RANGE_OPTIONS, type RangePreset } from "@/lib/dateRanges";
import { Button, NumberInput, Segmented, TextInput } from "@/components/ui/controls";
import { Modal, toast } from "@/components/ui/feedback";
import { AdminEmpty, AdminError, AdminLoading, AdminPanel, QualityPill } from "@/components/admin/shared";

const PAGE_SIZE = 40;

export function Productions() {
  const [preset, setPreset] = useState<RangePreset>("half");
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ProductionListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ProductionRow | null>(null);
  const [estimate, setEstimate] = useState(60);
  const [busy, setBusy] = useState(false);
  const range = useMemo(() => rangeForPreset(preset), [preset]);

  const params = useMemo(() => {
    const search = new URLSearchParams({
      from: String(range.from),
      to: String(range.to),
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    if (appliedQuery.trim()) search.set("q", appliedQuery.trim());
    return search;
  }, [range.from, range.to, page, appliedQuery]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api<ProductionListResult>(`/api/admin/productions?${params}`));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const patch = async (row: ProductionRow, body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await api(`/api/admin/productions/${row.id}`, { method: "PATCH", body });
      await load();
      toast("已更新", "success");
      return true;
    } catch (e) {
      toast(errorMessage(e), "error");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveEstimate = async () => {
    if (!editing) return;
    const ok = await patch(editing, { manualEstimateMinutes: estimate });
    if (ok) setEditing(null);
  };

  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const csvHref = `/api/admin/productions.csv?from=${range.from}&to=${range.to}${appliedQuery.trim() ? `&q=${encodeURIComponent(appliedQuery.trim())}` : ""}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={preset} onChange={(value) => { setPreset(value); setPage(1); }} options={RANGE_OPTIONS} />
        <div className="w-56">
          <TextInput
            value={query}
            onChange={setQuery}
            onCommit={() => {
              setAppliedQuery(query);
              setPage(1);
            }}
            placeholder="搜索工程名 / 用户名"
          />
        </div>
        <Button size="sm" variant="outline" onClick={() => { setAppliedQuery(query); setPage(1); }}>
          搜索
        </Button>
        <div className="flex-1" />
        <a href={csvHref} className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line px-2.5 text-xs text-mist hover:border-fog hover:text-paper">
          <Download size={13} /> 导出 CSV
        </a>
        <Button size="sm" variant="ghost" onClick={() => void load()}>
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> 刷新
        </Button>
      </div>

      {error && <AdminError message={error} onRetry={() => void load()} />}

      <AdminPanel
        title="成片明细"
        description="每条工程第一次导出算一条；重复导出合并并累计导出次数。"
        right={<span className="font-mono text-[11px] text-fog">{data ? `${data.total} 条` : "—"}</span>}
      >
        {!data && loading ? (
          <div className="p-4">
            <AdminLoading rows={3} />
          </div>
        ) : data && data.rows.length === 0 ? (
          <AdminEmpty>没有符合条件的记录。换个时间范围或清空搜索试试。</AdminEmpty>
        ) : data ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1040px] text-left text-xs">
                <thead className="border-b border-line/70 bg-ink-1/60 text-[10px] tracking-[0.08em] text-fog uppercase">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">成片日期</th>
                    <th className="px-3 py-2.5 font-medium">用户</th>
                    <th className="px-3 py-2.5 font-medium">工程</th>
                    <th className="px-3 py-2.5 text-right font-medium">输出</th>
                    <th className="px-3 py-2.5 text-right font-medium">实际</th>
                    <th className="px-3 py-2.5 text-right font-medium">基准</th>
                    <th className="px-3 py-2.5 text-right font-medium">净节省</th>
                    <th className="px-3 py-2.5 text-right font-medium">自评</th>
                    <th className="px-3 py-2.5 text-center font-medium">质量</th>
                    <th className="px-4 py-2.5 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row) => (
                    <tr key={row.id} className={`border-b border-line/40 last:border-0 hover:bg-ink-3/50 ${row.excluded ? "opacity-55" : ""}`}>
                      <td className="px-4 py-2.5 font-mono text-[10px] text-fog">{formatDateTime(row.firstExportAt)}</td>
                      <td className="px-3 py-2.5">
                        <div className="text-mist">{row.displayName || row.username}</div>
                        <div className="text-[10px] text-fog">{row.department || "未设置"}</div>
                      </td>
                      <td className="max-w-[220px] truncate px-3 py-2.5 text-mist" title={row.projectName}>
                        {row.projectName}
                        <span className="ml-1.5 font-mono text-[10px] text-fog">{row.exportCount}×</span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-fog">{formatOutput(row.outputSeconds)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-mist">{formatMinutes(row.actualMinutes)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-fog">{formatMinutes(row.baselineMinutes)}</td>
                      <td className={`px-3 py-2.5 text-right font-mono ${row.savedMinutes >= 0 ? "text-moss" : "text-danger"}`}>
                        {formatMinutes(row.savedMinutes)}
                        {row.savingRate !== null && <div className="text-[9px] text-fog">{formatPercent(row.savingRate)}</div>}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-fog">
                        {row.manualEstimateMinutes === null ? "—" : `${Math.round(row.manualEstimateMinutes)} 分`}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <QualityPill quality={row.quality} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setEditing(row); setEstimate(Math.max(1, Math.round(row.manualEstimateMinutes ?? row.baselineMinutes))); }}>
                            <Pencil size={12} /> 自评
                          </Button>
                          <Button size="sm" variant={row.excluded ? "outline" : "ghost"} disabled={busy} onClick={() => void patch(row, { excluded: !row.excluded })}>
                            {row.excluded ? "恢复" : "排除"}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-[11px] text-fog">
              <span>
                第 {data.page} / {totalPages} 页
              </span>
              <div className="flex gap-1.5">
                <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>
                  上一页
                </Button>
                <Button size="sm" variant="ghost" disabled={page >= totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))}>
                  下一页
                </Button>
              </div>
            </div>
          </>
        ) : null}
      </AdminPanel>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title="补录手工耗时"
        width={420}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              取消
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void saveEstimate()}>
              保存
            </Button>
          </>
        }
      >
        <div className="space-y-3 p-4 text-xs text-fog">
          <div>
            工程：<span className="text-mist">{editing?.projectName}</span>
          </div>
          <div>如果这条视频完全手工剪，实际需要多少分钟？用于校准公式基准，不直接替代实际工时。</div>
          <NumberInput value={estimate} min={1} max={10_000} step={5} unit="分" onChange={setEstimate} />
        </div>
      </Modal>
    </div>
  );
}