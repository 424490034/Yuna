# Headless Server / Docker / NAS / Web UI（Phase 2-B）

本阶段目标是在不依赖 Electron 主进程的前提下，提供可运行的下载服务骨架：Express HTTP、健康检查、任务列表/详情/添加/取消、下载目录策略、配置读取，以及无构建依赖的 Web UI。服务直接对接 aria2 JSON-RPC，不使用 mock 数据。

Phase 2-B 补齐任务详情与 BT 文件选择能力；Phase 2-C 增加全局代理、Tracker 列表与已停止任务历史：设置通过 `aria2.changeGlobalOption` 实时生效，并以原子方式持久化到 JSON 文件，服务启动时自动重新应用。

## 1. 现有 Electron 耦合点

以下模块无法直接在纯 Node/Docker 环境中复用：

| 位置 | 耦合点 | 影响 |
| --- | --- | --- |
| `src/main/utils/aria2/Aria2Application.ts` | `electron` 的 `dialog`、`session`，`ipcBroadcast`，全局单例 | 应用生命周期、代理、通知、窗口广播均绑定 Electron |
| `src/main/utils/aria2/core/ConfigManager.ts` | `electron` 的 `app`、`electron-store`、`electron-is` | 配置目录与持久化依赖 Electron 用户数据目录 |
| `src/main/utils/aria2/utils/index.ts` | `app.getPath`、`nativeTheme`、`shell` | 下载目录、日志目录、引擎路径、系统主题 |
| `src/main/utils/aria2/core/EngineClient.ts` | 反向引用 `Aria2Application` | RPC 客户端与全局单例强耦合 |
| `src/main/utils/nodeServer/server/aria2/**` | 直接引用 `Aria2Application.engineClient`、插件、历史存储、通知 | 路由逻辑无法脱离 Electron 进程运行 |
| `src/main/utils/downloadBridge/**` | 原生消息宿主、Electron 窗口与配对 UI | 浏览器扩展桥接不适用于 Headless |

因此本轮没有直接把 Electron handler 搬进 `src/server`，而是先落地可注入的核心契约 `DownloadCore`，再由 `Aria2DownloadCore` 实现。后续可将现有 handler 改为依赖 `DownloadCore`，同时把路径、配置、通知抽成注入接口，逐步共享逻辑。

## 2. 目录结构

```text
src/server/
├── index.ts                     # 启动入口：加载配置、创建核心、监听端口
├── app.ts                       # Express 组装、静态 UI、鉴权与错误处理
├── config.ts                    # 环境变量解析、安全默认值、公开配置
├── logger.ts                    # 轻量日志
├── core/
│   ├── types.ts                 # DownloadCore / ServerConfig / DTO 契约
│   ├── aria2RpcClient.ts        # 基于全局 fetch 的 aria2 JSON-RPC 客户端
│   ├── downloadCore.ts          # 任务列表/添加/取消/引擎信息
│   ├── directoryPolicy.ts       # 目录白名单、真实路径校验
│   ├── optionPolicy.ts          # aria2 选项安全过滤
│   ├── taskMapper.ts            # aria2 原始任务 -> 稳定 DTO
│   ├── taskQuery.ts             # 分页与状态校验
│   ├── fileSelection.ts         # BT 文件序号校验与去重
│   ├── settings.ts              # 代理/Tracker 类型与校验
│   ├── history.ts               # 历史记录类型、合并与持久化接口
│   ├── trackerSync.ts           # 远程 Tracker 列表拉取（10s / 1MB）
│   └── uriPolicy.ts             # 协议白名单与地址校验
├── settings/
│   └── settingsStore.ts         # 设置 JSON 原子读写与权限控制
├── history/
│   └── historyStore.ts          # 历史 JSON 原子读写、条数限制与清理
├── utils/
│   └── atomicFile.ts            # 通用原子文件写入
├── middleware/                  # 鉴权、安全头、错误处理、异步包装
├── routes/                      # health / config / stats / settings / history / tasks
└── web/                         # 无构建依赖 HTML/CSS/JS
```

## 3. API

