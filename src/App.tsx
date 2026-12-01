import { useEffect, useState } from "react";
import { LoaderCircle, RefreshCw, ServerCrash } from "lucide-react";
import { Home } from "@/components/home/Home";
import { Editor } from "@/components/editor/Editor";
import { Login } from "@/components/auth/Login";
import { MyStats } from "@/components/stats/MyStats";
import { AdminApp } from "@/components/admin/AdminApp";
import { Toaster, Wordmark, toast } from "@/components/ui/feedback";
import { Button } from "@/components/ui/controls";
import { openProject } from "@/lib/projects";
import { navigate, syncHash, useHashRoute, type Route } from "@/lib/router";
import { useAuth } from "@/store/auth";
import { useEditor } from "@/store/editor";

export default function App() {
  const status = useAuth((s) => s.status);
  const error = useAuth((s) => s.error);
  const bootstrap = useAuth((s) => s.bootstrap);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  return (
    <>
      {status === "loading" ? <BootScreen /> : null}
      {status === "offline" ? <OfflineScreen message={error} onRetry={() => void bootstrap()} /> : null}
      {status === "anonymous" ? <Login /> : null}
      {status === "authenticated" ? <AuthedApp /> : null}
      <Toaster />
    </>
  );
}

function AuthedApp() {
  const user = useAuth((s) => s.user);
  const route = useHashRoute();

  useEffect(() => {
    if (route.name === "admin" && user?.role !== "admin") {
      toast("需要管理员权限", "error");
      navigate("#/");
    }
  }, [route.name, user?.role]);

  if (!user) return null;
  if (route.name === "admin") return <AdminApp />;
  if (route.name === "stats") return <MyStats />;
  return <ProjectApp route={route} />;
}

function ProjectApp({ route }: { route: Route }) {
  const project = useEditor((s) => s.project);
  const [booting, setBooting] = useState(route.name === "project");

  useEffect(() => {
    if (route.name !== "project") {
      setBooting(false);
      return;
    }
    if (project?.id === route.id) {
      setBooting(false);
      return;
    }
    let alive = true;
    setBooting(true);
    void openProject(route.id)
      .then((ok) => {
        if (!alive) return;
        if (!ok) {
          syncHash("");
          toast("找不到这个工程，可能已被删除", "error");
        }
      })
      .finally(() => {
        if (alive) setBooting(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.name, route.name === "project" ? route.id : "", project?.id]);

  if (booting) return <BootScreen label="正在打开工程…" />;
  return route.name === "project" && project ? <Editor key={project.id} /> : <Home />;
}

function BootScreen({ label = "正在加载…" }: { label?: string }) {
  return (
    <div className="noise flex h-full flex-col items-center justify-center gap-5 bg-ink-1">
      <Wordmark size="lg" />
      <div className="flex items-center gap-2 text-xs text-fog">
        <LoaderCircle size={14} className="animate-spin text-safelight" />
        {label}
      </div>
    </div>
  );
}

function OfflineScreen({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <div className="noise flex h-full items-center justify-center bg-ink-1 px-6">
      <div className="w-full max-w-[400px] rounded-xl border border-line bg-ink-2 p-6">
        <div className="mb-3 flex items-center gap-2 text-safelight">
          <ServerCrash size={18} />
          <span className="text-[13px] font-semibold">无法连接 ClipMill 服务</span>
        </div>
        <p className="text-xs leading-relaxed text-fog">{message || "认证服务没有响应。请联系管理员确认 API 容器是否正常运行。"}</p>
        <Button variant="primary" className="mt-5 w-full" onClick={onRetry}>
          <RefreshCw size={14} /> 重试
        </Button>
      </div>
    </div>
  );
}