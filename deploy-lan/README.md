# ClipMill 局域网部署（Docker + 自签 HTTPS :9000 + 持久化）

本目录是 ClipMill 的**局域网生产部署**：Nginx 自己终止 TLS，浏览器访问
`https://<局域网 IP>:9000/`。只占用 **一个端口 9000**（容器内 `443`），不再监听
80/443，也没有 HTTP 跳转端口。

## 为什么用 HTTPS（自签）

ClipMill 的导出功能依赖 WebCodecs，而浏览器**只在安全上下文**（HTTPS 或
`localhost`）中暴露视频编码器。用 `http://192.168.1.100:9000` 访问时界面能打开、
能编辑，但编辑顶部会显示「导出不可用」，导出按钮不可用。所以这里用自签名证书
提供 HTTPS，保证局域网同事电脑上**导出也完整可用**。

代价是**每台电脑第一次访问**要手动接受一次证书警告（一次性操作，见下文）。

## 快速开始

```powershell
cd D:\projects\ClipMill\deploy-lan
Copy-Item .env.example .env     # 首次部署；已有 .env 则跳过
.\manage.ps1 up                 # 构建镜像 + 启动，并打印访问地址
```

访问地址（默认端口 9000）：

| 地址 | 用途 |
|------|------|
| `https://192.168.1.100:9000/` | **发给局域网同事的地址** |
| `https://localhost:9000/` | 本机 |

### 第一次打开时接受自签名证书

- **Chrome / Edge**：出现「您的连接不是私密连接」→ 点「高级」→
  「继续前往 192.168.1.100（不安全）」。地址栏会显示「不安全」，但页面已经是
  HTTPS 安全上下文，**导出可用**。
- **Firefox**：点「高级」→「接受风险并继续」。

希望彻底消除警告时，可把容器里的证书导入客户端受信任根证书（可选）：

```powershell
docker cp clipmill:/etc/nginx/certs/clipmill.crt .\clipmill.crt
# 客户端：certlm.msc -> 受信任的根证书颁发机构 -> 导入 clipmill.crt
```

## 部署结构

```
Dockerfile.lan                 构建 + 运行镜像（复用上游 pnpm 构建，产物落到 /opt/clipmill/dist）
deploy-lan/
  docker-compose.yml           唯一对外暴露 0.0.0.0:9000 → 容器 :443
  nginx/clipmill.conf          HTTPS 站点、SPA history 回退、静态缓存、/healthz
  docker-entrypoint.sh         启动时准备证书、把镜像里的前端产物同步进持久卷
  .env / .env.example          端口、证书 SAN、证书有效期
  manage.ps1                   up / rebuild / down / ps / logs / cert / purge / url
```

```
宿主 / 局域网
   └── :9000 ──► [clipmill 容器] nginx :443（自签 TLS）
                    ├── /usr/share/nginx/html  ← volume clipmill_web   （静态前端，持久化）
                    └── /etc/nginx/certs        ← volume clipmill_certs（证书私钥，持久化）
     容器内部 :80 仅用于 docker healthcheck（/healthz），不发布到宿主。
```

镜像里同时保留了 `/opt/clipmill/dist` 作为「种子产物」：容器每次启动都比对
`.build-id`（产物内容哈希），**卷里是旧的就把新产物同步进去**，所以
`down` / 重启 / 重新 `up --build` 都不会丢站点，也不会卡在旧版本。

## 持久化说明（重要）

| 数据 | 存放位置 | 说明 |
|------|----------|------|
| 前端站点产物 | Docker 卷 `clipmill_web` | `docker compose down`、重建容器、宿主重启都不丢；只有 `down -v` / `manage.ps1 purge` 会删 |
| TLS 证书与私钥 | Docker 卷 `clipmill_certs` | 重建镜像不会重新生成证书，浏览器信任状态得以保留 |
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
.\manage.ps1 cert      # 查看当前证书 SAN / 有效期
.\manage.ps1 down      # 停止并删除容器（保留卷）
.\manage.ps1 purge     # 停止并删除容器 + 卷（危险：证书与卷内产物一起删）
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
产物同步进 `clipmill_web`。证书卷不动，客户端无需重新信任。

## 配置项（.env）