所有业务接口默认要求访问令牌；健康检查公开。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 服务与 aria2 可达性 |
| GET | `/api/config` | 脱敏配置快照 |
| GET | `/api/stats` | 全局下载/上传速度与任务计数 |
| GET | `/api/settings` | 读取代理与 Tracker 设置 |
| PUT | `/api/settings` | 更新设置，body：`{ proxyUrl?, trackers? }` |
| POST | `/api/trackers/sync` | 从远程地址同步 Tracker，body：`{ url }` |
| GET | `/api/history?offset=0&limit=100` | 已停止任务历史，分页参数与任务列表一致；优先返回持久化记录，aria2 可用时同步最新快照 |
| GET | `/api/tasks?status=all&offset=0&limit=100` | 任务列表，status 支持 `all/active/waiting/stopped` |
| GET | `/api/tasks/:gid` | 单个任务详情，含 BT 字段 |
| POST | `/api/tasks` | 添加任务，body：`{ uris, dir?, out?, options? }` |
| POST | `/api/tasks/pause-all` | 暂停全部活动与等待任务 |
| POST | `/api/tasks/resume-all` | 恢复全部已暂停任务 |
| POST | `/api/tasks/clear-stopped` | 清理全部已停止任务记录 |
| GET | `/api/auth/status` | 公开认证状态，含 TLS 与配对可用性 |
| POST | `/api/auth/pair/request` | 公开申请设备码，body：`{ clientName, deviceId? }` |
| POST | `/api/auth/pair/poll` | 公开轮询设备码，body：`{ requestId }`，令牌只下发一次 |
| GET | `/api/auth/pair/pending` | 操作员读取待审批设备码 |
| POST | `/api/auth/pair/approve` | 操作员批准/拒绝，body：`{ requestId, approve }` |
| GET | `/api/auth/devices` | 操作员读取已配对设备 |
| DELETE | `/api/auth/devices/:id` | 操作员撤销设备令牌 |
| POST | `/mdxp` | MDXP 兼容 JSON-RPC 入口，body 上限 4MiB |
| GET | `/mdxp/events` | MDXP SSE 任务进度与统计事件 |
| POST | `/api/tasks/:gid/select-files` | 选择 BT 任务要下载的文件，body：`{ indexes: number[] }` |
| POST | `/api/tasks/:gid/cancel` | 取消活动/等待任务，或清除已停止任务记录 |
| POST | `/api/tasks/:gid/pause` | 暂停活动或等待任务 |
| POST | `/api/tasks/:gid/resume` | 恢复已暂停任务 |
| DELETE | `/api/tasks/:gid` | 删除活动/等待任务，或清理已停止任务记录 |

鉴权头支持：

```http
Authorization: Bearer <YUNA_AUTH_TOKEN>
```

或：

```http
x-yuna-token: <YUNA_AUTH_TOKEN>
```

示例：

```bash
curl -s http://127.0.0.1:17800/api/health

curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "http://127.0.0.1:17800/api/stats"

curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "http://127.0.0.1:17800/api/tasks?status=all"

curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"uris":["https://example.com/file.zip"]}' \
  http://127.0.0.1:17800/api/tasks
```

### 设备配对、TLS 与 MDXP

设备配对使用一次性设备码，令牌只下发一次：

```bash
# 1. 客户端申请设备码
curl -s -X POST -H "Content-Type: application/json" \
  -d '{"clientName":"nas-cli"}' \
  http://127.0.0.1:17800/api/auth/pair/request

# 2. 操作员在 Web 控制台批准，或调用 API
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"requestId":"<requestId>","approve":true}' \
  http://127.0.0.1:17800/api/auth/pair/approve

# 3. 客户端领取令牌
curl -s -X POST -H "Content-Type: application/json" \
  -d '{"requestId":"<requestId>"}' \
  http://127.0.0.1:17800/api/auth/pair/poll
```

设备令牌与操作员令牌都支持 `Authorization: Bearer` 或 `x-yuna-token`。设备管理接口只接受操作员令牌。设备令牌以 SHA-256 摘要持久化到 `YUNA_DEVICE_TOKENS_FILE`，文件权限尽力收紧为 `0600`。

启用内置 TLS：

```bash
YUNA_TLS_CERT_FILE=./certs/server.crt \
YUNA_TLS_KEY_FILE=./certs/server.key \
pnpm server:start
```

证书与私钥必须同时配置，且私钥不得提交。需要反向代理时保持 `YUNA_TRUST_PROXY` 为空；仅在可信代理链下配置 `loopback` 或精确 IP 列表。

MDXP 兼容接口：

