import { useState, type FormEvent } from "react";
import { KeyRound, LoaderCircle } from "lucide-react";
import { useAuth } from "@/store/auth";
import { errorMessage } from "@/lib/api";
import { Button } from "@/components/ui/controls";
import { Modal, toast } from "@/components/ui/feedback";

export function PasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const user = useAuth((s) => s.user);
  const changePassword = useAuth((s) => s.changePassword);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setCurrent("");
    setNext("");
    setConfirm("");
    setError(null);
    onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (next !== confirm) {
      setError("两次输入的新密码不一致");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await changePassword(current, next);
      toast("密码已修改", "success");
      close();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="修改密码"
      width={420}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            取消
          </Button>
          <Button variant="primary" type="submit" form="password-form" disabled={busy || !current || !next}>
            {busy ? <LoaderCircle size={14} className="animate-spin" /> : <KeyRound size={14} />}
            保存
          </Button>
        </>
      }
    >
      {user?.authSource === "ldap" ? (
        <div className="space-y-3 p-4 text-[13px] leading-relaxed text-mist">
          <div className="rounded-lg border border-line bg-ink-1 px-3 py-2.5">
            你是 LDAP 账号，密码由公司域控管理。请通过公司 Windows 登录或 IT 服务台修改密码。
          </div>
          <div className="text-xs text-fog">ClipMill 不会保存你的域账号密码。</div>
        </div>
      ) : (
        <form id="password-form" onSubmit={submit} className="space-y-3 p-4">
          {user?.usingDefaultPassword && (
            <div className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-[#ff9b9f]">
              当前仍在使用初始密码，请在交接前修改。
            </div>
          )}
          <PasswordField label="当前密码" value={current} onChange={setCurrent} autoFocus />
          <PasswordField label="新密码（至少 8 位）" value={next} onChange={setNext} />
          <PasswordField label="再次输入新密码" value={confirm} onChange={setConfirm} />
          {error && <div className="text-xs text-danger">{error}</div>}
        </form>
      )}
    </Modal>
  );
}

function PasswordField({
  label,
  value,
  onChange,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-fog">{label}</span>
      <input
        type="password"
        value={value}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 w-full rounded-md border border-line bg-ink-1 px-2.5 text-[13px] text-paper outline-none transition-colors hover:border-ink-5 focus:border-safelight/70"
      />
    </label>
  );
}