import { useEffect, useMemo, useState } from "react";
import { Calculator, RefreshCw, Save, Sparkles } from "lucide-react";
import type { AppSettings, ProductionListResult } from "@/shared/api";
import type { BaselineParams, CalibrationSample } from "@/shared/stats";
import { DEFAULT_BASELINE, baselineMinutes, calibrateBaseline } from "@/shared/stats";
import { api, errorMessage } from "@/lib/api";
import { Button, NumberInput } from "@/components/ui/controls";
import { toast } from "@/components/ui/feedback";
import { AdminError, AdminLoading, AdminPanel } from "@/components/admin/shared";

const FIELD_LABELS: { key: keyof BaselineParams; label: string; unit: string; max: number; hint: string }[] = [
  { key: "fixedMin", label: "固定开销", unit: "分", max: 600, hint: "片头片尾、Logo、模板、软件准备" },
  { key: "perPhotoMin", label: "每张照片", unit: "分", max: 60, hint: "挑图、裁切、排序、调色、加小标题" },
  { key: "perVideoClipMin", label: "每段视频", unit: "分", max: 120, hint: "粗剪、对齐、原声处理" },
  { key: "perSubtitleCueMin", label: "每条字幕", unit: "分", max: 10, hint: "打轴、排版、双语对齐（不含翻译）" },
  { key: "perOutputMin", label: "每分钟成片", unit: "分", max: 300, hint: "转场、标题、配乐、预览与返工" },
  { key: "exportOverheadMin", label: "导出开销", unit: "分", max: 300, hint: "手工导出、检查、重导" },
];