- `POST /mdxp` 支持 `yuna/initialize`、`system/ping`、`download/add`、`task/list`、`task/get`、`task/pause`、`task/resume`、`task/cancel`、`task/remove`、`stats/get`、`engine/status`。
- `task/cancel` 对活动/等待/暂停任务返回 `{ ok, taskId, cancelled, previousStatus }` 回执，并清理历史记录；已停止任务只清理记录。
- `GET /mdxp/events` 使用 SSE 推送 `$/task/progress`、`$/task/completed`、`$/task/error`、`$/task/cancelled`、`$/stats`；服务优雅关闭时主动结束全部事件流。
- 远程 CLI 使用设备令牌访问；本机回环仍可免密。

```bash
# 远程 CLI 配对并写入本地配置
node tools/download-cli/bin/yuna-download.js pair --remote --host nas.local --port 17800

# 后续命令默认走 MDXP
node tools/download-cli/bin/yuna-download.js list --remote --host nas.local --port 17800
```

### 远程浏览器扩展安全桥

远程扩展默认关闭。启用后必须提供公开的 WSS 地址，并建议同时配置 TLS：

```bash
YUNA_REMOTE_EXTENSION_ENABLED=1 \
YUNA_REMOTE_EXTENSION_PUBLIC_URL=wss://nas.example.com \
YUNA_BRIDGE_DATA_DIR=/config/bridge \
pnpm server:start
```

操作员先创建一次性配对码：

```bash
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/bridge/pairing/code
```

扩展输入该配对码后完成 SPAKE2 配对，配对码不会通过网络发送。之后扩展使用 `credentialId + mutualKey` 挑战响应重连，业务帧使用 AES-256-GCM 严格序号信封。服务端路由：

- `GET /bridge/discovery`
- `POST /bridge/nonce`
- `WS /bridge/pair?nonce=...`
- `WS /bridge/v1`
- `GET /api/bridge/status`
- `GET /api/bridge/credentials`
- `DELETE /api/bridge/credentials/:id`

启用远程桥前必须确保反向代理保留 `Host`、`Origin`、`Upgrade`、`Connection`、`Sec-WebSocket-Protocol`，且不要把 `X-Forwarded-*` 当作可信来源。

### BT 任务详情与文件选择

`GET /api/tasks/:gid` 返回 `{ task }`，其中 BT 任务会额外携带以下可选字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `infoHash` | `string` | BT 信息哈希 |
| `bittorrentName` | `string` | 种子名称，对应 aria2 `bittorrent.info.name` |
| `numSeeders` | `number` | 种子数 |
| `seeder` | `boolean` | 当前任务是否为做种者 |
| `verifiedLength` | `number` | 已校验长度（字节） |
| `verifyIntegrityPending` | `boolean` | 是否正在等待完整性校验 |

`POST /api/tasks/:gid/select-files` 用于 BT/Magnet 任务选择要下载的文件。`indexes` 为 aria2 文件序号（从 1 开始），服务端会校验为正整数、去重后通过 `aria2.changeOption` 的 `select-file` 下发，单次最多 10000 项；空数组、0、负数、非整数均返回 400，任务不存在返回 404。

```bash
# 查询任务详情
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "http://127.0.0.1:17800/api/tasks/0123456789abcdef"

# 仅下载第 1、3 个文件
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"indexes":[1,3]}' \
  http://127.0.0.1:17800/api/tasks/0123456789abcdef/select-files
```

### 代理、Tracker 与历史记录

`GET /api/settings` 返回 `{ settings: { proxyUrl, trackers } }`。`PUT /api/settings` 支持只提交需要修改的字段：

- `proxyUrl`：空字符串表示不使用代理；非空时仅允许 `http://`、`https://`、`socks5://`、`socks5h://`。
- `trackers`：仅允许 `udp://`、`http://`、`https://`，自动去空、去重，最多 1000 条，拒绝控制字符与换行。

服务端校验通过后调用 `aria2.changeGlobalOption` 下发 `{ "all-proxy": proxyUrl, "bt-tracker": trackers.join(",") }`，aria2 应用成功后才写入设置文件；aria2 不可用时返回 502 且不会持久化。设置文件采用“临时文件 + rename”的原子写入方式，文件不存在时返回 `{ proxyUrl: "", trackers: [] }`，JSON 损坏时回退默认值，POSIX 平台尽力将权限收紧为 `0600`。服务启动时若设置文件存在，会自动读取并重新应用；应用失败只记录日志，不阻止服务启动。

