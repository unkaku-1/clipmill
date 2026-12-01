# ClipMill 企业数据统计版 — 局域网部署（LDAP + 工时统计 + 自签 HTTPS）

本目录是 ClipMill 的**企业版局域网生产部署**：Nginx 自己终止 TLS，浏览器访问
`https://<局域网 IP>:9000/`；新增的 API 容器负责 LDAP 登录、按账号的数据统计和
SQLite 存储。对外仍然只占用 **一个端口 9000**（容器内 `443`）。

> 与上游纯静态版的关键区别：**需要登录**，且新增 `clipmill-api` 容器与
> `clipmill_data` 数据卷。照片、视频、音乐、工程 JSON 仍然只存在用户浏览器的
> IndexedDB 里，服务端只存账号、设置和成片元数据。

## 1. 架构

```
浏览器（Chrome/Edge，HTTPS）
  ├─ /            → nginx :443（自签 TLS）→ 静态 SPA（/usr/share/nginx/html）
  └─ /api/*       → nginx → api :8081（Node 22）→ SQLite /data/clipmill.db
```

| 容器 | 作用 | 持久化 |
|------|------|--------|
| `clipmill`（web） | Nginx、自签证书、SPA、`/api` 反向代理 | `clipmill_web`、`clipmill_certs` |
| `clipmill-api` | LDAP 登录、会话、设置、工时统计、SQLite | `clipmill_data`（数据库 + `clipmill.secret`） |

API 端口**不发布**到宿主，只能通过 Nginx 访问。

## 2. 快速开始

```powershell
cd D:\projects\ClipMill\deploy-lan
Copy-Item .env.example .env     # 首次部署；已有 .env 则跳过
.\manage.ps1 up                 # 构建 web + api，启动并打印地址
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

## 3. 首次登录与管理员密码

1. 打开 `https://<IP>:9000/`，用初始管理员 **`admin` / `clipmill`** 登录。
2. 点右上角用户菜单 →「修改密码」，立即改掉初始密码。
   管理后台顶部会一直显示红色提示，直到密码被修改。
3. 修改后，进入「管理后台 → LDAP 设置」配置域账号登录。

> 本地管理员账号始终可用；即使 LDAP 配置错误，也能进后台修正。
> 忘记管理员密码时：`docker exec -it clipmill-api node server/dist/cli.js reset-admin`。

## 4. 配置 LDAP / Active Directory

管理后台 →「LDAP 设置」：

| 字段 | 说明 |
|------|------|
| 启用 LDAP | 保存配置并测试通过后再打开 |
| 服务器地址 | 例如 `ldaps://ad.example.local:636` |
| Bind DN / Bind 密码 | 有搜索权限的服务账号；密码加密存储，不回显 |
| Base DN | 用户搜索根，例如公司 AD 的用户 OU |
| 用户过滤器 | 必须含 `{username}`；建议至少匹配 `sAMAccountName`，可再加 `mail` |
| 跳过 TLS 证书校验 | 内网自签证书时打开；公网/受信任证书时关闭 |
| 管理员组 | 可选；`memberOf` 命中时首次登录自动给管理员 |

操作顺序：填表 →「保存并测试连接」→「测试登录」（用真实域账号）→ 勾选
「启用 LDAP」→ 保存。

常用过滤器示例（域账号通常是 `EMPxxxxx`）：

```text
(|(sAMAccountName={username})(mail={username}))
```

排障要点：

- 所有非本地用户都提示密码错误：先确认 `ldap.enabled` 已开、`ldap.*` 行存在。
- 搜不到用户：过滤器必须包含 `sAMAccountName`（域账号通常是 `EMPxxxxx`）。
- 证书错误：内网 AD 自签证书需要打开「跳过 TLS 证书校验」。
- 密码正确仍失败：检查账号是否锁定/过期，或是否被本地同名账号遮蔽。
- 本地账号与 LDAP 同名时，本地账号优先；这是有意的兜底设计。