export function Baseline() {
  const [params, setParams] = useState<BaselineParams>(DEFAULT_BASELINE);
  const [samples, setSamples] = useState<CalibrationSample[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [example, setExample] = useState({ photos: 30, videos: 0, cues: 30, minutes: 3 });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const to = Date.now();
      const from = to - 365 * 24 * 60 * 60 * 1000;
      const [settings, productions] = await Promise.all([
        api<AppSettings>("/api/admin/settings"),
        api<ProductionListResult>(`/api/admin/productions?from=${from}&to=${to}&pageSize=200`),
      ]);
      setParams(settings.baseline);
      setSamples(
        productions.rows
          .filter((row) => row.manualEstimateMinutes !== null && row.manualEstimateMinutes > 0)
          .map((row) => ({ baselineMinutes: row.baselineMinutes, manualMinutes: row.manualEstimateMinutes! })),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const calibration = useMemo(() => calibrateBaseline(params, samples), [params, samples]);
  const exampleMinutes = useMemo(
    () =>
      baselineMinutes(
        {
          outputSeconds: example.minutes * 60,
          imageCount: example.photos,
          videoClipCount: example.videos,
          subtitleCueCount: example.cues,
          totalExportMs: 0,
        },
        params,
      ),
    [example, params],
  );

  const save = async (recalc = false) => {
    setSaving(true);
    try {
      const saved = await api<AppSettings>("/api/admin/settings", { method: "PUT", body: { baseline: params } });
      setParams(saved.baseline);
      toast("基准参数已保存", "success");
      if (recalc) {
        if (!confirm("将用当前参数重算全部历史成片的基准分钟数。已有记录的实际工时不变，确定继续？")) return;
        const result = await api<{ changed: number }>("/api/admin/recalc", { method: "POST" });
        toast(`已重算 ${result.changed} 条历史记录`, "success");
      }
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-[11px] text-fog">参数只影响之后的新成片；如需修正历史，请使用「保存并重算历史」。</div>
        <div className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => void load()}>
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> 刷新
        </Button>
        <Button size="sm" variant="outline" disabled={saving} onClick={() => void save(false)}>
          <Save size={13} /> 保存参数
        </Button>
        <Button size="sm" variant="primary" disabled={saving} onClick={() => void save(true)}>
          保存并重算历史
        </Button>
      </div>

      {error && <AdminError message={error} onRetry={() => void load()} />}
      {loading ? (
        <AdminLoading />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
          <AdminPanel title="手工基准参数" description="单位：分钟。默认值只是起点，请用一次真实手工计时校准。">
            <div className="grid gap-3 p-4 sm:grid-cols-2">
              {FIELD_LABELS.map((field) => (
                <label key={field.key} className="rounded-lg border border-line/70 bg-ink-1/60 px-3 py-2.5">
                  <span className="flex items-center justify-between gap-2 text-xs text-mist">
                    {field.label}
                    <span className="font-mono text-[10px] text-fog">{field.unit}</span>
                  </span>
                  <div className="mt-1.5">
                    <NumberInput
                      value={params[field.key]}
                      min={0}
                      max={field.max}
                      step={0.1}
                      onChange={(value) => setParams((current) => ({ ...current, [field.key]: value }))}
                    />
                  </div>
                  <span className="mt-1 block text-[10px] leading-relaxed text-fog">{field.hint}</span>
                </label>
              ))}
            </div>
            <div className="border-t border-line px-4 py-3 text-[11px] leading-relaxed text-fog">
              B = 固定开销 + 图片数 × 单图 + 视频片段 × 单段 + 字幕条数 × 单条 + 输出分钟 × 每分钟 + 导出开销。
            </div>
          </AdminPanel>

          <div className="space-y-4">
            <AdminPanel title="实时算例" description="改参数时立刻看到基准变化">
              <div className="space-y-3 p-4">
                <div className="grid grid-cols-2 gap-2">
                  <ExampleField label="照片" value={example.photos} onChange={(value) => setExample((current) => ({ ...current, photos: value }))} />
                  <ExampleField label="视频片段" value={example.videos} onChange={(value) => setExample((current) => ({ ...current, videos: value }))} />
                  <ExampleField label="字幕条数" value={example.cues} onChange={(value) => setExample((current) => ({ ...current, cues: value }))} />
                  <ExampleField label="成片分钟" value={example.minutes} onChange={(value) => setExample((current) => ({ ...current, minutes: value }))} />
                </div>
                <div className="flex items-center justify-between rounded-lg border border-safelight/30 bg-safelight/[0.06] px-3 py-2.5">
                  <span className="flex items-center gap-2 text-xs text-mist">
                    <Calculator size={14} className="text-safelight" /> 手工基准
                  </span>
                  <span className="font-mono text-lg font-semibold text-safelight">{Math.round(exampleMinutes)} 分钟</span>
                </div>
              </div>
            </AdminPanel>

            <AdminPanel
              title="按自评校准"
              description={`最近一年有 ${samples.length} 条成片带手工自评；至少 3 条才能校准。`}
            >
              <div className="space-y-3 p-4 text-xs text-fog">
                {calibration.factor === null ? (
                  <div className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-[11px] text-fog">
                    样本不足。让用户在导出后填一次「手工大约要多久」，或在成片明细里补录。
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between">
                      <span>实测 / 公式中位数</span>
                      <span className="font-mono text-base font-semibold text-paper">{calibration.factor.toFixed(2)}×</span>
                    </div>
                    <div className="rounded-lg border border-line bg-ink-1/60 px-3 py-2 text-[11px] leading-relaxed">
                      应用后会把单图、单段、单字幕、每分钟四个变量系数按 {calibration.factor.toFixed(2)} 缩放，固定开销和导出开销保持不变。保存前可以先看实时算例。
                    </div>
                    <Button
                      variant="primary"
                      className="w-full"
                      onClick={() => {
                        setParams(calibration.next);
                        toast("已把建议值填入表单，请确认后保存", "info");
                      }}
                    >
                      <Sparkles size={14} /> 应用建议参数
                    </Button>
                  </>
                )}
              </div>
            </AdminPanel>
          </div>
        </div>
      )}

      <AdminPanel title="口径提醒" description="这部分会原样出现在统计页的说明里">
        <div className="space-y-2 p-4 text-[11px] leading-relaxed text-fog">
          <p>实际工时 = 编辑器前台有效操作 + 成功导出的等待时间；不含发布、审核、上传。连续 2 分钟无操作自动暂停。</p>
          <p>手工基准是估算值，不是逐条实测；建议上线前选 2–3 条同类视频做一次手工计时，再用自评校准。</p>
          <p>统计用于评估工具收益，不建议直接作为个人绩效考核依据。</p>
        </div>
      </AdminPanel>
    </div>
  );
}

function ExampleField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] text-fog">{label}</span>
      <NumberInput value={value} min={0} max={10_000} step={1} onChange={onChange} />
    </label>
  );
}