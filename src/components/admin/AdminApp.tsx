import { useState, type ReactNode } from "react";
import clsx from "clsx";
import { ArrowLeft, BarChart3, Film, Network, ShieldAlert, SlidersHorizontal, Users as UsersIcon } from "lucide-react";
import { useAuth } from "@/store/auth";
import { navigate } from "@/lib/router";
import { IconButton } from "@/components/ui/controls";
import { Wordmark } from "@/components/ui/feedback";
import { AuthMenu } from "@/components/auth/AuthMenu";
import { PasswordDialog } from "@/components/auth/PasswordDialog";
import { Overview } from "@/components/admin/Overview";
import { Productions } from "@/components/admin/Productions";
import { Users } from "@/components/admin/Users";
import { Baseline } from "@/components/admin/Baseline";
import { LdapSettingsPanel } from "@/components/admin/LdapSettings";

type Tab = "overview" | "productions" | "users" | "baseline" | "ldap";

const TABS: { id: Tab; label: string; icon: ReactNode; hint: string }[] = [
  { id: "overview", label: "概览", icon: <BarChart3 size={15} />, hint: "KPI、月度趋势、部门与用户排行" },
  { id: "productions", label: "成片明细", icon: <Film size={15} />, hint: "逐条查看、排除、补录手工自评、导出 CSV" },
  { id: "users", label: "用户与权限", icon: <UsersIcon size={15} />, hint: "角色、停用、本地账号与密码" },
  { id: "baseline", label: "基准与校准", icon: <SlidersHorizontal size={15} />, hint: "工时公式参数与自评校准" },
  { id: "ldap", label: "LDAP 设置", icon: <Network size={15} />, hint: "域账号登录配置与测试" },
];

export function AdminApp() {
  const user = useAuth((s) => s.user);
  const [tab, setTab] = useState<Tab>("overview");
  const [passwordOpen, setPasswordOpen] = useState(false);
  const active = TABS.find((item) => item.id === tab) ?? TABS[0];

  return (
    <div className="flex h-full min-h-0 flex-col bg-ink-1">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line/70 bg-ink-1 px-5">
        <IconButton label="返回工程列表" onClick={() => navigate("#/")}>
          <ArrowLeft size={17} />
        </IconButton>
        <Wordmark />
        <div className="ml-2 flex items-center gap-2">
          <span className="text-[13px] font-medium text-mist">管理后台</span>
          <span className="rounded border border-safelight/40 px-1.5 py-px text-[10px] text-safelight">企业版</span>
        </div>
        <div className="flex-1" />
        {user?.usingDefaultPassword && (
          <button
            onClick={() => setPasswordOpen(true)}
            className="hidden items-center gap-1.5 rounded-md border border-danger/40 bg-danger/10 px-2.5 py-1 text-[11px] text-[#ff9b9f] hover:bg-danger/15 md:flex"
          >
            <ShieldAlert size={12} /> 仍在使用初始密码，立即修改
          </button>
        )}
        <AuthMenu />
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-[190px] shrink-0 flex-col border-r border-line bg-ink-2 py-4">
          <div className="px-3 text-[10px] font-semibold tracking-[0.14em] text-fog uppercase">Enterprise</div>
          <nav className="mt-2 space-y-1 px-2">
            {TABS.map((item) => (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={clsx(
                  "flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[12px] transition-colors",
                  tab === item.id ? "bg-ink-4 text-paper shadow-[inset_2px_0_0_#FF5A36]" : "text-mist hover:bg-ink-3 hover:text-paper",
                )}
              >
                <span className={tab === item.id ? "text-safelight" : "text-fog"}>{item.icon}</span>
                {item.label}
              </button>
            ))}
          </nav>
          <div className="mt-auto px-3 text-[10px] leading-relaxed text-fog/70">
            统计数据来自各浏览器上报的元数据；素材仍留在用户本机。
          </div>
        </aside>

        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1320px] px-6 py-6 pb-14">
            <div className="mb-4">
              <h1 className="text-[19px] font-semibold tracking-tight text-paper">{active.label}</h1>
              <p className="mt-0.5 text-[11px] text-fog">{active.hint}</p>
            </div>
            {tab === "overview" && <Overview />}
            {tab === "productions" && <Productions />}
            {tab === "users" && <Users />}
            {tab === "baseline" && <Baseline />}
            {tab === "ldap" && <LdapSettingsPanel />}
          </div>
        </main>
      </div>

      <PasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </div>
  );
}