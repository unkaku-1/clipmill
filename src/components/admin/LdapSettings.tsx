import { useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, FlaskConical, RefreshCw, Save, ShieldAlert, XCircle } from "lucide-react";
import type { AppSettings, LdapSettings, LdapTestResult } from "@/shared/api";
import { api, errorMessage } from "@/lib/api";
import { Button, TextInput, Toggle } from "@/components/ui/controls";
import { toast } from "@/components/ui/feedback";
import { AdminError, AdminLoading, AdminPanel } from "@/components/admin/shared";

type Form = Omit<LdapSettings, "hasBindPassword">;

const EMPTY: Form = {
  enabled: false,
  url: "",
  bindDn: "",
  baseDn: "",
  userFilter: "(|(sAMAccountName={username})(mail={username}))",
  displayNameAttr: "displayName",
  departmentAttr: "department",
  emailAttr: "mail",
  titleAttr: "title",
  tlsRejectUnauthorized: false,
  adminGroup: "",
};

export function LdapSettingsPanel() {
  const [form, setForm] = useState<Form>(EMPTY);
  const [hasPassword, setHasPassword] = useState(false);
  const [bindPassword, setBindPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LdapTestResult | null>(null);
  const [testUsername, setTestUsername] = useState("");
  const [testPassword, setTestPassword] = useState("");

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const settings = await api<AppSettings>("/api/admin/settings");
      const { hasBindPassword, ...ldap } = settings.ldap;
      setForm(ldap);
      setHasPassword(hasBindPassword);
      setBindPassword("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const update = <K extends keyof Form>(key: K, value: Form[K]) => setForm((current) => ({ ...current, [key]: value }));

  const save = async (): Promise<boolean> => {
    setSaving(true);
    setError(null);
    try {
      const settings = await api<AppSettings>("/api/admin/settings", {
        method: "PUT",
        body: { ldap: { ...form, bindPassword: bindPassword || undefined } },
      });
      const { hasBindPassword, ...ldap } = settings.ldap;
      setForm(ldap);
      setHasPassword(hasBindPassword);
      setBindPassword("");
      toast("LDAP 设置已保存", "success");
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const testConnection = async () => {
    if (!(await save())) return;
    setTesting(true);
    setResult(null);
    try {
      setResult(await api<LdapTestResult>("/api/admin/ldap/test", { method: "POST", body: { mode: "connection" } }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setTesting(false);
    }
  };

  const testLogin = async () => {
    if (!(await save())) return;
    if (!testUsername.trim() || !testPassword) {
      toast("请输入测试用户名和密码", "error");
      return;
    }
    setTesting(true);
    setResult(null);
    try {
      setResult(
        await api<LdapTestResult>("/api/admin/ldap/test", {
          method: "POST",
          body: { mode: "login", username: testUsername.trim(), password: testPassword },
        }),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setTesting(false);
      setTestPassword("");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${form.enabled ? "border-moss/40 text-moss" : "border-line text-fog"}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${form.enabled ? "bg-moss" : "bg-fog"}`} />
          {form.enabled ? "LDAP 已启用" : "LDAP 未启用"}
        </div>
        <div className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => void load()}>
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> 重新读取
        </Button>
        <Button size="sm" variant="outline" disabled={testing || saving} onClick={() => void testConnection()}>
          <FlaskConical size={13} /> 保存并测试连接
        </Button>
        <Button size="sm" variant="primary" disabled={saving} onClick={() => void save()}>
          <Save size={13} /> {saving ? "保存中…" : "保存"}
        </Button>
      </div>

      {error && <AdminError message={error} onRetry={() => void load()} />}
      {loading ? (
        <AdminLoading />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
          <AdminPanel title="LDAP / Active Directory" description="保存坏配置不会影响本地管理员登录；建议先测试再启用。">
            <div className="space-y-3 p-4">
              <div className="rounded-lg border border-line bg-ink-1/60 px-3 py-2.5">
                <Toggle checked={form.enabled} onChange={(value) => update("enabled", value)} label="启用 LDAP 登录（本地管理员始终可用）" />
              </div>
              <Field label="服务器地址" hint="例如 ldaps://ad.example.local:636；内网自签证书通常需要关闭下方校验">
                <TextInput value={form.url} onChange={(value) => update("url", value)} placeholder="ldaps://ad.example.local:636" />
              </Field>
              <Field label="Bind DN（服务账号）">
                <TextInput value={form.bindDn} onChange={(value) => update("bindDn", value)} placeholder="CN=svc-clipmill,OU=Service Accounts,DC=example,DC=local" />
              </Field>
              <Field label="Bind 密码" hint={hasPassword ? "已保存密码；留空则不修改" : "首次配置必须填写；加密后保存，不会回显"}>
                <input
                  type="password"
                  value={bindPassword}
                  onChange={(event) => setBindPassword(event.target.value)}
                  placeholder={hasPassword ? "已保存（留空保持不变）" : "服务账号密码"}
                  className="h-7 w-full rounded-md border border-line bg-ink-1 px-2 text-[13px] text-paper outline-none focus:border-safelight/70"
                />
              </Field>
              <Field label="Base DN">
                <TextInput value={form.baseDn} onChange={(value) => update("baseDn", value)} placeholder="OU=Users,DC=example,DC=local" />
              </Field>
              <Field label="用户过滤器" hint="必须包含 {username}；支持 sAMAccountName / mail 等属性">
                <TextInput value={form.userFilter} onChange={(value) => update("userFilter", value)} placeholder="(|(sAMAccountName={username})(mail={username}))" />
              </Field>
              <div className="rounded-lg border border-line bg-ink-1/60 px-3 py-2.5">
                <Toggle
                  checked={!form.tlsRejectUnauthorized}
                  onChange={(value) => update("tlsRejectUnauthorized", !value)}
                  label="跳过 TLS 证书校验（仅内网自签证书时打开）"
                />
              </div>

              <details className="rounded-lg border border-line bg-ink-1/50 px-3 py-2.5">
                <summary className="cursor-pointer text-xs font-medium text-mist">属性映射与管理员组（高级）</summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Field label="显示名属性">
                    <TextInput value={form.displayNameAttr} onChange={(value) => update("displayNameAttr", value)} />
                  </Field>
                  <Field label="部门属性">
                    <TextInput value={form.departmentAttr} onChange={(value) => update("departmentAttr", value)} />
                  </Field>
                  <Field label="邮箱属性">
                    <TextInput value={form.emailAttr} onChange={(value) => update("emailAttr", value)} />
                  </Field>
                  <Field label="职位属性">
                    <TextInput value={form.titleAttr} onChange={(value) => update("titleAttr", value)} />
                  </Field>
                </div>
                <div className="mt-3">
                  <Field label="管理员组（可选）" hint="命中 memberOf 的用户首次登录自动成为管理员；之后以用户管理页为准">
                    <TextInput value={form.adminGroup} onChange={(value) => update("adminGroup", value)} placeholder="CN=ClipMill-Admins,OU=Groups,DC=example,DC=local" />
                  </Field>
                </div>
              </details>
            </div>
          </AdminPanel>

          <div className="space-y-4">
            <AdminPanel title="测试登录" description="使用保存后的配置完整走一遍：服务账号 bind → 搜索 → 用户 bind">
              <div className="space-y-3 p-4">
                <Field label="测试用户名">
                  <TextInput value={testUsername} onChange={setTestUsername} placeholder="域账号，例如 zhangsan" />
                </Field>
                <Field label="测试密码" hint="只用于本次测试，不保存">
                  <input
                    type="password"
                    value={testPassword}
                    onChange={(event) => setTestPassword(event.target.value)}
                    className="h-7 w-full rounded-md border border-line bg-ink-1 px-2 text-[13px] text-paper outline-none focus:border-safelight/70"
                  />
                </Field>
                <Button variant="primary" className="w-full" disabled={testing || saving} onClick={() => void testLogin()}>
                  <FlaskConical size={14} /> {testing ? "测试中…" : "保存并测试登录"}
                </Button>
              </div>
            </AdminPanel>

            {result && (
              <AdminPanel title="测试结果" description={result.ok ? "全部通过" : "有步骤失败，请按提示修正"}>
                <div className="space-y-2 p-4">
                  {result.stages.map((stage, index) => (
                    <div key={`${stage.stage}-${index}`} className="flex items-start gap-2 text-xs">
                      {stage.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-moss" /> : <XCircle size={14} className="mt-0.5 shrink-0 text-danger" />}
                      <div className="min-w-0">
                        <div className={stage.ok ? "text-mist" : "text-[#ff9b9f]"}>{stage.message}</div>
                        {stage.detail && <div className="mt-0.5 break-all font-mono text-[10px] text-fog">{stage.detail}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </AdminPanel>
            )}

            <AdminPanel title="安全提示">
              <div className="flex items-start gap-2 p-4 text-[11px] leading-relaxed text-fog">
                <ShieldAlert size={15} className="mt-0.5 shrink-0 text-amber" />
                <div>
                  <p>Bind 密码加密存储，接口只返回「是否已保存」，不会回显。</p>
                  <p className="mt-1.5">本地管理员账号始终可以登录；即使 LDAP 配置错误，也能进后台修正。</p>
                  <p className="mt-1.5">启用 LDAP 后，普通用户首次登录会自动建号；权限默认普通用户，管理员可在「用户与权限」提升。</p>
                </div>
              </div>
            </AdminPanel>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-fog">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[10px] leading-relaxed text-fog/80">{hint}</span>}
    </label>
  );
}