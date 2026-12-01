import type { ReactNode } from "react";
import clsx from "clsx";

export function AdminPanel({
  title,
  description,
  right,
  children,
  className,
}: {
  title?: ReactNode;
  description?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={clsx("overflow-hidden rounded-xl border border-line bg-ink-2", className)}>
      {(title || right) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            {title && <div className="text-[13px] font-semibold text-paper">{title}</div>}
            {description && <div className="mt-0.5 text-[11px] text-fog">{description}</div>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function AdminKpi({
  label,
  value,
  hint,
  tone = "paper",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "paper" | "moss" | "amber" | "safelight" | "danger" | "fog";
}) {
  const color =
    tone === "moss"
      ? "text-moss"
      : tone === "amber"
        ? "text-amber"
        : tone === "safelight"
          ? "text-safelight"
          : tone === "danger"
            ? "text-danger"
            : tone === "fog"
              ? "text-mist"
              : "text-paper";
  return (
    <div className="rounded-xl border border-line bg-ink-2 px-4 py-3.5">
      <div className="text-[10px] tracking-[0.1em] text-fog uppercase">{label}</div>
      <div className={clsx("mt-1.5 font-mono text-[24px] leading-none font-semibold tracking-tight", color)}>{value}</div>
      {hint && <div className="mt-1.5 text-[10px] text-fog">{hint}</div>}
    </div>
  );
}

export function AdminError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-[13px] text-[#ff9b9f]">
      {message}
      {onRetry && (
        <button className="ml-3 underline" onClick={onRetry}>
          重试
        </button>
      )}
    </div>
  );
}

export function AdminLoading({ rows = 4 }: { rows?: number }) {
  return (
    <div className="grid gap-3 md:grid-cols-4">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="h-24 animate-pulse rounded-xl border border-line bg-ink-2" />
      ))}
    </div>
  );
}

export function QualityPill({ quality }: { quality: "ok" | "insufficient" | "excluded" }) {
  return (
    <span
      className={clsx(
        "inline-flex rounded-full border px-2 py-px text-[10px]",
        quality === "ok" ? "border-moss/40 text-moss" : quality === "insufficient" ? "border-amber/40 text-amber" : "border-line text-fog",
      )}
    >
      {quality === "ok" ? "有效" : quality === "insufficient" ? "数据不足" : "已排除"}
    </span>
  );
}

export function AdminEmpty({ children }: { children: ReactNode }) {
  return <div className="px-4 py-12 text-center text-xs text-fog">{children}</div>;
}