Bind 密码只在管理页或 `.env` 中出现，**不要**提交到仓库、截图或聊天。

## 5. 削减工时怎么算

企业版把「同一条成片如果不用 ClipMill、手工做需要多久」作为基准 B，把实际投入
作为 A，净节省 `S = B − A`。

### 5.1 公式与默认值

```
B = 固定开销
  + 图片数 × 单图
  + 视频片段数 × 单段
  + 字幕条数 × 单条
  + 输出分钟 × 每分钟
  + 导出开销

A =（有效编辑毫秒 + 导出等待毫秒）÷ 60000
S = B − A
```

| 参数 | 默认 | 含义 |
|------|-----:|------|
| 固定开销 | 15 分 | 片头片尾、Logo、模板、软件准备 |
| 每张照片 | 1.5 分 | 挑图、裁切、排序、调色、加小标题 |
| 每段视频 | 3 分 | 粗剪、对齐、原声处理 |
| 每条字幕 | 0.3 分 | 打轴、排版、双语对齐（不含翻译） |
| 每分钟成片 | 8 分 | 转场、标题、配乐、预览与返工 |
| 导出开销 | 5 分 | 手工导出、检查、重导 |

**算例**：30 张照片、3 分钟成片、30 条字幕、无视频片段：

```
B = 15 + 30×1.5 + 0 + 30×0.3 + 3×8 + 5 = 98 分钟
A = 22 分钟编辑 + 3 分钟导出 = 25 分钟
S = 73 分钟（约 1.2 小时），节省率 74.5%，效率提升 3.9×
```

### 5.2 实际工时怎么采集

- 编辑器打开工程时开始计时；每 20 秒一次心跳。
- 只有页面在前台、且最近 2 分钟有键鼠/滚轮操作时才计入；无操作自动暂停。
- 导出期间暂停计时，导出耗时单独累计，避免与实际操作重复计算。
- 服务端按心跳间隔累加并封顶，不直接信任客户端上报的毫秒数。
- 同一用户同一工程重复打开会关闭旧会话，避免多标签页重复计时。

### 5.3 成片与归属

- 一个工程**第一次成功导出**算一条成片；重复导出合并到同一条，累计导出次数与
  导出等待时间。
- 成片按首次导出日期归属月份；返工时间会更新该条的 A 和 S，但不会搬到新月份。
- 导出时同步快照图片数、视频片段数、字幕条数，用于基准公式。
- 有效编辑不足 1 分钟的记录标为「数据不足」，不计入头条，但在明细中可见。
- 管理员可以排除异常记录；排除后仍保留原始事实，可恢复。

### 5.4 校准

默认参数只是起点。建议上线前选 2–3 条以前手工做过的同类视频，记录真实手工
耗时：

1. 导出后用户可选填「手工大约要多久」，或管理员在「成片明细」里补录。
2. 管理后台 →「基准与校准」会显示最近一年自评样本数和
   `median(实测 / 公式基准)`。
3. 至少 3 条样本后，可以一键把建议值填入表单；保存后只影响新成片。
4. 需要修正历史时，点「保存并重算历史」（二次确认，显示影响条数）。

### 5.5 口径边界

- 手工基准是**估算值**，不是逐条实测；页面和 CSV 都会保留原始事实，便于审计。
- 实际工时只统计剪辑成片环节，**不含**发布、审核、上传。
- 统计用于评估工具收益，**不建议**直接作为个人绩效考核依据。
- 部门按用户当前 LDAP 部门归集；人员调部门后历史数据会跟随当前部门。

## 6. 数据与隐私

| 数据 | 位置 | 是否上传 |
|------|------|----------|
| 照片、视频、音乐、工程 JSON | 各用户浏览器 IndexedDB（按账号分库） | 否 |
| 账号、会话、LDAP/基准设置 | `clipmill_data` 卷 SQLite | 服务端 |
| 工程名称、成片数量、输出时长、编辑/导出耗时、分辨率、编码、文件大小 | `clipmill_data` 卷 SQLite | 是，用于统计 |
| 手工自评分钟 | 同上 | 可选 |