`POST /api/trackers/sync` 仅接受 `http/https` 源地址，请求超时 10 秒、响应上限 1MB，按换行或逗号解析后去重校验，再走与 `PUT /api/settings` 相同的应用与持久化流程。网络失败或非 2xx 返回 502，源地址非法、响应超限或没有有效条目返回 400。

`GET /api/history` 返回已停止任务，支持 `offset`/`limit`，默认 `offset=0`、`limit=100`（受 `YUNA_MAX_TASK_QUERY` 限制）。服务启动后按 `YUNA_HISTORY_POLL_MS` 周期采集 aria2 `tellStopped`，与历史文件按 GID 合并并保留首次采集时间；aria2 不可用时接口回退到历史文件，重启或清理 aria2 记录后仍可查看。历史文件默认写入 `$YUNA_DATA_DIR/server-history.json`，采用原子写入、POSIX 权限收紧为 `0600`，超过 `YUNA_MAX_HISTORY` 时保留最新记录。调用 `POST /api/tasks/clear-stopped` 或删除已停止任务时，会同步清理对应历史。

```bash
# 读取设置
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/settings

# 设置代理并替换 Tracker
curl -s -X PUT -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"proxyUrl":"socks5://127.0.0.1:1080","trackers":["udp://tracker.example:6969/announce"]}' \
  http://127.0.0.1:17800/api/settings

# 从远程列表同步 Tracker
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com/trackers.txt"}' \
  http://127.0.0.1:17800/api/trackers/sync

# 历史记录分页
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "http://127.0.0.1:17800/api/history?offset=0&limit=50"
```

## 4. 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `YUNA_SERVER_HOST` | `127.0.0.1` | 监听地址；非回环地址必须设置令牌 |
| `YUNA_SERVER_PORT` | `17800` | 服务端口 |
| `YUNA_AUTH_TOKEN` | 空 | 操作员令牌；非本机绑定时缺少会自动生成文件令牌 |
| `YUNA_OPERATOR_TOKEN_FILE` | `$YUNA_DATA_DIR/operator-token` | 操作员令牌持久化文件 |
| `YUNA_DEVICE_TOKENS_FILE` | `$YUNA_DATA_DIR/device-tokens.json` | 设备令牌摘要文件 |
| `YUNA_TLS_CERT_FILE` | 空 | TLS 证书；与私钥必须同时配置 |
| `YUNA_TLS_KEY_FILE` | 空 | TLS 私钥；与证书必须同时配置 |
| `YUNA_TRUST_PROXY` | `false` | 可信代理，支持 `loopback` 或逗号分隔 IP |
| `YUNA_REQUIRE_AUTH` | 空 | 设为 `1` 时本机回环也强制操作员令牌 |
| YUNA_REMOTE_EXTENSION_ENABLED | alse | 是否启用远程浏览器扩展 WSS 安全桥 |
| YUNA_REMOTE_EXTENSION_PUBLIC_URL | 空 | 公开 ws/wss 地址；启用远程桥时必填 |
| YUNA_BRIDGE_DATA_DIR | $YUNA_DATA_DIR/bridge | 远程桥实例与凭据目录 |
| `YUNA_DOWNLOAD_DIR` | `./downloads` | 默认下载目录 |
| `YUNA_ALLOWED_DIRS` | 默认目录 | 允许写入的目录白名单，逗号分隔 |
| `YUNA_ARIA2_RPC_URL` | `http://127.0.0.1:6800/jsonrpc` | aria2 JSON-RPC 地址 |
| `YUNA_ARIA2_SECRET` | 空 | aria2 RPC 密钥 |
| `YUNA_ARIA2_TIMEOUT_MS` | `5000` | RPC 超时 |
| `YUNA_MAX_TASKS_PER_ADD` | `50` | 单次添加任务上限 |
| `YUNA_MAX_TASK_QUERY` | `200` | 单次查询上限 |
| `YUNA_ALLOW_URL_SCHEMES` | `http,https,ftp,magnet` | 允许的下载协议 |
| `YUNA_DATA_DIR` | `./data` | 数据目录 |
| `YUNA_SETTINGS_FILE` | `$YUNA_DATA_DIR/server-settings.json` | 代理/Tracker 设置文件路径 |
| `YUNA_HISTORY_FILE` | `$YUNA_DATA_DIR/server-history.json` | 已停止任务历史文件路径 |
| `YUNA_MAX_HISTORY` | `1000` | 历史最大保留条数 |
| `YUNA_HISTORY_POLL_MS` | `10000` | 历史采集间隔（毫秒） |
| `YUNA_WEB_DIR` | 自动探测 | Web UI 静态目录 |

