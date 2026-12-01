import { create } from "zustand";
import { api, ApiError, setUnauthorizedHandler } from "@/lib/api";
import { configureUserDb, resetDb } from "@/db";
import { detachTelemetry } from "@/lib/telemetry";
import { flushSave, useEditor } from "@/store/editor";
import type { AuthUser } from "@/shared/api";

export type AuthStatus = "loading" | "anonymous" | "authenticated" | "offline";

interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  error: string | null;
  bootstrap: () => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

let bootstrapping = false;

function clearLocation() {
  if (typeof history !== "undefined") history.replaceState(null, "", location.pathname);
}

async function enterUser(user: AuthUser) {
  configureUserDb(user.storageKey);
  useAuth.setState({ status: "authenticated", user, error: null });
}

export const useAuth = create<AuthState>((set) => ({
  status: "loading",
  user: null,
  error: null,

  async bootstrap() {
    if (bootstrapping) return;
    bootstrapping = true;
    set({ status: "loading", error: null });
    try {
      const result = await api<{ user: AuthUser }>("/api/auth/me", { skipUnauthorized: true });
      await enterUser(result.user);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        set({ status: "anonymous", user: null, error: null });
      } else {
        set({
          status: "offline",
          user: null,
          error: error instanceof ApiError ? error.message : "无法连接认证服务",
        });
      }
    } finally {
      bootstrapping = false;
    }
  },

  async login(username, password) {
    const result = await api<{ user: AuthUser }>("/api/auth/login", {
      method: "POST",
      body: { username, password },
      skipUnauthorized: true,
    });
    await enterUser(result.user);
  },

  async logout() {
    await detachTelemetry();
    await flushSave().catch(() => undefined);
    useEditor.getState().close();
    try {
      await api("/api/auth/logout", { method: "POST", skipUnauthorized: true });
    } catch {
      // Clear the local state even if the server is unreachable.
    }
    await resetDb();
    clearLocation();
    set({ status: "anonymous", user: null, error: null });
  },

  async changePassword(currentPassword, newPassword) {
    await api("/api/auth/password", { method: "POST", body: { currentPassword, newPassword } });
    const user = useAuth.getState().user;
    if (user) set({ user: { ...user, usingDefaultPassword: false } });
  },
}));

setUnauthorizedHandler(() => {
  if (useAuth.getState().status === "anonymous") return;
  void (async () => {
    await detachTelemetry();
    await flushSave().catch(() => undefined);
    useEditor.getState().close();
    await resetDb();
    clearLocation();
    useAuth.setState({ status: "anonymous", user: null, error: "登录已过期，请重新登录" });
  })();
});