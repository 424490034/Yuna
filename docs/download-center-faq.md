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
| 直链预检显示未知或提示同名文件冲突 | [第 13 节](#13-直链预检与同名文件冲突) |
| 键盘操作、焦点、主题或减少动效异常 | [第 17 节](#17-可访问性与主题) |
| 任务很多时列表卡顿或检查器加载慢 | [第 18 节](#18-大任务量列表与检查器性能) |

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
- Linux 桌面集成：在「扩展集成」页可安装/卸载用户级桌面入口、应用图标、`yuna://`/`magnet:` 协议与原生主机清单；只写入 `~/.local/share` 与 `~/.config` 下的用户目录，不会覆盖其他应用文件。AppImage 运行时会把当前 AppImage 路径写入桌面入口，普通 Linux 安装包则使用当前可执行文件。卸载不会删除已下载文件；若桌面环境未自动刷新，重新登录后新入口才会显示。
- 当前安装包未配置代码签名，Windows SmartScreen 与 macOS Gatekeeper 可能提示风险；这是安装包边界，不是下载任务错误。

首次使用检查：

1. 打开下载中心，确认引擎状态正常。
2. 在设置中确认下载目录存在且可写。
3. 添加一个 HTTP 直链或磁力链接，确认任务进入等待或下载状态。
4. 各执行一次暂停、恢复、删除，确认界面与状态一致。
5. 在 Dashboard 活动日历点击日期或按 Enter/Space，核对当天统计与任务定位；当天无任务时应显示空态。
6. 打开任务检查器的活动页，确认活动图可用滚轮/触控板缩放、拖拽平移，双击图表或点击“重置缩放”可回到 100%；空数据时应显示空态而不是残留曲线。

首次启动会先弹出独立的“下载中心设置”窗口，完成免责声明与语言选择后关闭并进入主窗口；已完成引导的实例重复启动不再弹出。语言选项来自全局语言资源，选择立即生效，重启后保持；某项翻译缺失时回退到该语言的原生名称。若拒绝或直接关闭引导窗口，应用仍会进入主窗口，下载中心保留原有内嵌引导作为兼容入口。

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
| 容器内 `Cannot find module` | 依赖清单与构建上下文不一致 | 重新构建镜像；执行 `pnpm run server:build && pnpm run check:headless-runtime` 核对依赖清单、运行时锁文件与 `Dockerfile` |

### 1.4 安装包校验与卸载残留

```bash
# 配置、NSIS 脚本与运行时接线（只读）
pnpm run verify:desktop-package

# 安装后/卸载后探测（未提供路径的项显示 SKIP）
pnpm run verify:desktop-install -- --expect probe
```

| 现象 | 检查 | 处理 |
| --- | --- | --- |
| `yuna:`/`magnet:` 无法唤起 | `verify:desktop-install` 的 Windows 系统/当前用户协议、macOS `Info.plist`、Linux `.desktop` 检查 | 重新安装覆盖开发环境当前用户协议；macOS/Linux 检查桌面集成是否启用 |
| `.torrent` 不在“打开方式”中 | Windows 检查 `.torrent` OpenWithProgids；macOS 检查 `CFBundleDocumentTypes`；Linux 检查 MimeType | 重新安装；仍缺失时保留 `verify:desktop-package` 失败项作为缺陷 |
| 卸载后仍有注册表、LaunchAgents 或 `.desktop` | 卸载后运行 `--expect removed`，并提供 `--app-dir` | 记录残留键或文件；不要手写“已清理”结论 |
| 第二次启动没有聚焦原窗口 | 运行 `verify:desktop-package` 的 `runtime-single-instance`/`runtime-second-instance` | 属于主进程接线缺失，需回到打包配置修复 |
| 系统提示未签名 | `--require-signature` 会把未签名视为失败 | 当前安装包未签名；生产分发前需完成签名与公证 |

`SKIP` 表示当前环境无法验证该项，不等同于通过。干净系统安装、唤起、托盘/自启与卸载残留仍需按[`docs/download-center-operations.md`](./download-center-operations.md) 的 2.5.1 人工清单执行并保存结果。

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
| 代理不可用或绕行 | `proxyUrl`、`proxyUsername`、`proxyPasswordConfigured` 与代理日志 | 修正代理地址；确认代理支持目标协议并补全认证；密码不回传，留空表示保留 |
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

### 3.1 代理模式与失败排查

先确认部署形态：桌面端支持 HTTP/HTTPS 与 SOCKS5（SOCKS5 由本地 HTTP 桥接承载），Headless 仅支持 HTTP/HTTPS。

| 现象 | 说明 | 处理 |
| --- | --- | --- |
| 设置页提示 `PROXY_UNSUPPORTED` | aria2 1.36 不能直接使用 SOCKS5/SOCKS5H；Headless 无本地桥接 | Headless 改用 HTTP/HTTPS 代理；桌面端选择 SOCKS5 并保存 |
| 导入系统代理提示未检测到 | 系统未启用代理，或 PAC 无法解析为固定代理 | 改为手动填写固定 HTTP/HTTPS/SOCKS5 代理，或关闭代理使用直连 |
| 保存代理后被回退 | 代理端口不可达、认证失败或引擎拒绝 | 查看设置页“代理失败 / 恢复建议”，修正后重新保存并重试失败任务 |
| 部分站点仍走代理 | no-proxy 未命中 | 在绕过列表填写精确域名、`.example.com`、IP 或 CIDR，逗号或换行分隔 |
| HTTPS 下载报 `unable to get local issuer certificate` | aria2 使用 OpenSSL，未配置 CA 证书链；系统证书库不一定可用 | 桌面端使用随包 `ca-bundle.crt`；容器检查 `ARIA2_CA_CERTIFICATE`；外部 aria2 启动参数增加 `--ca-certificate` |

边界说明：

- aria2 原生只接受 `--all-proxy` 的 HTTP/HTTPS 代理；SOCKS5 在桌面端由本地桥接转换为 HTTP 代理，Headless 不提供桥接。
- aria2 不读取 PAC。桌面端“导入系统代理”只使用系统或 Electron 已解析出的固定代理；PAC 无法解析时会明确提示并回退直连。
- 代理认证拆分为 `all-proxy-user` 与 `all-proxy-passwd`；日志、校验错误与失败原因会脱敏，不输出明文凭据。
- 绕过列表只接受域名、可选前导点的后缀域名、IPv4/IPv6 或 CIDR；协议、路径、通配符与越界网段会被拒绝。
- 代理下发失败不会覆盖旧设置；可修正代理后重新保存，或在设置中关闭代理改用直连，再重试失败任务。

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

### 4.1 如何跳过文件、为什么没有逐文件优先级？

- 文件选择/跳过使用 aria2 `select-file`：只下载选中文件，未选中文件不会创建落盘数据；已经下载后再改为跳过不会删除既有文件。
- 文件序号从 1 开始，必须真实存在；越界返回 `FILE_INDEX_OUT_OF_RANGE`，非 BT 任务返回 `BT_FILE_SELECTION_NOT_BT`，完成/错误等状态调整选择返回 `BT_FILE_SELECTION_STATUS_UNSUPPORTED`。
- aria2 不支持逐文件优先级，本项目不会伪造该能力。Headless `select-files` 仅接受 `priority: "normal"`，其他值返回 `BT_FILE_PRIORITY_UNSUPPORTED`；桌面端文件页只展示选择/跳过与状态。
- 完成后可在桌面任务操作或 `POST /api/tasks/:gid/verification` 重新校验；失败不会删除文件，修复缺失或损坏文件后再次发起即可重试。`GET /api/tasks/:gid/verification` 返回最近一次持久化结果，未选中文件缺失按跳过处理，不计入缺失。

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

### 7.4 企业登录与证书

- **OIDC 回调提示证书错误**：确认 `YUNA_OIDC_CA` / `YUNA_OIDC_CA_FILE` 包含 IdP 使用的完整私有 CA 链；`OIDC_TLS_CERT_ERROR` 表示链校验失败，`OIDC_TLS_HOSTNAME_MISMATCH` 表示证书域名与 issuer 主机不一致。
- **LDAPS 连接失败但网络可达**：先用 `openssl s_client -connect ldap.example.com:636 -CAfile private-ca.pem` 验证链；服务端会返回 `LDAP_TLS_CERT_ERROR` 或 `LDAP_TLS_HOSTNAME_MISMATCH`，不会静默忽略证书。
- **`private_key_jwt` 启动失败**：`YUNA_OIDC_PRIVATE_KEY_FILE` 与 `YUNA_OIDC_PRIVATE_KEY` 只能配置一个，私钥必须可解析；IdP 侧需登记对应公钥与 `kid`。
- **mTLS 启动失败**：客户端证书与私钥必须同时配置且匹配；错误信息只引用配置项名称，不会输出证书或私钥内容。
- **刷新失败被强制退出**：`POST /api/auth/refresh` 在刷新令牌失效时会撤销旧会话并清除 Cookie，需要重新登录；登出时会尽力调用 IdP 撤销端点，未配置撤销端点时仅撤销本地会话。
- **SCIM/实时目录同步**：当前版本不实现，`GET /api/auth/providers` 返回 `scim: false`、`directorySync: false`，`GET /api/auth/capabilities` 给出原因；分组变更在下次登录时重新解析。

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

`GET /api/media/ffmpeg` 还会返回 `verification`：配置 `YUNA_FFMPEG_SHA256` 或发布元数据后为 `verified`/`failed`，未配置摘要或签名时明确为 `unverified`，不会声称已校验。失败时请重新获取摘要一致的二进制并重启服务；桌面端安装会在校验失败后回滚转换内核。macOS 若提示隔离属性或信任评估未通过，需要用户在“系统设置 → 隐私与安全性”中确认，服务不会伪造成功。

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

### 8.5 关闭或重启后任务、历史与通知

- `docker compose down`、`kill -TERM`、`Ctrl+C` 都会触发同一套优雅关闭；重复发送信号不会重复清理。
- 关闭前会完成最后一次历史采集，并把待恢复终态记录 `fsync` 到 `terminal-finalize-journal.jsonl`；重启后活动与传输统计不会翻倍。
- 媒体任务中 `queued`、`downloading`、`merging` 会在重启后自动重新排队，旧输出先删除，分片重新下载；`completed`、`failed`、`cancelled` 不会自动恢复。
- 用户手动暂停的媒体任务会保持 `paused`，需要在 `/api/media/:id/resume` 或 Web UI 手动恢复。
- 恢复失败的任务会显示明确错误（如 `media-network`、`media-ffmpeg`）；查看 `docker compose logs --tail=200 server` 中的“媒体任务恢复”与“终态 journal”日志。
- 关闭超过 8 秒时会强制终止已登记的 FFmpeg 子进程并退出；若仍看到遗留进程，检查容器编排是否使用了 `docker kill` 或宿主 signal 透传。

## 9. 通知问题

### 9.1 桌面端

- 桌面端使用系统通知通道；没有弹出时先在“设置 > 通用”的“系统通知状态”中查看支持状态、授权状态、最近一次展示失败原因与最近一次未弹出原因，并点击“重新检查”刷新。
- 授权状态由平台能力决定：macOS 提供授权状态时显示真实结果，Windows/Linux 未提供查询接口时显示“未知”并按安全降级处理；状态查询失败只影响状态展示，不会阻断站内通知写入或系统通知主流程。
- 通知被静默或分类关闭时，记录仍可能存在但不计入未读；在通知设置中检查完成、失败、系统、插件分类与静默时段。
- 静默时段支持跨午夜（如 `23:00 - 07:00`），开始等于结束视为未配置。静默期间仍写入站内通知，只跳过系统弹窗，并记录“静默时段内跳过系统弹窗”的最近原因。
- 当前不会读取系统级勿扰/专注模式开关；需要免打扰时请使用应用内静默时段。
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

Headless 支持四类安装来源，同一请求只能提供其一：`sourcePath`（服务器本地目录、`.zip`、`.yunaext`）、`url`、上传包与已配置注册表。`url` 仅允许 `http/https`、拒绝凭据与私网地址、最多 5 次重定向、单包 32 MiB；上传只接受基础文件名与 `.zip`/`.yunaext`。Docker 部署时，`sourcePath` 必须是容器内可读路径；把插件放到已挂载的 `./data/server` 下再安装。完整请求示例见 [`docs/headless-server.md`](./headless-server.md) 第 10.5 节。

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
- 设置 `YUNA_LOG_FILE` 后写入文件日志并按 `YUNA_LOG_MAX_BYTES` / `YUNA_LOG_MAX_FILES` 轮转；未设置时只写控制台。
- `GET /api/diagnostics` 以附件返回诊断包，含版本、运行时长、健康、脱敏配置摘要、日志尾部与指标快照；日志尾部会再次脱敏。
- `GET /api/metrics` 返回稳定的 JSON 指标快照，不是 Prometheus 文本格式。
- 其他诊断入口：`/api/health`、`/api/history/status`、`/api/plugins/diagnostics`、`/api/nat/diagnostics/export`。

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
curl -fsS -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -o yuna-diag/diagnostics.json "$YUNA_URL/api/diagnostics"
curl -fsS -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "$YUNA_URL/api/metrics" > yuna-diag/metrics.json

tar -czf yuna-diag.tar.gz yuna-diag
```

- `GET /api/diagnostics` 与 `GET /api/metrics` 需要 operator/admin 权限。
- 外发前人工检查：移除令牌、Cookie、代理凭据、内网地址、域名与 NAT 诊断中的本地网络信息。
- `docker compose config` 会展开 `.env` 中的密钥，默认不要放进外发压缩包。
- Docker 默认未设置 `YUNA_LOG_FILE`，日志由 Docker 日志驱动收集；长期运行应在 Compose 或宿主机配置日志大小上限，或设置 `YUNA_LOG_FILE` 启用服务端轮转。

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
| `OIDC_REFRESH_TOKEN_MISSING` | 401 | 会话没有刷新令牌；重新登录 |
| `OIDC_REFRESH_INVALID` | 401 | 刷新响应缺少主体或令牌无效；重新登录 |
| `REFRESH_UNSUPPORTED` | 400 | 当前会话不是 OIDC；无需刷新 |
| `OIDC_TLS_CERT_ERROR` / `OIDC_TLS_HOSTNAME_MISMATCH` | 502 | OIDC 服务端证书链或域名校验失败；检查私有 CA 与 issuer |
| `OIDC_TLS_CLIENT_CERT_ERROR` | 502 | mTLS 客户端证书被 IdP 拒绝；检查证书、私钥与 IdP 信任配置 |
| `LDAP_TLS_CERT_ERROR` / `LDAP_TLS_HOSTNAME_MISMATCH` | 502 | LDAP 证书链或域名校验失败；检查 CA 与 LDAP URL |
| `LDAP_TLS_CLIENT_CERT_ERROR` | 502 | LDAP mTLS 客户端证书未通过服务端校验 |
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
| `FILE_INDEX_OUT_OF_RANGE` | 400 | 选择的文件序号超出任务文件数量；刷新文件列表后重试 |
| `BT_FILE_SELECTION_NOT_BT` | 400 | 非 BT 任务不支持文件选择 |
| `BT_FILE_PRIORITY_UNSUPPORTED` | 400 | aria2 不支持逐文件优先级；仅使用选择/跳过 |
| `BT_FILE_SELECTION_STATUS_UNSUPPORTED` | 409 | 当前任务状态不支持调整文件选择 |
| `TASK_VERIFICATION_NOT_FOUND` | 404 | 尚无持久化校验结果；先发起重新校验 |
| `DIRECTORY_*` | 400/403/404/500 | 目录不存在、非绝对路径、越权或策略为空；见第 7.2 节 |
| `NAS_*` | 400/401/403 | NAS 网关身份、ACL 或路径问题；见第 8.3 节 |
| `MEDIA_FFMPEG_MISSING` | 400/500 | 未找到 FFmpeg；挂载或安装后重试 |
| `MEDIA_PRIVATE_HOST` | 400 | 媒体地址指向私网；默认拒绝，内网部署需显式开启 |
| `MEDIA_DRM_PROTECTED` / `MEDIA_UNSUPPORTED` | 400 | DRM、加密或直播清单不支持 |
| `MEDIA_DUPLICATE` | 409 | 同 URL、同目录存在未结束任务 |
| `MEDIA_TASK_NOT_FOUND` / `MEDIA_TASK_CONFLICT` | 404/409 | 任务不存在或状态不允许；刷新后重试 |
| `MEDIA_NETWORK` / `MEDIA_PARSE` / `MEDIA_LIMIT` | 400/500 | 清单或分片网络、解析、数量/大小超限 |
| `PLUGIN_*` | 400/403/409/429 | 插件清单、引擎、签名、版本或命令问题；见第 10.2 节 |
| `attestationRequired` / `attestationInvalid` | 配对帧 | 服务端已启用 attestation 但扩展未签名或签名/密钥不匹配；升级扩展并核对受信密钥 |
| `attestationExpired` / `attestationReplayed` | 配对帧 | nonce 过期、时间窗超限或重放；重新申请 nonce 后配对 |
| `attestationRateLimited` | 配对帧 | 同一来源 attestation 失败过多；等待锁定结束再试 |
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

### 12.5 CLI 常见问题

- 远程提交 `.torrent`：`yuna-download add ./file.torrent --remote --host <host> --port 17800`。CLI 读取文件后以 base64 通过 MDXP `download/add` 提交；超过服务端 MDXP JSON 体积上限时会被拒绝，应改用 Headless 二进制种子上传通道。
- 查看待批准配对：`yuna-download pair pending --remote ... --token <operator-token>`。该命令调用 Headless `/api/auth/pair/pending`，必须使用操作员令牌或管理员会话；普通设备令牌会返回 401/403。
- 批准或拒绝配对：`yuna-download pair approve <requestId> ...`、`yuna-download pair deny <requestId> ...`。批准后客户端仍需轮询配对接口获取令牌，令牌只返回一次。
- 认证失败：CLI 输出 `error [UNAUTHORIZED]` 或服务端返回的 `error [CODE]`，退出码为 5；检查 token 来源、角色权限与 Headless 配对是否启用。
- 一键安装：`yuna-download install` 只打印探测到的 shell 与安全步骤，`--apply` 才执行 `pnpm link --global` 或 `npm link --global`。命令不覆盖 `PATH`；全局目录不在 `PATH` 时按输出提示仅追加当前会话。

### 12.6 浏览器扩展桥认证失败

- 扩展与桌面端必须同时使用 `yuna-download-bridge.v2`。旧扩展连接新桌面端会收到 `403 legacy-protocol-rejected`；升级桌面端后请重新加载扩展，协议不会回退到明文令牌。
- 扩展提示 `authentication-failed`、`credentials-rejected` 或 `origin-rejected` 时，先删除扩展中的旧配对记录，在桌面端重新生成配对码并完成一次配对；不要手工复制或修改令牌。
- 扩展提示 `rekey-required` 时会自动重连并重新握手，换钥过程不需要用户操作；若持续失败，检查桌面端桥接端口是否被其他进程占用。
- 扩展提示 `client-revoked` 表示桌面端已撤销该客户端，需要在桌面端重新配对；撤销后的旧连接不会收到任何明文通知帧。
- 扩展提示 `origin-rejected` 时核对 `Origin` 是否与扩展 ID 绑定：Chrome/Edge 为 32 位 `[a-p]`，Firefox 为 `moz-extension://<标准 UUID>`，扩展 ID 也必须使用同一 UUID，不能使用清单 ID。
- 扩展提示 `extension-rejected` 说明扩展 ID 不在受信列表或来源与 ID 不一致。桌面端可用 `YUNA_DOWNLOAD_BRIDGE_ALLOWED_EXTENSION_IDS` 显式登记受信 ID（逗号或分号分隔）；未配置时使用原生主机清单与已配对客户端。Firefox 清单 ID 不能与来源 UUID 直接匹配；未配置 UUID 时回退到 UUID 格式、来源绑定与人工确认，配置 UUID 后严格匹配。
- Firefox 扩展能完成配对但状态一直停在“已配对，连接中”时，检查扩展清单的 `content_security_policy.extension_pages` 是否允许 `connect-src` 访问 `ws://127.0.0.1:*` 与远程 `ws(s)://`。打包产物已内置该规则，二次改包时必须保留。
- 配对卡片会展示来源扩展 ID、`Origin` 与客户端 `User-Agent`；批准前请核对。旧客户端缺少扩展 ID、安装标识或来源时会被拒绝，升级或重新加装扩展后重新配对。
- 远程 Firefox 扩展使用来源 UUID 作为配对身份；旧版本提交清单别名会在配对阶段收到 `protocolViolation`，请升级扩展并重新配对。
- 抓包只应看到握手份额、随机 nonce 与 MBP1 密文；若看到 `auth { token }` 明文，说明仍在运行旧版本，应立即升级，不要继续使用。
- 协议细节见 [`docs/download-center-bridge-protocol.md`](./download-center-bridge-protocol.md)。

## 13. 直链预检与同名文件冲突

桌面端新建任务的链接页会在提交前对 HTTP/HTTPS 直链做轻量预检：

- 优先发送 `HEAD`；服务器不支持、返回错误或超时时，回退带 `Range: bytes=0-0` 的 `GET`，只读取响应头并立即释放响应体，不会下载完整文件。
- 展示 `Content-Length`、`Content-Type`、`Content-Disposition` 文件名与重定向后的最终 URL；用户可以在面板中修改最终文件名。
- 预检复用下载地址安全策略：只允许 HTTP/HTTPS，拒绝携带凭据、私网/回环地址与过多重定向，并设置请求超时。
- 预检失败、超时、被安全策略拦截或服务器未返回相关响应头时，只标注“未知/预检不可用”，不阻断任务添加；提交后以任务实际元数据为准。
- 目标目录已有同名文件时，面板会显示冲突路径与自动改名建议，可选择自动改名、覆盖或跳过。自动改名使用 `名称 (1).扩展名` 形式；覆盖会在创建任务时启用覆盖并关闭自动改名。
- 同名冲突预览只针对位于现有目录白名单（常用目录与当前下载目录）内的目标目录；最终文件名只保留单层名称，路径分隔符与越界路径会被拒绝。

Headless Web UI 不提供该预检面板；通过 API/CLI 添加任务仍按服务端目录白名单与任务冲突策略处理。

### 13.1 新建任务独立窗口与高级字段

桌面端新建任务已从下载中心内的 Modal 升级为独立窗口：

- 独立窗口默认尺寸随屏幕自适应（宽度 `min(680px, 100vw - 32px)`、高度 `min(640px, 100vh - 96px)`），并限制最小 `420px × 420px`、最大不超过当前屏幕可用区域；窗口可拖动与缩放，关闭只隐藏新建任务窗口，不影响下载中心。
- 重复触发“新建任务”时复用同一窗口并置顶，不会创建第二个窗口；通过重试、外部协议或种子入口再次打开时会携带新数据重新初始化表单。
- 高级选项中的自定义请求头和附加链接改为按行编辑：可逐行新增、删除；请求头需符合 `名称: 值` 格式；附加链接逐行复用下载源解析，非法行会在输入行下方就地标红并给出原因。
- 链接输入仍支持多行、cURL 与 JSON 容器解析，逐行诊断面板保留修正入口；直链预检、同名冲突处理、重复检测、提交 loading 与错误提示行为不变。
- Web 端或旧入口仍使用原有 Modal 形态，行为与桌面端独立窗口共用同一套表单与提交流程。
- 当前自动化测试覆盖窗口参数、重复打开、结构化行增删/校验、URL 行内错误与提交计划回归；当前环境未启动 Electron 实机，窗口尺寸、父子层级与明暗主题视觉仍需在桌面端补验。

## 14. 菜单、命令面板与快捷键

桌面端与 Web 端共用统一命令目录，命令包含标识、名称、说明、默认快捷键、启用条件与作用域：

- 桌面 Electron 菜单按命令目录生成「文件」「任务」「视图」菜单；任务相关项只在选中任务且状态满足时启用。
- 按 `Ctrl/Cmd+K` 打开可搜索命令面板；输入命令名称或说明即可过滤，灰色项表示当前上下文不可用。
- 按 `Ctrl/Cmd+/` 打开快捷键帮助；同一目录也可从「视图」菜单或下载页工具栏进入。
- 在「设置 > 键盘快捷键」中点击快捷键后按下新组合即可重绑；冲突组合会被拒绝并提示占用的命令。支持单条清除、单条恢复默认与全部恢复默认，修改会持久化并同步到原生菜单。
- 默认快捷键覆盖新建下载、打开种子、下载中心、设置、检查器、全选、侧边栏、命令面板、快捷键帮助，以及暂停、恢复、重试、复制链接、移除任务与移除任务并删除文件；重新做种、停止做种与打开任务目录默认不绑定，可在设置中自行配置。
- 下载列表原有行为保持不变：方向键移动焦点，`Delete` 移除任务记录，`Shift+Delete` 移除任务与文件，`Ctrl/Cmd+C` 复制链接。`Delete`/`Shift+Delete`、`Ctrl/Cmd+C`、`Ctrl/Cmd+A` 仅在下载页且焦点不在输入框或对话框时生效；原生菜单仅为文件与命令入口注册加速键，任务与切换类快捷键统一由渲染层处理，避免重复触发与输入框误触。

当前批次已用 Jest 覆盖命令目录、过滤与启用态、快捷键冲突与持久化、菜单模板映射和关键快捷键触发；真实 Electron 窗口的原生菜单展示、系统菜单加速键与 macOS 菜单栏尚未在本批次实机核对，发布前需在 Windows/macOS 桌面端补验。

## 15. 排障入口清单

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

## 16. 当前能力边界

- 桌面安装包未签名、未公证；生产分发前需要发布方完成签名流程。
- Docker 镜像不包含 FFmpeg；媒体合并需自行提供。
- Headless 未迁移桌面系统通知通道；站内通知不等同于操作系统通知。
- 桌面端未读取系统级勿扰/专注模式；免打扰请使用应用内跨午夜静默时段。
- 诊断包导出、文件日志轮转与 `/api/metrics` 已实现；指标为 JSON，非 Prometheus 文本格式（`DC-MIG-098`）。
- Docker 镜像在 `/app/legal/` 生成 npm SBOM、许可证清单，以及基于 `dpkg-query` 的系统包 SBOM（覆盖基础镜像 `apt` 系统包与 aria2）；系统包许可证结论为 `NOASSERTION`。桌面 Electron 与随包二进制仍无独立 SPDX 条目，详见 [`docs/download-center-release.md`](./download-center-release.md) 的 SBOM 覆盖矩阵。
- API 版本与兼容策略见 [`docs/api-versioning.md`](./api-versioning.md)；升级前先备份，避免跨版本复用数据目录。
- 群晖/fnOS 为部署骨架，真实设备与网关行为仍需实机验证。
- Headless 插件安装支持服务器本地路径、URL、上传包与已配置注册表；URL/注册表仍受协议、私网、大小、重定向与签名策略约束。
- 浏览器扩展与插件只支持 Yuna 自有生态；不承诺外部协议或外部插件格式互通。
- 浏览器扩展当前只支持 Chrome、Edge、Firefox；Safari 未接入 Xcode 工程、无商店包，不在本次验收范围，详见 [`resources/safari-web-extension/README.md`](../resources/safari-web-extension/README.md)。
- 任务检查器活动图的缩放、平移、重置与限幅已通过 Jest 覆盖；Electron 桌面端明暗主题下的实机视觉核对尚未执行，交付前仍需在真实窗口中确认对比度、刻度与空态间距。
- 本地扩展桥的 v2 握手、MBP1 信封与扩展客户端已完成代码与自动化测试；真实桌面端配合 Chrome/Edge/Firefox 扩展的实机配对、提交、换钥与撤销联调尚未执行，发布前需补一次完整实机验收。

### 16.1 桌面国际化与语言资源

- 支持语言由 `src/shared/download/locales.ts` 的全局清单派生，设置页与引导共用；切换后立即生效，并写入 `localStorage` 的 `download-center-language`。
- 资源基准为 `messages.zh-CN.ts`，英文资源由基准键派生；新增 key 必须同时能被中英文解析。缺失资源按“英文 → 中文 → key”回退，`getMissingMessageKeys` 可查询缺失项。
- 日期、时间、字节单位、相对时间与复数分别由 `formatLocalizedDate`、`formatLocalizedTime`、`formatLocalizedDateTime`、`formatLocalizedBytes`、`formatLocalizedRelativeTime`、`formatLocalizedPlural` 输出，使用当前界面语言而不是系统语言。
- 伪语言：在开发者工具执行 `localStorage.setItem('download-center-language', 'en-XA')` 后刷新即可启用拉长文案，用于检查截断与溢出；恢复时删除该键或改回 `zh-CN`/`en`。
- 提交前运行 `pnpm run i18n:check` 校验中英 key 一致、占位符、重复键、伪语言与可发现硬编码；运行 `pnpm run i18n:usage` 更新 `docs/i18n-usage-report.md`。
- 边界：AddTaskDialog、通知、插件等并行改动模块未纳入本轮硬编码清理；历史未引用 key 需按使用报告人工复核后再删除。

## 17. 可访问性与主题

Headless Web UI 支持键盘、主题与减少动效偏好，相关实现位于 `src/server/web`：

- 顶部「跳到主要内容」链接在获得键盘焦点后显示；按 `Tab`/`Shift+Tab` 按页面顺序移动，主内容区带 `tabindex="-1"`，可用于跳过顶部工具栏。
- 标签页支持 `ArrowLeft`/`ArrowRight`/`Home`/`End` 切换，焦点跟随当前标签；仅活动标签进入 Tab 序列，标签与面板通过 `aria-controls`/`aria-labelledby` 关联。
- 打开弹窗后焦点进入弹窗并可循环，焦点移到弹窗外会被拉回；`Esc` 关闭弹窗，关闭后焦点回到触发按钮。任务表格外层滚动区域可聚焦，表头声明列语义，进度条使用 `progressbar` 与 `aria-valuenow`/`aria-valuetext`。
- 响应式：720px/480px 断点下导航改为网格或换行，工具栏、批量栏与分页按钮纵向铺排；任务表格保留原生列语义并在滚动区域内横向平移；弹窗限制在动态视口内，内容区独立滚动，底部操作按钮可换行。
- 触屏：窄屏与 `pointer: coarse` 环境下按钮、输入框、选择器与复选框标签的最小触摸目标为 44px；任务表格首列选择框由标签包裹以扩大可点击范围。
- 顶部「主题」选择器支持「跟随系统」「浅色」「深色」，选择写入当前浏览器的 `localStorage`（键名 `yuna.headless.theme`），不写入服务端配置。跟随系统时使用 `prefers-color-scheme`，系统切换后无需刷新。
- 键盘焦点使用 `:focus-visible` 焦点环；高对比度使用 `prefers-contrast: more`，强制颜色模式使用 `forced-colors: active`；`prefers-reduced-motion: reduce` 下动画与过渡缩短为近乎静止。
- 若页面主题与系统不一致：先确认顶部主题选择为「跟随系统」，再检查浏览器或操作系统深浅色设置；若用鼠标点击看不到焦点环，这是 `:focus-visible` 的预期行为，改用键盘操作即可看到。
- 边界：当前仅完成自动化结构、键盘、主题偏好与移动端样式测试，未在真实手机视口、真实触屏、屏幕阅读器、Lighthouse 或 axe 中实测；发布验收前仍需补一次实机移动端、无障碍与对比度检查。

## 18. 大任务量列表与检查器性能

桌面任务列表使用固定行高虚拟化，只挂载当前可视区域与少量预渲染行：

- 1 万任务时首屏通常挂载约 20 行，不会同时创建 1 万行 DOM；滚动、方向键、筛选、深链定位与检查器焦点仍按完整任务列表计算。
- 滚动到焦点任务时仅调整最小滚动偏移，使目标行完整可见；焦点任务已在视口内时不会强制跳回顶部。
- 选择、全选与批量操作作用于当前筛选结果，不因虚拟窗口外的行未挂载而丢失；滚出后再滚回，已勾选状态保持不变。
- 如果滚动仍卡顿，先确认是否同时开启了大量类型/状态筛选、搜索长关键词或频繁刷新任务；这类操作会遍历完整任务集，属于预期成本。

任务检查器的长列表按以下规则增量渲染：

- 文件页首屏渲染 100 个文件，点击「更多」每次追加 100 个；类型筛选变化时回到首屏。全选、反选、保存与跳过统计仍覆盖完整筛选结果。
- 节点页首屏渲染 100 个节点，点击「更多」每次追加 100 个；顶部节点数与上下行速度汇总按全部节点计算。
- 千级 Peer 时节点地理查询只取排序后的前 50 个 IP，避免一次发起过多查询；未查询到的节点地区显示为占位。

需要回归性能时运行：

```bash
pnpm run bench:download-center -- --tasks 10000 --files 10 --peers 1000 \
  --iterations 5 --max-p95-ms 250 --max-write-ms 30000 \
  --max-desktop-ms 100 --strict
```

输出包含服务端查询、虚拟窗口计算、滚动定位、筛选排序与检查器切片指标；`--strict` 超阈值时进程退出码为 1。桌面纯计算只能说明算法没有退化，真实渲染与交互仍需在桌面端用 1 万任务和千级 Peer 实机核对。当前自动化已覆盖虚拟窗口、滚动定位、选择保持、空态/少数据与检查器上限；当前环境未执行桌面实机大规模场景，backlog 中该项保持 `[ ]`。

## 19. 相关文档

- 安装、部署、备份、TLS 与版本边界：[`docs/download-center-operations.md`](./download-center-operations.md)
- Headless API、环境变量与安全模型：[`docs/headless-server.md`](./headless-server.md)
- API 版本与弃用策略：[`docs/api-versioning.md`](./api-versioning.md)
- 插件 SDK、打包与签名：[`docs/download-plugins-sdk.md`](./download-plugins-sdk.md)
- 插件市场与信任锚：[`docs/download-plugins-marketplace.md`](./download-plugins-marketplace.md)
- CLI 用法、版本策略与退出码：[`tools/download-cli/README.md`](../tools/download-cli/README.md)
- 安全边界与接受风险：[`docs/download-center-security.md`](./download-center-security.md)
- 本地扩展桥安全协议：[`docs/download-center-bridge-protocol.md`](./download-center-bridge-protocol.md)