Web UI 支持全局速度/任务计数、添加任务、单任务与全局暂停/恢复、删除与清理记录；所有操作按钮在请求期间保持禁用并显示处理中状态。

## 5. 安全模型

- 默认只绑定 `127.0.0.1`，本机可免密；绑定 `0.0.0.0` 时缺少环境令牌会自动生成 `operator-token` 文件，避免无鉴权暴露。
- 操作员令牌与设备令牌都使用 SHA-256 摘要后常量时间比较，支持 Bearer 与 `x-yuna-token`。
- 设备配对令牌只下发一次，默认 5 分钟过期；设备管理只接受操作员令牌。
- 内置 TLS 仅在证书与私钥同时配置时启用，启动时校验私钥/证书匹配；不提供忽略证书错误开关。
- 下载目录必须为绝对路径，并位于白名单内；创建目录后再次用 `realpath` 校验，阻止符号链接逃逸。
- aria2 选项过滤：禁止 `on-*`（命令执行钩子）、`rpc-*`、`input-file`、`save-session`、`log`、`dir`、`out`、`dht-file-path*` 等。
- 地址仅允许配置的协议，拒绝控制字符与畸形 magnet。
- Web UI 设置 CSP、`X-Frame-Options: DENY`、`nosniff`，API 响应 `Cache-Control: no-store`。

## 6. 运行与测试

```bash
# 1. 类型检查（独立编译单元）
pnpm exec tsgo --noEmit -p src/server/tsconfig.json

# 2. 编译到 dist-server
pnpm exec tsc -p src/server/tsconfig.build.json

# 3. 启动服务（默认本机 17800，需要本机已有 aria2 RPC）
node dist-server/server/index.js

# 4. 定向测试
pnpm exec jest src/server --runInBand

# 5. 定向 lint
pnpm exec eslint "src/server/**/*.ts" "src/server/web/*.js"
```

Docker：

```bash
cp .env.example .env
# 修改 .env 中的 ARIA2_SECRET 与 YUNA_AUTH_TOKEN
docker compose up --build
```

打开 `http://<NAS_IP>:17800`，输入 `YUNA_AUTH_TOKEN` 后即可查看与添加任务。

## 7. NAS 部署骨架

- 端口：仅暴露 `17800`；aria2 的 `6800` 只在 compose 内部网络使用。
- 卷：`./downloads` 映射下载目录，`./data/aria2` 保存 aria2 会话文件，`./data/server` 保存代理/Tracker 设置与下载历史。
- 架构：ARM64/x86_64 均可使用 `node:24-bookworm-slim`，aria2 由 Debian 包提供。
- 反向代理：如需 HTTPS，在 NAS 网关或反向代理中终止 TLS，并把 `17800` 作为上游。
- 权限：容器内以 root 运行以便写入挂载目录；如 NAS 需要指定 UID/GID，可在 compose 中增加 `user: "1000:1000"` 并调整目录权限。

## 8. 已知阻塞与下一阶段

1. **现有 handler 仍依赖 Electron 单例**：`Aria2Application`、`ConfigManager`、`EngineClient` 需要先抽出 `RuntimePaths`、`SettingsStore`、`NoticeSink` 接口，才能让 Electron handler 与 Headless 共用。
2. **BT/Magnet 全链路未完全迁移**：Phase 2-B 已支持任务详情中的 BT 字段与 `select-file` 文件选择；磁力元数据预取、BT 输出冲突预留、历史库与插件钩子仍待后续阶段迁移。
3. **下载完成通知、SQLite 历史库与 NAT 诊断**仍绑定桌面端；Headless 历史已改为 JSON 持久化，但尚未迁移到 SQLite，也不包含完整下载元数据。
4. **多用户/权限模型**未实现：当前为单操作员令牌 + 多设备令牌、单租户。
5. **TLS**：已支持内置 HTTPS；反向代理仍可用于 WebSocket/大流量卸载，二者不要同时终止。
6. **MDXP**：已实现任务管理兼容子集，尚未覆盖媒体提取、目录枚举、任务 reveal 等桌面专属能力。

下一阶段建议顺序：先抽出配置与路径接口 → 让现有 handler 依赖 `DownloadCore` → 迁移 BT/Magnet 元数据与 SQLite 历史 → 增加 NAT 诊断、多用户令牌与 MDXP 媒体能力。
