import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, LoaderCircle, ShieldCheck, UserRound } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { Button } from "@/components/ui/controls";
import { LogoMark, Pill, Wordmark } from "@/components/ui/feedback";
import type { AuthConfig } from "@/shared/api";

export function Login() {
  const login = useAuth((s) => s.login);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<AuthConfig | null>(null);

  useEffect(() => {
    let alive = true;
    void api<AuthConfig>("/api/auth/config", { skipUnauthorized: true })
      .then((value) => {
        if (alive) setConfig(value);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await login(username, password);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <div className="noise grid h-full grid-cols-1 overflow-y-auto bg-ink-1 lg:grid-cols-[1.15fr_0.85fr]">
      <section className="relative hidden min-h-full flex-col justify-between overflow-hidden border-r border-line px-12 py-10 lg:flex">
        <div className="film-edge absolute inset-x-0 top-0" />
        <div className="pointer-events-none absolute -top-40 -left-32 h-[420px] w-[420px] rounded-full bg-safelight/10 blur-[120px]" />
        <div className="relative">
          <Wordmark size="lg" />
          <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-safelight/40 bg-safelight/10 px-3 py-1 text-[11px] font-medium text-safelight">
            <ShieldCheck size={13} /> 企业数据统计版
          </div>
          <h1 className="mt-5 max-w-[520px] text-[38px] leading-[1.15] font-bold tracking-tight text-paper">
            设置一次，
            <br />
            每期准时出片。
          </h1>
          <p className="mt-4 max-w-[480px] text-[13.5px] leading-relaxed text-mist">
            片头片尾、Logo、主题大标题、分组小标题、双语字幕都已就位。素材留在本机，成片数量与编辑工时汇入团队看板。
          </p>
          <ul className="mt-8 space-y-3 text-[13px] text-mist">
            {[
              ["LDAP 登录", "使用公司域账号，离职停用即失效"],
              ["削减工时", "手工基准与真实编辑时长对比，按月看效果"],
              ["素材不出门", "照片和视频仍只保存在这台电脑的浏览器里"],
            ].map(([title, detail], index) => (
              <li key={title} className="flex gap-3 rounded-lg border border-line/70 bg-ink-2/70 px-4 py-3">
                <span className="font-mono text-xs text-safelight">0{index + 1}</span>
                <span>
                  <span className="font-medium text-paper">{title}</span>
                  <span className="ml-2 text-fog">{detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="relative flex items-center gap-3 text-[11px] text-fog">
          <LogoMark size={22} />
          <span>ClipMill Enterprise · 内部部署</span>
        </div>
        <div className="film-edge absolute inset-x-0 bottom-0" />
      </section>

      <section className="flex min-h-full items-center justify-center px-6 py-12">
        <div className="w-full max-w-[360px]">
          <div className="mb-8 lg:hidden">
            <Wordmark size="lg" />
          </div>
          <div className="mb-2 text-[11px] font-semibold tracking-[0.16em] text-fog uppercase">Sign in</div>
          <h2 className="text-[22px] font-semibold tracking-tight text-paper">登录 ClipMill</h2>
          <div className="mt-3 mb-6 flex items-center gap-2">
            {config ? (
              <Pill className={config.ldapEnabled ? "border-moss/50 text-moss" : "border-amber/50 text-amber"}>
                {config.ldapEnabled ? "LDAP 已启用" : "LDAP 未启用 · 使用本地账号"}
              </Pill>
            ) : (
              <Pill>正在检查登录方式…</Pill>
            )}
          </div>

          <form onSubmit={submit} className="space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-xs text-fog">用户名 / 域账号</span>
              <span className="relative block">
                <UserRound size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fog" />
                <input
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  autoFocus
                  placeholder="例如 FMM00299"
                  className="h-10 w-full rounded-lg border border-line bg-ink-2 pr-3 pl-9 text-[13px] text-paper outline-none transition-colors placeholder:text-fog/50 hover:border-ink-5 focus:border-safelight/70"
                />
              </span>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs text-fog">密码</span>
              <span className="relative block">
                <KeyRound size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fog" />
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  placeholder="输入域账号密码"
                  className="h-10 w-full rounded-lg border border-line bg-ink-2 pr-10 pl-9 text-[13px] text-paper outline-none transition-colors placeholder:text-fog/50 hover:border-ink-5 focus:border-safelight/70"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-fog hover:bg-ink-4 hover:text-paper"
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </span>
            </label>

            {error && (
              <div className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs leading-relaxed text-[#ff9b9f]">
                {error}
              </div>
            )}

            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy || !username.trim() || !password}>
              {busy ? <LoaderCircle size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
              {busy ? "正在登录…" : "登录"}
            </Button>
          </form>

          <p className="mt-6 text-[11px] leading-relaxed text-fog">
            登录即表示同意公司记录成片数量、工程名称与编辑时长，用于工具收益统计；照片、视频和音乐不会上传。LDAP 账号的密码由域控管理，忘记密码请联系 IT。
          </p>
          <div className="mt-6 border-t border-line/70 pt-4 text-[11px] text-fog/80">
            <div>管理员初始账号 admin，请首次登录后立即修改密码。</div>
            <div className="mt-1">ClipMill Enterprise v1.1 · 素材不上传，工时元数据上报</div>
          </div>
        </div>
      </section>
    </div>
  );
}