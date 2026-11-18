# 下载中心常见问题与排障（FAQ）

> 适用任务：`DC-MIG-121` 用户文档、FAQ 与故障排查。
> 面向读者：桌面端最终用户、Headless Docker 部署者、NAS 运维人员。
> 命令约定：除注明外使用 POSIX shell；Windows PowerShell 使用 `$env:变量名="值"` 写法。尖括号 `<...>` 表示需要替换的占位内容。
> 能力边界：本文只写当前已实现的能力；未实现或未验证的部分会明确标注。

## 0. 先做三步定位

1. 确认部署形态：桌面安装包、Headless Docker 还是群晖/fnOS 套件。
2. 先看健康状态，不要直接重装：Headless 打开 `/api/health` 与 `/api/health/ready`；桌面看引擎状态徽标。
3. 记录完整错误码：界面提示、API 响应的 `error.code`、CLI 的 `error [CODE]`，再按第 12 节对照。

| 现象 | 先看 |
| --- | --- |
| 页面打不开或登录失败 | [第 1 节](#1-安装与启动)、[第 7 节](#7-权限问题) |
| 能打开但任务不动、提示引擎异常 | [第 2 节](#2-引擎离线) |
| 有速度但明显偏慢 | [第 3 节](#3-下载很慢) |
| BT/磁力长时间 0 速度 | [第 4 节](#4-bt磁力没有速度)、[第 5 节](#5-tracker-问题) |
| 提示磁盘不足或写入失败 | [第 6 节](#6-磁盘空间) |
| Docker/NAS 起不来或 401/403 | [第 8 节](#8-docker-与-nas) |
| 没有收到通知 | [第 9 节](#9-通知问题) |
| 插件装不上或命令不可用 | [第 10 节](#10-插件安装与使用失败) |
| 需要提交日志或诊断信息 | [第 11 节](#11-日志与诊断信息导出) |

Headless 常用环境变量：

```bash
export YUNA_URL=http://127.0.0.1:17800
export YUNA_AUTH_TOKEN='<操作员令牌>'
```

```bash
# 综合健康信息，公开接口
curl -fsS "$YUNA_URL/api/health"

# 存活与就绪探针；ready 为 503 时不要继续重启
curl -i "$YUNA_URL/api/health/live"
curl -i "$YUNA_URL/api/health/ready"
```

## 1. 安装与启动

### 1.1 桌面端

- Windows：运行 `Yuna_Setup_<version>.exe`；安装程序为 `perMachine` 模式，需要管理员权限。卸载默认保留 `%APPDATA%\Yuna`。
- macOS：把 Yuna 拖入“应用程序”。当前安装包未签名、未公证，首次启动可能被 Gatekeeper 拦截；发布方完成签名与公证前不建议生产分发。
- Linux：`chmod +x Yuna-<version>.AppImage && ./Yuna-<version>.AppImage`。若系统无法挂载 AppImage，可尝试 `--appimage-extract-and-run`；是否可用取决于发行版与 FUSE 状态。
- 当前安装包未配置代码签名，Windows SmartScreen 与 macOS Gatekeeper 可能提示风险；这是安装包边界，不是下载任务错误。

首次使用检查：

1. 打开下载中心，确认引擎状态正常。
2. 在设置中确认下载目录存在且可写。
3. 添加一个 HTTP 直链或磁力链接，确认任务进入等待或下载状态。
4. 各执行一次暂停、恢复、删除，确认界面与状态一致。
5. 在 Dashboard 活动日历点击日期或按 Enter/Space，核对当天统计与任务定位；当天无任务时应显示空态。

桌面数据与日志路径：

| 平台 | userData | 日志 |
| --- | --- | --- |
| Windows | `%APPDATA%\Yuna`（开发实例 `%APPDATA%\Yuna-dev`） | `%APPDATA%\Yuna\logs` |
| macOS | `~/Library/Application Support/Yuna` | `~/Library/Logs/Yuna` |
| Linux | `~/.config/Yuna` | `~/.config/Yuna/logs` |

从源码运行或排障时需要 Node.js `>=24.15.0` 与 pnpm `>=10.28.2`；桌面安装包使用内置运行时，不依赖系统 Node。

### 1.2 Headless Docker

```bash
cp .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

执行两次，分别填入 `.env` 的 `ARIA2_SECRET` 与 `YUNA_AUTH_TOKEN`。不要使用示例值。

```bash
docker compose up --build -d
docker compose ps
docker compose logs -f --tail=200 server aria2
```

- 浏览器打开 `http://<主机地址>:17800`，输入 `YUNA_AUTH_TOKEN`。
- 主机端口 `17800` 必须可用；`6800` 只在 compose 内部网络使用，不要暴露到公网。
- `docker compose down` 只删除容器，保留 `./downloads`、`./data/aria2`、`./data/server` 绑定目录。

Headless 数据目录：

| 主机路径 | 容器路径 | 内容 |
| --- | --- | --- |
| `./downloads` | `/downloads` | 下载文件 |
| `./data/server` | `/config` | 设置、历史、通知、令牌、会话、插件 |
| `./data/aria2` | `/config` | `aria2.session` 会话文件 |

### 1.3 启动失败

```bash
# 校验 compose 变量插值；输出可能包含密钥，不要直接外发
docker compose config

# 查看容器状态与最近错误
docker compose ps
docker compose logs --tail=200 server
docker compose logs --tail=200 aria2
```

| 现象 | 常见原因 | 处理 |
| --- | --- | --- |
| `docker compose` 报变量缺失 | `.env` 缺少 `ARIA2_SECRET` 或 `YUNA_AUTH_TOKEN` | 补齐后重新 `docker compose up -d` |
| 启动被拒绝并要求 TLS 或可信代理 | 绑定了非回环地址 | 配置 TLS、设置 `YUNA_TRUST_PROXY`，或仅在可信内网临时设置 `YUNA_ALLOW_INSECURE_PUBLIC=1` |
| 浏览器打不开 `17800` | 容器未启动、端口未映射、防火墙拦截 | 检查 `docker compose ps`、端口映射与防火墙 |
| `pnpm` 提示 `Unsupported engine` | Node 版本低于 `24.15.0` | 升级 Node 后重新安装依赖 |
| 容器内 `Cannot find module` | 依赖清单与构建上下文不一致 | 重新构建镜像；核对依赖清单与 `Dockerfile` |

## 2. 引擎离线

引擎离线时，任务会停在等待状态，新增任务可能返回 `ARIA2_UNAVAILABLE`（HTTP 502）。

### 2.1 Headless

```bash
docker compose ps aria2
docker compose logs --tail=200 aria2
curl -i "$YUNA_URL/api/health/ready"
```

- `/api/health/ready` 为 503：确认 `aria2` 容器在运行，`YUNA_ARIA2_RPC_URL` 指向 `http://aria2:6800/jsonrpc`，且 `ARIA2_SECRET` 与 `YUNA_ARIA2_SECRET` 一致。
- `ARIA2_UNAVAILABLE`：服务端无法访问 aria2 RPC；先修引擎，再重试任务。
- `ARIA2_*_FAILED`（如 `ARIA2_ADD_FAILED`、`ARIA2_PAUSE_FAILED`）：RPC 可达但具体操作失败，查看 `server` 与 `aria2` 两侧日志。

### 2.2 桌面

- 打开下载页或 Dashboard 的引擎状态徽标，进入引擎诊断，确认引擎进程、RPC 与最近错误。
- 引擎无响应时先退出应用再启动；仍失败时查看第 1.1 节日志目录。
- 若提示端口占用，先关闭占用本地端口的其他程序，再重启应用。

## 3. 下载很慢

先区分“整体慢”和“单个任务慢”：前者通常是全局并发、限速、代理或磁盘问题；后者通常是源站限速、单连接或 BT 来源不足。

```bash
# 查看当前设置与调优建议；建议包含磁盘空间判断
curl -fsS -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "$YUNA_URL/api/settings"
curl -fsS -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "$YUNA_URL/api/settings/tuning/recommendation"

# 查看限速状态与生效原因
curl -fsS -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "$YUNA_URL/api/speed-limit"
```

常见原因与处理：

| 原因 | 检查 | 处理 |
| --- | --- | --- |
| 任务排队 | `/api/stats` 中活动数与等待数 | 在设置中调整 `maxConcurrentDownloads`，不要盲目拉满 |
| 单任务连接不足 | 调优参数 `split`、`maxConnectionPerServer` | 源站允许时提高分段与每服务器连接；`split` 不应大于每服务器连接上限 |
| 限速生效 | `/api/speed-limit` 的档位与原因 | 切换到常规档位或关闭低速模式；检查限速日程 |
| 代理不可用或绕行 | `proxyUrl` 与代理日志 | 修正代理地址；确认代理支持目标协议 |
| 磁盘写入瓶颈 | 调优建议中的 `diskCache`、`fileAllocation` | 按建议提高磁盘缓存；空间紧张时关闭预分配 |
| 源站限速 | 单个 URL 慢、其他任务正常 | 换源或错峰下载；服务端无法突破源站限速 |

修改调优参数：

```bash
curl -sS -X PUT -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"tuning":{"split":8,"maxConnectionPerServer":8}}' \
  "$YUNA_URL/api/settings/tuning"
```

BT 任务的速度问题见下一节；不要用提高 HTTP 分段数的方式解决 BT 来源不足。

## 4. BT/磁力没有速度

按“元数据 → 来源 → 连通性 → 调优”的顺序排查。

1. **元数据阶段**：磁力任务需要先从网络获取种子元数据，期间进度可能长时间不变。先等待并查看任务详情，确认是否已进入下载阶段。
2. **是否有可用来源**：BT 没有做种者时不可能有速度。查看任务检查器中的节点、服务器与 Tracker 状态：

   ```bash
   curl -fsS -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
     "$YUNA_URL/api/tasks/<gid>/inspector"
   ```

3. **Tracker 是否有效**：见第 5 节。Tracker 全部超时或被黑名单过滤时，只能依赖其他发现方式，速度会明显下降。
4. **NAT 与端口可达性**：执行一次 NAT 诊断，确认映射、STUN 与端口可达性；没有公网可达端口时，主动连接能力会受限。

   ```bash
   curl -sS -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
     "$YUNA_URL/api/nat/diagnostics/run"
   curl -fsS -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
     "$YUNA_URL/api/nat/diagnostics"
   ```

5. **Peer 上限**：多任务并行时，`btMaxPeers` 过低会限制每个任务的来源数量；按调优建议调整。
6. **做种占用**：设置过高的做种比例或未设置停止条件会持续占用上传带宽；检查全局 `tuning.seedRatio` / `tuning.seedTime`，或通过任务详情的“做种目标”单独调整。达到任一目标后由 aria2 原生停止做种并进入完成状态，0 表示不限制；服务端定时扫描只记录 warn 作为兜底，不会强制暂停；手动停止做种仅对 BT 任务生效，重复停止不会报错，需要继续上传时先调高目标。
7. **网络环境**：公司网络、校园网、部分运营商或 VPN 可能封锁 BT。换网络验证是必要步骤。

边界：Headless 目前只提供磁力元数据就绪的轮询信号，不提供桌面端同等的元数据预取事件流；缺少来源时服务端无法“加速”。

## 5. Tracker 问题

Tracker 的健康记录、有效列表、黑名单与最近同步时间在 Web UI 设置页和 API 中可见：

```bash
curl -fsS -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "$YUNA_URL/api/trackers"
```

常用操作：

```bash
# 从订阅地址同步；只接受 http/https 订阅
curl -sS -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com/trackers.txt"}' \
  "$YUNA_URL/api/trackers/sync"

# 探测当前 Tracker 并持久化健康状态
curl -sS -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "$YUNA_URL/api/trackers/probe"

# 更新黑名单
curl -sS -X PUT -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"blacklist":["udp://tracker.invalid:80/announce"]}' \
  "$YUNA_URL/api/trackers/blacklist"
```

排查要点：

- Tracker 本身只接受 `udp:`、`http:`、`https:`；订阅源只接受 `http:`、`https:`。
- 黑名单命中的条目不参与下发；确认不是被自己的黑名单过滤。
- 最低成功率阈值默认 `0.5`；长期失败的 Tracker 会被排除。
- 自动同步默认关闭（`autoSyncHours=0`）；需要定时同步时在 Tracker 设置中开启。
- Tracker 地址不可达时，先确认容器或主机能访问外部网络，再检查 DNS 与防火墙。

## 6. 磁盘空间

```bash
# 查看下载目录与数据目录所在磁盘
df -h ./downloads ./data

# 查看磁盘空间与调优建议（Headless）
curl -fsS -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "$YUNA_URL/api/settings/tuning/recommendation"
```

处理建议：

- 空间不足时，接口会建议把 `fileAllocation` 调整为 `none`，避免预分配占满磁盘；空间恢复后可再改回 `prealloc`。
- 下载文件在 `./downloads`；历史、通知、插件和媒体任务记录在 `./data/server`。历史与通知都有保留上限，可按需调整。
- Docker 的 `/tmp` 是 tmpfs，媒体下载的临时分片会写入系统临时目录；大文件媒体任务会占用内存，注意主机内存与 tmpfs 上限。
- 服务会在启动、定时与关闭前自动清理临时分片、残留 `.aria2`、过期日志与过期插件包；默认保留 7 天，可通过 `YUNA_CLEANUP_ENABLED`、`YUNA_CLEANUP_RETENTION_DAYS`、`YUNA_CLEANUP_INTERVAL_MS` 调整。活动、等待、暂停、错误任务的控制文件，以及已完成文件和最近文件不会删除（详见运维文档 3.8 节）。
- 不要直接删除 `server-history.db` 或 WAL/SHM 文件；数据库损坏时服务会自动隔离并重建，手工处理前先备份 `./data/server`。

## 7. 权限问题

### 7.1 写入失败 `EACCES`

Headless 镜像默认以 `node` 用户运行，通常对应 UID/GID `1000:1000`。

```bash
# 确认容器实际运行用户
docker compose exec server id

# 调整绑定目录归属
mkdir -p downloads data/aria2 data/server
sudo chown -R 1000:1000 downloads data/aria2 data/server
```

宿主需要其他 UID/GID 时，在 `docker-compose.yml` 或本地 override 中为 `server` 与 `aria2` 同时增加：

```yaml
    user: "<uid>:<gid>"
```

Windows Docker Desktop 通常由虚拟化层处理权限，不需要手工 `chown`。

### 7.2 目录未授权

- 下载目录必须是绝对路径，并位于 `YUNA_DOWNLOAD_DIR` 或 `YUNA_ALLOWED_DIRS` 白名单内。
- 服务会对目录做真实路径校验，拒绝符号链接逃逸；软链接指向白名单外会失败。
- 目录必须已存在且运行账号可写；卷掉线时服务不会自动重建共享目录。
- 常见错误码：`DIRECTORY_NOT_ALLOWED`（400）、`DIRECTORY_NOT_ABSOLUTE`（400）、`DIRECTORY_NOT_FOUND`（404）、`DIRECTORY_FORBIDDEN`（403）、`DIRECTORY_POLICY_EMPTY`（500）。

### 7.3 账号与角色

| 角色 | 管理面（设置、Tracker、NAT、GeoIP、限速、插件） | 任务与媒体 |
| --- | --- | --- |
| operator / admin | 允许 | 可跨账号查看与管理 |
| downloader | 拒绝 | 只能管理自己的任务与媒体 |
| viewer | 拒绝 | 只读任务；媒体写入拒绝 |

- 多人使用时不要共享操作员令牌；共享令牌会绕过任务归属隔离。
- 插件安装、更新、启停仅 operator/admin 可操作；普通账号收到 `PERMISSION_DENIED`（403）是预期结果。
- 令牌、设备令牌与会话文件期望权限为 `0600` 或更严格：

  ```bash
  ls -l data/server/operator-token data/server/device-tokens.json data/server/auth-sessions.json
  ```

- NAS 模式还会校验平台身份与目录 ACL；见第 8.3 节。

## 8. Docker 与 NAS

### 8.1 Docker 运行边界

- 容器根文件系统为只读，仅 `/tmp` 为 tmpfs；不要在容器内直接修改系统文件，改配置用环境变量或挂载。
- `aria2` 与 `server` 共用 `./downloads`，会话写入 `./data/aria2/aria2.session`。
- 当前没有跨版本数据目录迁移与镜像版本校验；升级前必须备份 `./data` 与 `./downloads`。
- 升级与回滚时保留上一镜像标签，不要把新版本写入的数据目录直接交给旧版本使用。

```bash
# 备份（服务离线）
docker compose stop
docker compose run --rm server node dist-server/server/backup/cli.js create \
  --out /config/backups/yuna-backup.tar.gz
docker compose start
```

### 8.2 媒体合并缺少 FFmpeg

Docker 镜像不包含 FFmpeg；缺少时媒体任务返回 `MEDIA_FFMPEG_MISSING`（`/api/media/ffmpeg` 可查询状态）。按运维手册挂载与平台架构匹配的 FFmpeg，并设置 `YUNA_FFMPEG_PATH`。

### 8.3 群晖与 fnOS

- 群晖与 fnOS 当前为部署骨架，真实设备、网关字段、ACL、卷掉线与升级兼容仍需实机验证；不要把骨架能力当作已验证的生产承诺。
- NAS 模式只监听约定的 Unix 套接字，不接受 TCP 连接；平台网关负责 TLS 终止。
- 群晖要求网关注入 `x-yuna-dsm-*` 请求头；fnOS 要求注入 `x-trim-*` 请求头。缺少请求头会返回 401/403。
- `403 UNTRUSTED_NAS_LISTENER`：从非套接字路径访问，或套接字配置不符；改用平台网关访问。
- `401 NAS_IDENTITY_REJECTED`：网关身份头缺失或账号校验失败；检查网关配置与套接字权限。
- `403 NAS_PERMISSION_DENIED`：平台 ACL 拒绝；确认账号对共享目录有读写权限。
- `NAS_PATH_OUTSIDE_ROOTS` / `NAS_SYMLINK_NOT_ALLOWED`：路径越界或符号链接逃逸，调整到授权共享目录内。
- Web UI 子路径静态资源在当前骨架中未适配；使用平台入口时不要自行改写子路径。

### 8.4 TLS 与反向代理

- 直接暴露到非回环地址前，配置内置 TLS 或声明可信反向代理；否则启动会被拒绝。
- 使用反向代理时只信任实际部署的代理地址，不要把 `YUNA_ALLOW_INSECURE_PUBLIC=1` 当作常规配置。
- 任务 SSE 与 WebSocket 需要长连接；反向代理需关闭缓冲并放宽读超时。
- 不要把 aria2 的 `6800` 暴露到公网。

## 9. 通知问题

### 9.1 桌面端

- 桌面端使用系统通知通道；没有弹出时先检查操作系统的通知权限、勿扰/专注模式，以及应用内通知列表是否已有记录。
- 通知被静默或分类关闭时，记录仍可能存在但不计入未读；在通知设置中检查完成、失败、系统、插件分类与静默时段。
- 点击通知无法定位任务时，先确认任务仍存在；已清理的历史任务没有可跳转的任务页。

### 9.2 Headless

- Headless 只提供 Web UI 站内通知与 API，不接桌面端系统通知通道；浏览器不会收到操作系统级弹窗，这是当前边界。
- 插件通知写入 Headless 通知 sink，因此也只出现在站内通知中。
- 没有通知时检查总开关与分类开关：

  ```bash
  curl -fsS -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
    "$YUNA_URL/api/notifications?offset=0&limit=20"
  curl -fsS -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
    "$YUNA_URL/api/notifications/unread-count"
  ```

- 静默时段、未读策略与聚合时长在设置中持久化；环境变量 `YUNA_NOTICE_*` 只提供初始值。
- 通知保留受 `YUNA_NOTIFICATION_LIMIT` 与 `YUNA_NOTIFICATION_RETENTION_DAYS` 限制；超过保留期的记录不会出现在列表中。

## 10. 插件安装与使用失败

### 10.1 Headless 安装来源

Headless 只接受服务器本地路径（目录、`.zip`、`.yunaext`），不支持远程市场、URL 下载或注册表安装。Docker 部署时，`sourcePath` 必须是容器内可读路径；把插件放到已挂载的 `./data/server` 下再安装。

```bash
# 安装并确认权限
curl -sS -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"sourcePath":"/config/plugins-src/demo","requireConsent":true,"confirm":true}' \
  "$YUNA_URL/api/plugins/install"

# 查看安装、签名、权限与最近日志
curl -fsS -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "$YUNA_URL/api/plugins/diagnostics"
```

### 10.2 常见错误码

| 错误码 | 含义 | 处理 |
| --- | --- | --- |
| `PLUGIN_INVALID_MANIFEST` | 清单缺失、字段非法或入口不合法 | 用 SDK 的 `plugin:validate` 校验；确认清单字段与入口文件 |
| `PLUGIN_ENGINE_UNSUPPORTED` | 清单声明了非 Yuna 引擎 | 只保留 `engines.yuna`；不支持外部插件生态 |
| `PLUGIN_ENGINE_INCOMPATIBLE` | `engines.yuna` 范围与当前版本不匹配 | 升级插件或应用；不要绕过版本范围 |
| `PLUGIN_SIGNATURE_MISSING` | 缺少签名 | 按签名文档生成 `plugin.sig` 后重新打包 |
| `PLUGIN_SIGNATURE_UNTRUSTED` | 签名密钥不在信任根 | 使用受信任密钥签名，或由管理员导入信任根 |
| `PLUGIN_SIGNATURE_INVALID` | 包内容被修改或签名不匹配 | 重新打包并签名；不要手改包内文件 |
| `PLUGIN_TRUST_ROOT_INVALID` | 信任根配置无效 | 检查信任根文件与密钥生命周期 |
| `PLUGIN_ALREADY_INSTALLED` / `PLUGIN_VERSION_CONFLICT` | 已安装或版本冲突 | 使用更新接口升级，或先卸载再安装 |
| `PLUGIN_CONSENT_REQUIRED` | 需要确认权限差异 | 使用 `requireConsent: true` 并按提示确认 |
| `PLUGIN_DISABLED` | 插件被停用 | 在 Web UI 或 API 启用后再执行命令 |
| `PLUGIN_COMMAND_*` | 命令不存在、非公开、限流、参数/结果不合法或执行失败 | 对照命令 schema 与诊断日志 |

- 开发环境放行未签名包需要显式设置 `YUNA_HEADLESS_PLUGIN_ALLOW_UNSIGNED=1`；生产环境不要开启。
- 新安装与更新默认要求受信任签名；升级前已存在的未签名记录仍会加载，并在诊断中标记。
- 插件命令有深度、参数、结果与频率限制；`PLUGIN_COMMAND_RATE_LIMITED` 需要等待后重试，不要循环重试。

### 10.3 桌面端

- 桌面与 Headless 共用清单、包格式、摘要与签名载荷；先确认插件引擎范围与签名，再看插件页诊断。
- 安装来自非受信任来源或签名不匹配时会被拒绝；不要通过修改包内容规避校验。
- 插件操作未出现在任务右键菜单时，确认插件已启用、命令仍存在，且操作声明的任务状态包含当前状态。
- 从市场安装失败时，先确认市场索引与签名可通过校验；离线环境可用 `plugin:market:verify` 与 `plugin:market:import` 校验后导入。

## 11. 日志与诊断信息导出

### 11.1 当前能力

- 服务端输出结构化 JSON 日志并带请求 ID，令牌、Cookie 与密钥字段做脱敏。
- 请求日志只记录方法与路径，不记录查询参数与请求体。
- 诊断包导出、日志轮转与指标接口尚未实现（`DC-MIG-098`）；不要按“存在一键诊断包”操作。
- 已实现的诊断入口：`/api/health`、`/api/history/status`、`/api/plugins/diagnostics`、`/api/nat/diagnostics/export`。

### 11.2 Docker 收集命令

```bash
mkdir -p yuna-diag

docker compose ps > yuna-diag/compose-ps.txt
docker compose logs --no-color --timestamps server > yuna-diag/server.log 2>&1
docker compose logs --no-color --timestamps aria2 > yuna-diag/aria2.log 2>&1

curl -fsS "$YUNA_URL/api/health" > yuna-diag/health.json
curl -fsS -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "$YUNA_URL/api/history/status" > yuna-diag/history-status.json
curl -fsS -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "$YUNA_URL/api/plugins/diagnostics" > yuna-diag/plugins.json
curl -fsS -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "$YUNA_URL/api/nat/diagnostics/export" > yuna-diag/nat-diagnostics.json

tar -czf yuna-diag.tar.gz yuna-diag
```

- 外发前人工检查：移除令牌、Cookie、代理凭据、内网地址、域名与 NAT 诊断中的本地网络信息。
- `docker compose config` 会展开 `.env` 中的密钥，默认不要放进外发压缩包。
- 服务端不做日志轮转；长期运行时在 Docker 侧配置日志大小上限或定期归档，避免磁盘被日志占满。

### 11.3 桌面收集

- 退出应用后打包日志目录，或只收集最近一次复现时间附近的日志文件。
- 路径见第 1.1 节；外发前同样检查令牌与内网地址。

## 12. 错误码速查

### 12.1 响应结构

HTTP API 的错误结构固定为：

```json
{ "error": { "code": "ERROR_CODE", "message": "可读说明" } }
```

MDXP 使用 JSON-RPC 错误对象，业务错误码可能出现在 `error.data.appCode`；未知方法返回 `-32601`。

### 12.2 常见错误码

| 错误码 | 典型状态 | 含义与处理 |
| --- | --- | --- |
| `UNAUTHORIZED` | 401 | 缺少或无效令牌；重新登录或使用正确令牌 |
| `AUTH_NOT_CONFIGURED` | 503 | 非本机绑定但未配置令牌；配置 `YUNA_AUTH_TOKEN` |
| `PERMISSION_DENIED` | 403 | 角色或任务归属不允许；换有权限的账号 |
| `CSRF_REJECTED` | 403 | 会话 Cookie 写请求来源校验失败；使用同源访问并检查反代头 |
| `RATE_LIMITED` / `RATE_LIMITED_LOCKED` | 429 | 登录、配对或 MDXP 限流/锁定；按 `Retry-After` 等待 |
| `INVALID_JSON` | 400 | 请求体不是合法 JSON |
| `EMPTY_PAYLOAD` | 400 | 请求体为空 |
| `PAYLOAD_TOO_LARGE` | 413 | 请求体或种子上传超过上限；改用二进制种子通道或调整上限 |
| `INTERNAL_ERROR` | 500 | 未归类的服务端错误；查看日志中的请求 ID |
| `ARIA2_UNAVAILABLE` | 502 | 无法连接 aria2 RPC；见第 2 节 |
| `TASK_NOT_FOUND` | 404 | 任务不存在或已清理；刷新任务列表 |
| `BT_DUPLICATE_CONFLICT` | 409 | 同 infoHash 任务冲突；使用重复策略处理 |
| `BT_OUTPUT_CONFLICT` | 409 | 输出文件冲突；换目录或文件名 |
| `INVALID_TORRENT` | 400 | 种子或磁力内容非法；更换来源 |
| `IDEMPOTENCY_CONFLICT` | 409 | 同一 `Idempotency-Key` 对应不同请求；换新键 |
| `STORAGE_NOT_BT_TASK` | 400 | 存储操作只适用于 BT 任务 |
| `STORAGE_TARGET_REQUIRED` | 400 | 缺少目标目录 |
| `STORAGE_OPERATION_CONFLICT` | 409 | 已有运行中的存储操作；等待或取消后重试 |
| `DIRECTORY_*` | 400/403/404/500 | 目录不存在、非绝对路径、越权或策略为空；见第 7.2 节 |
| `NAS_*` | 400/401/403 | NAS 网关身份、ACL 或路径问题；见第 8.3 节 |
| `MEDIA_FFMPEG_MISSING` | 400/500 | 未找到 FFmpeg；挂载或安装后重试 |
| `MEDIA_PRIVATE_HOST` | 400 | 媒体地址指向私网；默认拒绝，内网部署需显式开启 |
| `MEDIA_DRM_PROTECTED` / `MEDIA_UNSUPPORTED` | 400 | DRM、加密或直播清单不支持 |
| `MEDIA_DUPLICATE` | 409 | 同 URL、同目录存在未结束任务 |
| `MEDIA_TASK_NOT_FOUND` / `MEDIA_TASK_CONFLICT` | 404/409 | 任务不存在或状态不允许；刷新后重试 |
| `MEDIA_NETWORK` / `MEDIA_PARSE` / `MEDIA_LIMIT` | 400/500 | 清单或分片网络、解析、数量/大小超限 |
| `PLUGIN_*` | 400/403/409/429 | 插件清单、引擎、签名、版本或命令问题；见第 10.2 节 |
| `INVALID_TRACKERS` / `INVALID_BLACKLIST` | 400 | Tracker 或黑名单格式非法 |
| `BLOCKED_OPTION` | 400 | 请求包含被禁止的 aria2 选项 |
| `SETTINGS_PERSIST_FAILED` | 500 | 设置写入磁盘失败；检查数据目录权限与空间 |
| `HTTP_ERROR` | 4xx/5xx | 上游或通用 HTTP 失败；结合消息与日志判断 |

错误码会随加法变更增加；客户端应把未知错误码按可读消息展示，不要写死分支。完整接口与响应结构见 OpenAPI 与 [`docs/headless-server.md`](./headless-server.md) 第 3 节。

### 12.3 MDXP 错误码

| 错误码 | 含义 |
| --- | --- |
| `-32700` | JSON 解析失败 |
| `-32600` | 非法请求 |
| `-32601` | 方法不存在；只支持 Yuna 自有方法名 |
| `-32602` | 参数非法 |
| `-32603` | 内部错误 |
| `-32002` | 资源不可用（如任务不存在） |
| `-32003` | 权限拒绝 |
| `-32004` | 限流 |
| `-32005` | 能力不支持 |

### 12.4 CLI 退出码

| 退出码 | 含义 |
| --- | --- |
| 0 | 成功 |
| 2 | 参数或用法错误 |
| 3 | 配置文件错误 |
| 4 | 连接失败、超时或网络错误 |
| 5 | 服务端/API 错误，或批量操作部分失败 |
| 6 | endpoint 安全校验失败（非本机地址） |
| 7 | 下载源或种子文件错误 |
| 130 | 收到中断信号 |

## 13. 排障入口清单

| 入口 | 用途 |
| --- | --- |
| `GET /api/health` | 综合状态、运行时长与引擎可达性 |
| `GET /api/health/live` | 进程存活 |
| `GET /api/health/ready` | 引擎可达且服务未关闭；503 时摘除流量 |
| `GET /api/history/status` | SQLite 驱动、结构版本、降级与损坏恢复状态 |
| `GET /api/plugins/diagnostics` | 插件信任根、签名、完整性与最近日志 |
| `GET /api/nat/diagnostics` / `POST /api/nat/diagnostics/run` | NAT 历史与一次诊断 |
| `GET /api/nat/diagnostics/export` | NAT 诊断 JSON 包 |
| `GET /api/tasks/:gid/inspector` | Tracker、节点、服务器、选项与分片位图 |
| `GET /api/trackers` | Tracker 有效列表、黑名单、健康与同步状态 |
| `GET /api/settings/tuning/recommendation` | 并发、缓存、分配与磁盘建议 |
| `GET /api/audit` | 审计查询（operator/admin） |
| `docker compose ps` / `logs` | 容器状态与日志 |
| 桌面引擎状态徽标 | 引擎诊断与最近错误 |

## 14. 当前能力边界

- 桌面安装包未签名、未公证；生产分发前需要发布方完成签名流程。
- Docker 镜像不包含 FFmpeg；媒体合并需自行提供。
- Headless 未迁移桌面系统通知通道；站内通知不等同于操作系统通知。
- 诊断包导出、日志轮转与指标接口尚未实现（`DC-MIG-098`）。
- API 版本与兼容策略见 [`docs/api-versioning.md`](./api-versioning.md)；升级前先备份，避免跨版本复用数据目录。
- 群晖/fnOS 为部署骨架，真实设备与网关行为仍需实机验证。
- Headless 插件安装只接受服务器本地路径；不提供远程市场、URL 下载或注册表安装。
- 浏览器扩展与插件只支持 Yuna 自有生态；不承诺外部协议或外部插件格式互通。
- 浏览器扩展当前只支持 Chrome、Edge、Firefox；Safari 未接入 Xcode 工程、无商店包，不在本次验收范围，详见 [`resources/safari-web-extension/README.md`](../resources/safari-web-extension/README.md)。

## 15. 相关文档

- 安装、部署、备份、TLS 与版本边界：[`docs/download-center-operations.md`](./download-center-operations.md)
- Headless API、环境变量与安全模型：[`docs/headless-server.md`](./headless-server.md)
- API 版本与弃用策略：[`docs/api-versioning.md`](./api-versioning.md)
- 插件 SDK、打包与签名：[`docs/download-plugins-sdk.md`](./download-plugins-sdk.md)
- 插件市场与信任锚：[`docs/download-plugins-marketplace.md`](./download-plugins-marketplace.md)
- CLI 用法、版本策略与退出码：[`tools/download-cli/README.md`](../tools/download-cli/README.md)
- 安全边界与接受风险：[`docs/download-center-security.md`](./download-center-security.md)
