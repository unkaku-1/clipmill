import { useEffect, useRef, useState } from "react";
import { BarChart3, ChevronDown, KeyRound, LogOut, Shield, UserRound } from "lucide-react";
import { useAuth } from "@/store/auth";
import { navigate } from "@/lib/router";
import { PasswordDialog } from "@/components/auth/PasswordDialog";

export function AuthMenu() {
  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);
  const [open, setOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) return null;
  const initials = (user.displayName || user.username).slice(0, 2).toUpperCase();

  return (
    <div ref={rootRef} className="relative">
      <button
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-2 rounded-lg border border-transparent py-1 pr-1.5 pl-1 text-left transition-colors hover:border-line hover:bg-ink-3"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-safelight/15 text-[11px] font-semibold text-safelight">
          {initials}
        </span>
        <span className="hidden min-w-0 md:block">
          <span className="block max-w-[120px] truncate text-[12px] font-medium text-paper">{user.displayName}</span>
          <span className="block max-w-[120px] truncate text-[10px] text-fog">{user.department || user.username}</span>
        </span>
        <ChevronDown size={13} className="text-fog" />
      </button>

      {open && (
        <div className="absolute top-full right-0 z-30 mt-1.5 w-56 overflow-hidden rounded-lg border border-line bg-ink-2 shadow-[0_20px_50px_-12px_rgba(0,0,0,.8)]">
          <div className="border-b border-line px-3 py-2.5">
            <div className="truncate text-[12px] font-medium text-paper">{user.displayName}</div>
            <div className="mt-0.5 truncate font-mono text-[10px] text-fog">
              {user.username} · {user.authSource === "ldap" ? "LDAP" : "本地账号"}
            </div>
            {user.department && <div className="mt-0.5 truncate text-[10px] text-fog">{user.department}</div>}
          </div>
          <div className="p-1">
            <MenuItem icon={<BarChart3 size={14} />} label="我的工时统计" onClick={() => { setOpen(false); navigate("#/stats"); }} />
            {user.role === "admin" && (
              <MenuItem icon={<Shield size={14} />} label="管理后台" onClick={() => { setOpen(false); navigate("#/admin"); }} />
            )}
            <MenuItem
              icon={<KeyRound size={14} />}
              label="修改密码"
              onClick={() => {
                setOpen(false);
                setPasswordOpen(true);
              }}
            />
            <div className="my-1 border-t border-line/70" />
            <MenuItem
              icon={<LogOut size={14} />}
              label="退出登录"
              danger
              onClick={() => {
                setOpen(false);
                void logout();
              }}
            />
          </div>
        </div>
      )}

      <PasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </div>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] transition-colors ${
        danger ? "text-danger hover:bg-danger/10" : "text-mist hover:bg-ink-4 hover:text-paper"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

export function AuthBadge() {
  const user = useAuth((s) => s.user);
  if (!user) return null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-[11px] text-fog">
      <UserRound size={11} />
      {user.displayName}
    </span>
  );
}