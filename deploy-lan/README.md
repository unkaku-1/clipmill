# ClipMill 局域网部署（Docker + HTTP :9000 + 持久化）

本目录是 ClipMill 的**局域网生产部署**配置：Nginx 以**纯 HTTP** 直接提供前端站点，
浏览器访问 `http://<局域网 IP>:9000/` 即可使用，**不需要自签名证书，也不会出现
「您的连接不是私密连接」警告**。

## 关于 HTTPS / 视频导出（重要）

按要求这套部署不再提供自签名 HTTPS。需要知道的唯一取舍：

- **剪辑、预览、字幕、音乐、模板、分组、素材导入、工程持久化**：HTTP 下全部正常。
- **导出成片（WebCodecs）**：浏览器只把 WebCodecs 暴露给**安全上下文**（HTTPS 或
  `localhost`）。在 `http://192.168.1.100:9000` 下编辑器顶部会显示橙色
  「导出不可用」提示，点「导出」会 toast 说明原因（`window.isSecureContext` 为 false）。

如果某台机器确实需要导出，有三种方式（按推荐顺序）：

1. **只在该机器上用 Chrome 的免证书开关访问**（不需要改服务器）：
   ```powershell
   & "C:\Program Files\Google\Chrome\Application\chrome.exe" `
     --user-data-dir="$env:TEMP\clipmill-secure" `
     --unsafely-treat-insecure-origin-as-secure="http://192.168.1.100:9000"
   ```
   打开该 Chrome 窗口后访问 `http://192.168.1.100:9000`，`isSecureContext` 为 true，
   导出可用（这是浏览器端开关，明确标着 "unsafe"，仅供内网使用）。
2. 在宿主机前面加一层 HTTPS 反向代理（如 Caddy/Nginx + 已有企业证书），
   本容器仍只提供 HTTP。
3. 需要恢复自签名 HTTPS 时，把 `deploy-lan` 换回带 TLS 的版本（本仓库 git 历史
   `c656e47` 中的配置）。

## 快速开始

```powershell
cd D:\projects\ClipMill\deploy-lan
Copy-Item .env.example .env     # 首次部署；已有 .env 则跳过
.\manage.ps1 up                 # 构建镜像 + 启动，并打印访问地址
```

访问地址（默认端口 9000）：

| 地址 | 用途 |
|------|------|
| `http://192.168.1.100:9000/` | **发给局域网同事的地址** |
| `http://localhost:9000/` | 本机 |

## 部署结构

```
Dockerfile.lan                 构建 + 运行镜像（复用上游 pnpm 构建，产物落到 /opt/clipmill/dist）
deploy-lan/
  docker-compose.yml           唯一对外暴露 0.0.0.0:9000 → 容器 :80 的服务
  nginx/clipmill.conf          SPA history 回退、静态缓存、/healthz（无 TLS、无跳转）
  docker-entrypoint.sh         启动时把镜像里的前端产物同步进持久卷
  .env / .env.example          宿主端口
  manage.ps1                   up / rebuild / down / ps / logs / purge / url
```

```
宿主 / 局域网
   └── :9000 ──► [clipmill 容器] nginx :80（纯 HTTP）
                    └── /usr/share/nginx/html  ← volume clipmill_web（静态前端，持久化）
```

镜像里同时保留了 `/opt/clipmill/dist` 作为「种子产物」：容器每次启动都比对
`.build-id`（产物内容哈希），**卷里是旧的就把新产物同步进去**，所以
`down` / 重启 / 重新 `up --build` 都不会丢站点，也不会卡在旧版本。

## 持久化说明（重要）

| 数据 | 存放位置 | 说明 |
|------|----------|------|
| 前端站点产物 | Docker 卷 `clipmill_web` | `docker compose down`、重建容器、宿主重启都不丢；只有 `down -v` / `manage.ps1 purge` 会删 |
| 工程 / 照片 / 视频 / 音乐 | **各自浏览器的 IndexedDB** | ClipMill 是纯前端应用，素材不上传服务器（README「数据与隐私」）。换电脑、换浏览器、清理浏览器数据前请先导出成片 |

> 因此「换一台电脑继续编辑同一个工程」本身不是这套部署提供的能力：工程数据在
> 浏览器里。需要跨机器搬运时，请在原机器导出成片，或另行备份浏览器 profile/IndexedDB。
> 服务器侧没有任何数据库，也就没有数据库备份要维护。

## 常用命令

```powershell
.\manage.ps1 up        # 构建（如需要）+ 启动
.\manage.ps1 rebuild   # 强制重建并滚动更新前端产物
.\manage.ps1 ps        # 容器状态
.\manage.ps1 logs      # 跟随日志
.\manage.ps1 down      # 停止并删除容器（保留卷）
.\manage.ps1 purge     # 停止并删除容器 + 卷（危险：卷内产物一起删）
.\manage.ps1 url       # 打印访问地址
```

