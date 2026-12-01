import { useEffect, useMemo, useState, type ReactNode } from "react";
import { KeyRound, RefreshCw, UserPlus } from "lucide-react";
import type { AdminUserRow, AdminUsersResult, Role, UserStatsRow } from "@/shared/api";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, formatHours } from "@/lib/formatStats";
import { rangeForPreset, RANGE_OPTIONS, type RangePreset } from "@/lib/dateRanges";
import { useAuth } from "@/store/auth";
import { Button, Segmented, Select, TextInput } from "@/components/ui/controls";
import { Modal, toast } from "@/components/ui/feedback";
import { AdminError, AdminLoading, AdminPanel } from "@/components/admin/shared";

export function Users() {
  const me = useAuth((s) => s.user);
  const [preset, setPreset] = useState<RangePreset>("half");
  const [data, setData] = useState<AdminUsersResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [passwordFor, setPasswordFor] = useState<AdminUserRow | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState({ username: "", password: "", displayName: "", department: "", role: "user" as Role });
  const range = useMemo(() => rangeForPreset(preset), [preset]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api<AdminUsersResult>(`/api/admin/users?from=${range.from}&to=${range.to}`));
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

  const statsById = useMemo(() => {
    const map = new Map<number, UserStatsRow>();
    for (const row of data?.stats ?? []) map.set(row.id, row);
    return map;
  }, [data]);

  const patchUser = async (user: AdminUserRow, body: { role?: Role; isActive?: boolean }) => {
    setBusyId(user.id);
    try {
      await api(`/api/admin/users/${user.id}`, { method: "PATCH", body });
      await load();
      toast("已更新用户", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusyId(null);
    }
  };

  const resetPassword = async () => {
    if (!passwordFor) return;
    if (newPassword.length < 8) {
      toast("密码至少需要 8 位", "error");
      return;
    }
    try {
      await api(`/api/admin/users/${passwordFor.id}/password`, { method: "POST", body: { password: newPassword } });
      toast("密码已重置，该用户需要重新登录", "success");
      setPasswordFor(null);
      setNewPassword("");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  const addUser = async () => {
    try {
      await api("/api/admin/users", { method: "POST", body: addForm });
      toast("本地用户已创建", "success");
      setAddOpen(false);
      setAddForm({ username: "", password: "", displayName: "", department: "", role: "user" });
      await load();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={preset} onChange={setPreset} options={RANGE_OPTIONS} />
        <div className="flex-1" />
        <Button size="sm" variant="outline" onClick={() => setAddOpen(true)}>
          <UserPlus size={13} /> 新增本地用户
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void load()}>
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> 刷新
        </Button>
      </div>

      {error && <AdminError message={error} onRetry={() => void load()} />}
      {!data && loading ? (
        <AdminLoading />
      ) : data ? (
        <AdminPanel title="用户与权限" description={`${data.users.length} 个账号；LDAP 用户首次登录后自动出现在这里。`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-xs">
              <thead className="border-b border-line/70 bg-ink-1/60 text-[10px] tracking-[0.08em] text-fog uppercase">
                <tr>
                  <th className="px-4 py-2.5 font-medium">用户</th>
                  <th className="px-3 py-2.5 font-medium">来源</th>
                  <th className="px-3 py-2.5 font-medium">角色</th>
                  <th className="px-3 py-2.5 font-medium">部门</th>
                  <th className="px-3 py-2.5 font-medium">状态</th>
                  <th className="px-3 py-2.5 font-medium">最近登录</th>
                  <th className="px-3 py-2.5 text-right font-medium">期间成片</th>
                  <th className="px-3 py-2.5 text-right font-medium">净节省</th>
                  <th className="px-4 py-2.5 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {data.users.map((user) => {
                  const stats = statsById.get(user.id);
                  const self = user.id === me?.id;
                  return (
                    <tr key={user.id} className="border-b border-line/40 last:border-0 hover:bg-ink-3/50">
                      <td className="px-4 py-2.5">
                        <div className="text-mist">{user.displayName || user.username}</div>
                        <div className="font-mono text-[10px] text-fog">@{user.username}</div>
                        {user.usingDefaultPassword && <div className="mt-0.5 text-[10px] text-danger">仍在使用初始密码</div>}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`rounded border px-1.5 py-px text-[10px] ${user.authSource === "ldap" ? "border-moss/40 text-moss" : "border-line text-fog"}`}>
                          {user.authSource === "ldap" ? "LDAP" : "本地"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-mist">{user.role === "admin" ? "管理员" : "普通用户"}</td>
                      <td className="px-3 py-2.5 text-fog">{user.department || "未设置"}</td>
                      <td className="px-3 py-2.5">
                        <span className={user.isActive ? "text-moss" : "text-danger"}>{user.isActive ? "启用" : "停用"}</span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[10px] text-fog">
                        {user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "从未登录"}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-fog">{stats?.productions ?? 0}</td>
                      <td className={`px-3 py-2.5 text-right font-mono ${(stats?.savedMinutes ?? 0) >= 0 ? "text-moss" : "text-danger"}`}>
                        {stats ? formatHours(stats.savedMinutes) : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busyId === user.id || self}
                            onClick={() => void patchUser(user, { role: user.role === "admin" ? "user" : "admin" })}
                          >
                            {user.role === "admin" ? "取消管理员" : "设为管理员"}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busyId === user.id || self}
                            onClick={() => void patchUser(user, { isActive: !user.isActive })}
                          >
                            {user.isActive ? "停用" : "启用"}
                          </Button>
                          {user.authSource === "local" && (
                            <Button size="sm" variant="ghost" onClick={() => { setPasswordFor(user); setNewPassword(""); }}>
                              <KeyRound size={12} /> 重置密码
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </AdminPanel>
      ) : null}

      <Modal
        open={!!passwordFor}
        onClose={() => setPasswordFor(null)}
        title={`重置密码 · ${passwordFor?.username ?? ""}`}
        width={420}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPasswordFor(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={() => void resetPassword()}>
              重置
            </Button>
          </>
        }
      >
        <div className="space-y-3 p-4 text-xs text-fog">
          <div>仅本地账号可重置；LDAP 账号请到域控处理。重置后该用户的所有会话会失效。</div>
          <input
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            placeholder="新密码（至少 8 位）"
            className="h-9 w-full rounded-md border border-line bg-ink-1 px-2.5 text-[13px] text-paper outline-none focus:border-safelight/70"
          />
        </div>
      </Modal>

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="新增本地用户"
        width={460}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAddOpen(false)}>
              取消
            </Button>
            <Button variant="primary" onClick={() => void addUser()} disabled={!addForm.username.trim() || addForm.password.length < 8}>
              创建
            </Button>
          </>
        }
      >
        <div className="space-y-3 p-4">
          <Labeled label="用户名（字母/数字/._-）">
            <TextInput value={addForm.username} onChange={(value) => setAddForm((form) => ({ ...form, username: value }))} placeholder="zhangsan" />
          </Labeled>
          <Labeled label="初始密码（至少 8 位）">
            <input
              type="password"
              value={addForm.password}
              onChange={(event) => setAddForm((form) => ({ ...form, password: event.target.value }))}
              placeholder="至少 8 位"
              className="h-7 w-full rounded-md border border-line bg-ink-1 px-2 text-[13px] text-paper outline-none focus:border-safelight/70"
            />
          </Labeled>
          <Labeled label="显示名">
            <TextInput value={addForm.displayName} onChange={(value) => setAddForm((form) => ({ ...form, displayName: value }))} placeholder="张三" />
          </Labeled>
          <Labeled label="部门">
            <TextInput value={addForm.department} onChange={(value) => setAddForm((form) => ({ ...form, department: value }))} placeholder="FMM / IT" />
          </Labeled>
          <Labeled label="角色">
            <Select
              value={addForm.role}
              onChange={(value) => setAddForm((form) => ({ ...form, role: value }))}
              options={[
                { id: "user", label: "普通用户" },
                { id: "admin", label: "管理员" },
              ]}
            />
          </Labeled>
          <div className="text-[11px] leading-relaxed text-fog">本地账号不会走 LDAP，用户名与 LDAP 重名时会遮蔽 LDAP 登录，仅在域控不可用时使用。</div>
        </div>
      </Modal>
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-fog">{label}</span>
      {children}
    </label>
  );
}