登录页与首页都写明了这一点。素材仍然不会离开用户电脑；换电脑、换浏览器或清理
浏览器数据前，请先导出成片。

同一台电脑切换账号时，工程列表互相隔离（每个账号一个 IndexedDB 数据库）。旧版
浏览器里的 `clipmill` 数据库不会被自动删除；登录后首页会提示「检测到旧版本机
工程」，可一键复制到当前账号。

## 7. 持久化与备份

| 数据 | 位置 | 说明 |
|------|------|------|
| 前端产物 | Docker 卷 `clipmill_web` | 重建容器不丢；`purge` 会删 |
| TLS 证书 | Docker 卷 `clipmill_certs` | 重建镜像不重签，浏览器信任保留 |
| 账号 / 设置 / 统计 | Docker 卷 `clipmill_data` | **必须备份** |
| 加密密钥 | `/data/clipmill.secret` | 用来解密 LDAP bind 密码；与数据库一起备份 |

备份：

```powershell
cd deploy-lan
.\manage.ps1 backup
# 生成 backups\clipmill-<时间>.db
# 如果 .env 没有设置 CLIPMILL_SECRET，还要备份 /data/clipmill.secret
docker cp clipmill-api:/data/clipmill.secret .\backups\clipmill.secret
```

恢复：停 api → 把备份文件放回卷内 `/data/clipmill.db`（和 secret）→ 启动。

## 8. 常用命令

```powershell
.\manage.ps1 up        # 构建（如需要）+ 启动
.\manage.ps1 rebuild   # 强制重建 web + api
.\manage.ps1 ps        # 容器状态
.\manage.ps1 logs      # 跟随两个服务的日志
.\manage.ps1 cert      # 查看当前证书 SAN / 有效期
.\manage.ps1 backup    # 备份 SQLite
.\manage.ps1 down      # 停止并删除容器（保留卷）
.\manage.ps1 purge     # 停止并删除容器 + 卷（危险：账号/统计/证书一起删）
.\manage.ps1 url       # 打印访问地址
```

等价的 docker 命令（在本目录）：

```powershell
docker compose up -d --build
docker compose ps
docker compose logs -f
docker compose down
```

## 9. 配置项（.env）

| 变量 | 默认 | 说明 |
|------|------|------|
| `CLIPMILL_PORT` | `9000` | 宿主发布的 HTTPS 端口（容器内 443） |
| `CLIPMILL_CERT_SAN` | 见示例 | 证书覆盖的地址；IP 变了必须同步改 |
| `CLIPMILL_CERT_DAYS` | `825` | 证书有效期 |
| `CLIPMILL_SESSION_DAYS` | `7` | 登录会话天数（1–90） |
| `CLIPMILL_SECRET` | 空 | 可选；加密 LDAP 密码的密钥。不填则自动生成到数据卷 |
| `LDAP_ENABLED` | `false` | 可选首次启动 seed；之后以管理页为准 |
| `LDAP_URL` / `LDAP_BIND_DN` / `LDAP_BIND_PASSWORD` / `LDAP_BASE_DN` / `LDAP_USER_FILTER` | 空 | 可选首次启动 seed；已有管理页配置优先 |

改了 `CLIPMILL_CERT_SAN` 时入口脚本会自动重新签发证书（`clipmill.san` 记录上一次的
SAN）。若想强制重签：`docker volume rm clipmill_certs` 后重新 `up -d`。

## 10. 故障排查