等价的 docker 命令（在本目录）：

```powershell
docker compose up -d --build
docker compose ps
docker compose logs -f
docker compose down
```

## 升级代码

```powershell
cd D:\projects\ClipMill
docker run --rm -v D:/projects/ClipMill:/repo -w /repo alpine/git pull   # 本机 git 出网被墙，用容器拉
cd deploy-lan
.\manage.ps1 rebuild
```

`rebuild` 会重新构建镜像，新产物的 `.build-id` 与卷里的不一致，入口脚本自动把新
产物同步进 `clipmill_web`。

## 配置项（.env）

| 变量 | 默认 | 说明 |
|------|------|------|
| `CLIPMILL_PORT` | `9000` | 宿主发布的 HTTP 端口；改完 `docker compose up -d --force-recreate` 生效，访问地址变成 `http://IP:端口/` |

## 故障排查

| 现象 | 排查方向 |
|------|----------|
| 同事打不开页面 | 宿主 `Get-NetTCPConnection -LocalPort 9000 -State Listen` 是否 `0.0.0.0`；`docker compose ps` 是否 healthy；Windows 防火墙是否放行 9000（本机三个防火墙 profile 当前都是关闭的） |
| 导出按钮灰 / 提示不是安全连接 | 这是 HTTP 的预期行为，见上文「关于 HTTPS / 视频导出」 |
| 改了前端但页面没变 | 浏览器缓存 `index.html` 是 `no-cache`，但请先 `.\manage.ps1 rebuild`，再用 Ctrl+F5 |
| 容器反复重启 | `.\manage.ps1 logs` 看入口脚本/nginx 报错，常见为 9000 端口冲突 |
| 端口 9000 被占用 | `.env` 里改成别的端口（如 `CLIPMILL_PORT=9010`）后重建 |

## 健康检查

```powershell
docker inspect --format '{{.State.Health.Status}}' clipmill   # healthy
Invoke-WebRequest http://127.0.0.1:9000/healthz -UseBasicParsing   # 200 ok
```

## 安全提醒

这套部署**没有登录鉴权**，凡是能访问 `http://192.168.1.100:9000/` 的局域网机器都能使用
同一份前端应用；但每个浏览器各自独立（素材、工程都在本地 IndexedDB），互相看不到
对方的素材。HTTP 明文传输意味着同网段可以嗅探流量（本应用不传素材/工程数据，
风险主要是可被冒充）。如需限制来源，可在 `nginx/clipmill.conf` 的 `server` 段加
`allow` / `deny`。

## 部署效果

在局域网另一台机器上通过 `http://192.168.1.100:9000/` 打开（Playwright/Chromium 实测截图）：

![首页](screenshots/home-lan.png)

打开内置示例工程后的编辑器（预览 1920×1080 60fps、多轨时间线；HTTP 下顶部显示
「导出不可用」）：

![编辑器](screenshots/editor-sample-lan.png)

右侧属性面板高度不足时会显示滚动条（内容不再被裁切）：

![属性面板滚动](screenshots/inspector-scroll-lan.png)

## 本次部署的验证结果

| 检查项 | 结果 |
|--------|------|
| 容器状态 | `clipmill` Up **(healthy)**，`restart: unless-stopped`，`0.0.0.0:9000->80/tcp` |
| 端口绑定 | 仅 `0.0.0.0:9000`；原来的 80 / 443 已不再监听 |
| HTTP 访问 | `http://192.168.1.100:9000/` → `200`，无 301 跳转、无证书告警 |
| 健康检查 | `http://192.168.1.100:9000/healthz` → `200 ok`；容器 healthcheck 报 healthy |
| SPA 回退 | `http://192.168.1.100:9000/some/deep/route` → `200`（返回 index.html） |
| 静态资源 | `/assets/index-*.js` → `200` + `Cache-Control: public, max-age=31536000, immutable` |
| 浏览器运行时 | Playwright/Chromium：页面 0 报错；`isSecureContext=false`、`VideoEncoder` 不存在（HTTP 预期），编辑器正常打开示例工程、可播放 |
| 属性面板滚动 | 1280×680 窗口：`overflow-y:auto`，`scrollHeight 420 > clientHeight 312`，滚轮后 `scrollTop 0 → 108`（修复前 `overflow:hidden`，滚不动、内容被裁切） |
| 编辑器功能回归 | 素材删除、分组拖放、时间线投放、分组导入、三处可拖拽分区与持久化、预览自适应、空格播放——全部通过，`PROBLEMS []` |
| 空/坏时长工程 | 只加品牌、无素材的工程（含 Infinity 时长脏数据）不再卡死，layout 有限，播放到片尾停止 |