| 变量 | 默认 | 说明 |
|------|------|------|
| `CLIPMILL_PORT` | `9000` | 宿主发布的 HTTPS 端口（容器内是 443）；改完 `docker compose up -d --force-recreate` 生效 |
| `CLIPMILL_CERT_SAN` | `DNS:localhost,DNS:clipmill.local,DNS:clipmill-srv,IP:127.0.0.1,IP:192.168.1.100` | 证书覆盖的地址列表；**IP 变了必须同步改这里**，否则浏览器对该 IP 报证书错误 |
| `CLIPMILL_CERT_DAYS` | `825` | 证书有效期（天） |

改了 `CLIPMILL_CERT_SAN` 时入口脚本会自动重新签发证书（`clipmill.san` 记录上一次的
SAN）。若想强制重签：`docker volume rm clipmill_certs` 后重新 `up -d`。

## 故障排查

| 现象 | 排查方向 |
|------|----------|
| 同事打不开页面 | 宿主 `Get-NetTCPConnection -LocalPort 9000 -State Listen` 是否 `0.0.0.0`；`docker compose ps` 是否 healthy；Windows 防火墙是否放行 9000（本机三个防火墙 profile 当前都是关闭的） |
| 证书报 `NET::ERR_CERT_COMMON_NAME_INVALID` | 访问用的 IP/域名不在 `CLIPMILL_CERT_SAN` 里，补上后 `up -d --force-recreate` |
| 导出按钮灰 / 提示不是安全连接 | 地址写成了 `http://`，改成 `https://IP:9000/`；或证书警告未接受，页面不在安全上下文 |
| 改了前端但页面没变 | 浏览器缓存 `index.html` 是 `no-cache`，但请先 `.\manage.ps1 rebuild`，再用 Ctrl+F5 |
| 容器反复重启 | `.\manage.ps1 logs` 看入口脚本/nginx 报错，常见为证书目录权限或 9000 端口冲突 |
| 端口 9000 被占用 | `.env` 里改成别的端口（如 `CLIPMILL_PORT=9443`）后重建 |

## 健康检查

```powershell
docker inspect --format '{{.State.Health.Status}}' clipmill          # healthy
Invoke-WebRequest http://127.0.0.1:9000/healthz -SkipCertificateCheck # 200 ok（HTTPS）
```

## 安全提醒

这套部署**没有登录鉴权**，凡是能访问 `https://192.168.1.100:9000/` 的局域网机器都能使用
同一份前端应用；但每个浏览器各自独立（素材、工程都在本地 IndexedDB），互相看不到
对方的素材。如需限制来源，可在 `nginx/clipmill.conf` 的 `server` 段加 `allow` / `deny`。

## 部署效果

局域网通过 `https://192.168.1.100:9000/` 打开（Playwright/Chromium 实测截图）：

![首页](screenshots/home-lan.png)

打开内置示例工程后的编辑器（预览 1920×1080 60fps、多轨时间线、导出按钮可用）：

![编辑器](screenshots/editor-sample-lan.png)

右侧属性面板高度不足时出现滚动条（内容不再被裁切）：

![属性面板滚动](screenshots/inspector-scroll-lan.png)

## 本次部署的验证结果

| 检查项 | 结果 |
|--------|------|
| 容器状态 | `clipmill` Up **(healthy)**，`restart: unless-stopped`，`0.0.0.0:9000->443/tcp` |
| 端口绑定 | 仅 `0.0.0.0:9000`（80/443 未发布；容器内 :80 仅供 healthcheck） |
| HTTPS 访问 | `https://192.168.1.100:9000/` → `200`（自签证书，SAN 覆盖 `192.168.1.100` / `clipmill-srv` / `localhost`） |
| 健康检查 | `https://192.168.1.100:9000/healthz` → `200 ok`；容器 healthcheck healthy |
| SPA 回退 | `https://192.168.1.100:9000/some/deep/route` → `200`（返回 index.html） |
| 静态资源 | `/assets/index-*.js` → `200` + `Cache-Control: public, max-age=31536000, immutable` |
| 浏览器运行时 | Playwright/Chromium：`isSecureContext=true`、`VideoEncoder/VideoDecoder` 存在、页面 0 报错、顶部无「导出不可用」 |
| 属性面板滚动 | 1280×680 窗口：`overflow-y:auto`，滚轮后 `scrollTop 0 → 108` |
| 编辑器功能回归 | 素材删除、分组拖放、时间线投放、分组导入、三处可拖拽分区与持久化、预览自适应、空格播放——全部通过，`PROBLEMS []` |
| 空/坏时长工程 | 只加品牌、无素材的工程（含 Infinity 时长脏数据）不再卡死，layout 有限，播放到片尾停止 |
| 持久化 | 重建容器后证书与站点 `.build-id` 均不变，站点仍 200 |