| 现象 | 排查方向 |
|------|----------|
| 登录页提示「无法连接 ClipMill 服务」 | `docker compose ps` 看 api 是否 healthy；`docker compose logs api`；Nginx `/api/` 代理是否生效 |
| 登录一直 401 | 用户名/密码错误；LDAP 是否启用；`docker compose logs api` 里 `[auth]` 阶段日志 |
| 登录 503 | API 连不上 AD：检查 636 端口、TLS 证书校验开关、服务账号是否锁定 |
| 启用 LDAP 后普通用户进不来 | 先确认「测试登录」通过；本地管理员仍可登录修正 |
| 统计页没有数据 | 是否成功导出过；是否在选中的日期范围内；明细里看「数据不足/已排除」 |
| 实际工时偏低 | 用户是否长时间无操作、是否在导出期间离开；心跳只统计前台有操作的时间 |
| 同事打不开页面 | 宿主 9000 是否 `0.0.0.0` 监听；`docker compose ps` 是否 healthy；防火墙 |
| 证书报 `COMMON_NAME_INVALID` | 访问的 IP/域名不在 `CLIPMILL_CERT_SAN` 里 |
| 导出按钮灰 | 必须用 `https://` 访问并接受证书；WebCodecs 需要安全上下文 |
| 改前端但页面没变 | `.\manage.ps1 rebuild` 后 Ctrl+F5 |
| 容器反复重启 | `.\manage.ps1 logs` 看证书目录、数据库卷权限或端口冲突 |
| API 日志出现 `ExperimentalWarning: SQLite` | Node 22 内置 `node:sqlite` 的提示，不影响使用；不是错误 |

健康检查：

```powershell
docker inspect --format '{{.State.Health.Status}}' clipmill       # healthy
docker inspect --format '{{.State.Health.Status}}' clipmill-api   # healthy
Invoke-WebRequest http://127.0.0.1:9000/healthz -SkipCertificateCheck
Invoke-WebRequest https://127.0.0.1:9000/api/health -SkipCertificateCheck
```

## 11. 安全说明

- 登录鉴权在 API 层强制执行；前端隐藏管理入口只是界面行为，不是安全边界。
- 会话 Cookie 为 `HttpOnly` + `SameSite=Lax` + 生产 `Secure`，数据库只存 token 哈希。
- 本地密码用 scrypt 哈希；LDAP bind 密码用 AES-256-GCM 加密。
- 登录限流：同一 IP + 用户名 5 分钟内最多 10 次失败。
- 变更请求校验同源；不开启 CORS。
- API 端口不发布到宿主；只允许 Nginx 通过 compose 内网访问。
- 建议把本部署放在受控局域网内，并定期备份 `clipmill_data`。

## 12. 升级与验证

升级代码后：

```powershell
cd D:\projects\ClipMill
docker run --rm -v D:/projects/ClipMill:/repo -w /repo alpine/git pull   # 本机 git 出网被墙时
cd deploy-lan
.\manage.ps1 rebuild
```

`rebuild` 会重建两个镜像；web 卷里的 `.build-id` 不一致时自动同步新前端产物，
数据卷和证书卷不动。

验证清单：

| 检查项 | 期望 |
|--------|------|
| 容器状态 | `clipmill`、`clipmill-api` 均 healthy |
| HTTPS | `https://<IP>:9000/` 返回登录页 |
| API | `https://<IP>:9000/api/health` 返回 `{ok:true}` |
| 登录 | `admin / clipmill` 成功；错误密码 401 |
| 管理员密码 | 修改后旧密码失效；后台红色提示消失 |
| LDAP | 测试连接 + 测试登录通过；普通域账号可登录 |
| 权限 | 普通用户访问 `/api/admin/*` 返回 403，界面无管理入口 |
| 统计 | 导出后成片出现在「我的工时统计」，公式算例一致 |
| CSV | Excel 打开中文表头正常，无公式注入 |
| 持久化 | 重启 api 后账号和统计仍在 |
| 备份 | `.\manage.ps1 backup` 生成 `.db` 文件 |

## 13. 部署效果

局域网通过 `https://192.168.1.100:9000/` 打开（Playwright/Chromium 实测截图）：

![登录页](screenshots/login-enterprise.png)

![管理后台概览](screenshots/admin-overview.png)

![我的工时统计](screenshots/my-stats.png)