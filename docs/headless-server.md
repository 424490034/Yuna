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
│   ├── downloadCore.ts          # 任务列表/添加/取消/批量操作/引擎信息
│   ├── payload.ts               # torrent/metalink base64 校验与体积限制
│   ├── btDuplicate.ts           # 复用桌面纯逻辑做 BT infoHash 去重
│   ├── torrentAdd.ts            # 种子解析、输出冲突与添加、内存种子缓存
│   ├── metalinkAdd.ts           # Metalink 校验与添加
│   ├── taskActions.ts           # 批量暂停/恢复/删除/移动/重加/停止做种/删除文件
│   ├── directoryPolicy.ts       # 目录白名单、真实路径校验
│   ├── optionPolicy.ts          # aria2 选项安全过滤
│   ├── taskMapper.ts            # aria2 原始任务 -> 稳定 DTO
│   ├── taskQuery.ts             # 分页与状态校验
│   ├── fileSelection.ts         # BT 文件序号校验与去重
│   ├── settings.ts              # 代理/Tracker 类型与校验
│   ├── history.ts               # 历史记录类型、合并与持久化接口
│   ├── trackerSync.ts           # 远程 Tracker 列表拉取（10s / 1MB）
│   ├── uriPolicy.ts             # 协议白名单与地址校验
│   ├── nat/                     # NAT 状态/诊断/映射刷新（注入 settings/engine/persist/remap）
│   ├── geoip/                   # GeoIP 数据库加载、按 IP 查询、更新与缺失/损坏回退
│   └── speedLimit/              # 全局/双档/日程/turtle 限速与 aria2 changeGlobalOption 下发
├── settings/
│   └── settingsStore.ts         # 设置 JSON 原子读写与权限控制
├── history/
│   ├── historyStore.ts          # JSON + SQLite 混合存储、迁移与降级
│   ├── sqliteDriver.ts          # better-sqlite3 / node:sqlite 驱动适配
│   ├── sqliteStore.ts           # 任务终态、活动、传输统计 SQLite 查询
│   ├── query.ts                 # 历史/通知查询参数归一化
│   └── types.ts                 # 历史与通知查询契约
├── notice/
│   ├── policy.ts                # 通知开关、静默与任务通知内容构建
│   ├── noticeSink.ts            # 通知 sink，隔离写入失败
│   ├── sqliteNotificationRepository.ts # 通知表、去重台账与已读
│   └── text.ts                  # 文案截断
├── auth/
│   ├── principal.ts             # operator/user/device 身份与来源
│   ├── roles.ts                 # 角色与权限矩阵
│   ├── config.ts                # OIDC/LDAP/会话/审计/归属配置
│   ├── runtime.ts               # 认证运行时装配与登录会话签发
│   ├── session/                 # 会话存储、Cookie、OIDC 登录状态
│   ├── oidc/                    # 发现、JWKS、ID Token 校验、授权码 + PKCE
│   ├── ldap/                    # LDAPv3 BER、过滤器、simple bind/search
│   ├── userStore.ts             # 用户、角色固定与禁用状态
│   ├── ownership.ts             # 任务 GID 归属注册表
│   └── audit.ts                 # 审计写入、脱敏与分页查询
├── utils/
│   └── atomicFile.ts            # 通用原子文件写入
├── middleware/                  # 鉴权、角色校验、安全头、错误处理、异步包装
├── routes/                      # health / config / stats / settings / history / notifications / tasks / auth / users / audit / nat / geoip / speedLimit
└── web/                         # 无构建依赖 HTML/CSS/JS
```

## 3. API

所有业务接口默认要求访问令牌；健康检查公开。

机器可读契约见 [`docs/openapi/headless-server.yaml`](./openapi/headless-server.yaml)。修改接口后需执行 `pnpm run docs:openapi:check` 校验 OpenAPI 3.1 结构、operationId 唯一性、路径参数、responses 与本地 `$ref`。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 服务与 aria2 可达性，含 `live`、`ready` |
| GET | `/api/health/live` | 存活探针，进程存活即返回 200 |
| GET | `/api/health/ready` | 就绪探针，引擎可达且未关闭返回 200，否则 503 |
| GET | `/api/config` | 脱敏配置快照 |
| GET | `/api/stats` | 全局下载/上传速度与任务计数 |
| GET | `/api/settings` | 读取代理、Tracker、NAT、GeoIP、限速与通知偏好 |
| PUT | `/api/settings` | 更新设置，body：`{ proxyUrl?, trackers?, nat?, geoip?, speedLimit?, notifications? }` |
| POST | `/api/trackers/sync` | 从远程地址同步 Tracker，body：`{ url }` |
| GET | `/api/nat/status` | NAT 设置、引擎端口、映射状态与能力声明 |
| GET | `/api/nat/diagnostics` | NAT 诊断快照，含最近 20 条历史 |
| POST | `/api/nat/diagnostics/run` | 执行一次 NAT 诊断（STUN/端口可达性/类型分类） |
| GET | `/api/nat/diagnostics/export` | 导出 NAT 诊断 JSON 包 |
| POST | `/api/nat/remap` | 触发端口映射刷新并返回最新映射状态 |
| GET | `/api/geoip/status` | GeoIP 数据库状态、体积、条目数与本地路径 |
| POST | `/api/geoip/lookup` | 按 `{ ip }` 或 `{ ips }` 查询国家代码，二选一，`ips` 最多 200 条 |
| POST | `/api/geoip/reload` | 重新加载本地 GeoIP 数据库 |
| POST | `/api/geoip/update` | 下载并更新 GeoIP 数据库，失败时保留旧库 |
| GET | `/api/speed-limit` | 当前限速状态、生效档位与生效原因 |
| PUT | `/api/speed-limit` | 更新档位/日程/视频应用/自适应补丁，body 与桌面限速 patch 同构 |
| POST | `/api/speed-limit/turtle` | 设置低速模式，body：`{ turtle }`，支持 `off/on/auto` |
| POST | `/api/speed-limit/apply` | 强制重新下发当前生效限速 |
| POST | `/api/speed-limit/recompute` | 重算限速，档位变化时下发 aria2 |
| GET | `/api/history?offset=0&limit=100&status=all&from=&to=` | 已停止任务历史；`status` 支持 `all/complete/error/removed`，`from`/`to` 为毫秒时间戳（含起点、不含终点），返回 `{ tasks, total, offset, limit, status, from, to, degraded }` |
| GET | `/api/history/status` | SQLite 驱动、迁移、降级原因、数据库路径、`schemaVersion`、`schemaState`、`quarantineFile` 与 `recovered` |
| GET | `/api/history/activity?days=30` | 最近 N 天活动快照，含提交、完成与恢复完成数 |
| GET | `/api/history/transfer?from=&to=&days=` | 累计与区间传输字节；未提供 `from/to` 时按 `days` 取最近区间 |
| GET | `/api/notifications?offset=0&limit=50&unread=&silence=&category=&from=&to=&since=` | 通知分页；`silence` 支持 `exclude/include/only`，`since` 用于增量拉取 |
| GET | `/api/notifications/unread-count?includeSilent=1` | 未读通知数量 |
| GET | `/api/notifications/events?since=` | 通知 SSE 事件流，推送 `notification`、`unread`、`status` |
| POST | `/api/notifications/:id/read` | 标记单条通知已读 |
| POST | `/api/notifications/read-all?includeSilent=1` | 标记全部通知已读 |
| DELETE | `/api/notifications/:id` | 删除单条通知 |
| DELETE | `/api/notifications?includeSilent=1` | 清空通知 |
| GET | `/api/tasks?status=all&offset=0&limit=100` | 任务分页列表，status 支持 `all/active/waiting/stopped`，返回 `{ tasks, total, query }` |
| GET | `/api/tasks/events?status=all&offset=0&limit=100` | 任务 SSE 事件流，推送 `tasks` 分页快照 |
| GET | `/api/tasks/:gid` | 单个任务详情，含 BT 字段 |
| POST | `/api/tasks` | 添加任务，body：`{ uris?, torrent?, metalink?, dir?, out?, options?, duplicatePolicy? }`，三种来源互斥（torrent 可附带 uris 作为补充地址） |
| POST | `/api/tasks/batch/pause` | 批量暂停，body：`{ gids }` |
| POST | `/api/tasks/batch/resume` | 批量恢复，body：`{ gids }` |
| POST | `/api/tasks/batch/remove` | 批量删除任务记录，body：`{ gids }` |
| POST | `/api/tasks/batch/move` | 批量移动等待队列，body：`{ gids, direction }`，direction 支持 `up/down/top/bottom` |
| POST | `/api/tasks/batch/re-add` | 批量重新添加，body：`{ gids, mode, overwrite? }`，mode 支持 `retry/redownload/reseed` |
| POST | `/api/tasks/batch/stop-seeding` | 批量停止做种，body：`{ gids }` |
| POST | `/api/tasks/batch/delete-files` | 批量删除任务及本地文件，body：`{ gids, deleteFiles? }`，默认删除文件 |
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
| GET | `/api/auth/providers` | 公开身份提供方可用性（OIDC/LDAP/会话/设备） |
| POST | `/api/auth/operator/login` | 操作员令牌换取 HttpOnly 会话 Cookie，body：`{ token }` |
| GET | `/api/auth/session` | 当前身份（操作员令牌、设备令牌或会话） |
| GET | `/api/auth/oidc/login?returnTo=/tasks` | 跳转 OIDC 授权，内置 state/nonce/PKCE |
| GET | `/api/auth/oidc/callback` | OIDC 回调，校验后签发会话 Cookie |
| POST | `/api/auth/ldap/login` | LDAP 登录，body：`{ username, password }` |
| POST | `/api/auth/logout` | 撤销当前会话并清除 Cookie，返回可选 OIDC 登出地址 |
| GET | `/api/auth/sessions` | 列出本人会话；操作员/管理员可查看全部 |
| DELETE | `/api/auth/sessions/:id` | 撤销本人或指定会话 |
| GET | `/api/users` | 操作员/管理员分页查询用户 |
| GET | `/api/users/:id` | 用户详情 |
| POST | `/api/users/:id/roles` | 变更角色，body：`{ roles }` |
| POST | `/api/users/:id/disable` | 禁用用户并吊销其全部会话 |
| POST | `/api/users/:id/enable` | 启用用户 |
| GET | `/api/audit` | 审计分页查询，支持 `action/outcome/principalId/from/to` |
| POST | `/mdxp` | Yuna 自有 MDXP JSON-RPC 入口，body 上限 4MiB |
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

### 多用户认证（OIDC / LDAP）

身份模型包含三类 principal：`operator`（操作员令牌或本机回环）、`device`（设备配对令牌）、`user`（OIDC/LDAP 会话）。设备令牌仅具备下载/媒体写入与自身任务访问能力，不能修改设置、安装插件、管理用户或审批配对；配对令牌不能换取会话，会话 Cookie 也不能调用配对审批接口。

**OIDC 授权码 + PKCE**

1. `GET /api/auth/oidc/login` 读取发现文档，生成一次性 `state`、`nonce` 与 `code_verifier`，跳转授权端点（`code_challenge_method=S256`）。
2. `GET /api/auth/oidc/callback` 消费 `state`，以 `authorization_code` 交换令牌（配置客户端密钥时使用 `client_secret_post`）。
3. 校验 ID Token 签名与声明：仅接受 `RS256/ES256/PS256`，按 JWKS 的 `kid` 取公钥，校验 `iss/aud/exp/iat/nbf/nonce`，多受众时校验 `azp`；签名失败、算法为 `none`、未知 `kid` 一律拒绝。
4. 可选 `userinfo` 补全用户名/展示名/邮箱；`sub` 不一致则拒绝。
5. 写入用户表并签发服务端会话，Cookie 固定 `HttpOnly`、`Path=/`、`SameSite`（默认 `Lax`），HTTPS 下按配置追加 `Secure`。
6. 登出同时撤销服务端会话；配置 `end_session_endpoint` 时返回 OIDC 登出地址。

OIDC 未配置完整（缺少 issuer/clientId/redirectUri）时自动关闭，不影响操作员令牌与设备令牌登录。

**LDAP simple bind + search**

- 使用 `node:net` / `node:tls` 实现的 LDAPv3 最小客户端，支持 `ldap://`（可 `StartTLS`）与 `ldaps://`，不引入第三方库。
- 可选服务账号绑定后按 `YUNA_LDAP_USER_FILTER`（默认 `(uid={{username}})`) 搜索用户，再以用户 DN + 密码重新绑定完成校验；用户名会按 RFC4515 转义。
- 展示名/邮箱/分组分别由 `cn`/`mail`/`memberOf`（可配置）映射；绑定失败统一返回 `LDAP 凭据无效`，不向客户端暴露服务端诊断信息。
- 所有请求带超时，连接错误、超时与结果码（49/32/50 等）映射为脱敏错误；LDAP 未配置时关闭。

**角色与权限矩阵**

| 能力 | operator | admin | downloader | viewer |
| --- | --- | --- | --- | --- |
| 查看本人任务/历史/通知 | 是 | 是 | 是 | 是 |
| 跨用户查看任务/历史/通知 | 是 | 是 | 否 | 否 |
| 添加/暂停/删除本人任务 | 是 | 是 | 是 | 否 |
| 全局暂停/恢复/清空已停止 | 是 | 是 | 否 | 否 |
| 用户列表/角色变更/禁用 | 是 | 是 | 否 | 否 |
| 审计查询 | 是 | 是 | 否 | 否 |
| 会话管理（任意用户） | 是 | 是 | 否 | 否 |

分组到角色的映射由 `YUNA_AUTH_OPERATOR_GROUPS`、`YUNA_AUTH_ADMIN_GROUPS`、`YUNA_AUTH_DOWNLOADER_GROUPS`、`YUNA_AUTH_VIEWER_GROUPS` 提供，均未命中时使用 `viewer`。管理员手工设置的角色优先于分组映射（`rolesManaged`）；仅操作员可授予或管理操作员角色。

**归属与审计**

- 通过 API 新建任务时写入 `task-ownership.json`（`gid -> ownerId/tenantId`）；任务列表、详情、批量操作、历史与通知均按归属过滤，operator/admin 可跨用户。
- 历史中未知 GID（特性上线前产生的任务、外部直接向 aria2 添加的任务）按操作员归属处理，非特权用户不可见，避免跨租户泄露。
- 历史活动/传输等全局聚合仅对 operator/admin 开放。
- 登录成功/失败、登出、权限拒绝、会话撤销、用户角色/禁用/启用与审计查询写入 `audit.jsonl`；密码、令牌、密钥、Cookie 等字段递归脱敏，支持分页与条件过滤。

启用内置 TLS：

```bash
YUNA_TLS_CERT_FILE=./certs/server.crt \
YUNA_TLS_KEY_FILE=./certs/server.key \
pnpm server:start
```

证书与私钥必须同时配置，且私钥不得提交。需要反向代理时保持 `YUNA_TRUST_PROXY` 为空；仅在可信代理链下配置 `loopback` 或精确 IP 列表。

MDXP 接口（Yuna 自有协议）：

- `POST /mdxp` 支持 `yuna/initialize`、`system/ping`、`download/add`、`task/list`、`task/get`、`task/pause`、`task/resume`、`task/remove`、`stats/get`、`engine/status`。
- `yuna/initialize` 是固定握手方法，不提供其他生态的初始化别名；未知方法返回 JSON-RPC `-32601`。
- `GET /mdxp/events` 使用 SSE 推送 `$/task/progress`、`$/task/completed`、`$/task/error`、`$/stats`。
- 远程 CLI 使用设备令牌访问；本机回环仍可免密。该协议只用于 Yuna Headless 客户端，不承诺兼容其他下载器的客户端或服务端。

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
| `metadataReady` | `boolean` | 磁力/BT 元数据是否已就绪，依据 `bittorrent.info.name` 是否存在 |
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

### 种子、Metalink、磁力与批量操作

`POST /api/tasks` 支持三种互斥来源：

- `uris`：HTTP/FTP/Magnet 等地址列表，每个地址创建独立任务。
- `torrent`：种子文件 base64；可同时携带 `uris` 作为补充下载地址。
- `metalink`：Metalink 文件 base64。

`torrent` / `metalink` 支持可选的 `data:...;base64,` 前缀。服务端会做严格 base64 校验、空值检查和解码后体积限制（当前 64 KiB）；非法输入返回 400，超限返回 413。由于 Express 全局 JSON 体积上限为 100KB，解码后更大的种子需要后续引入专用上传通道。

种子任务会解析 `infoHash`，并对活动、等待、已停止任务做去重检查；`duplicatePolicy` 支持 `reuse`（默认）、`create-copy`、`use-existing`：

- 相同 info hash 仍在活动/等待/暂停状态：返回 409 `BT_DUPLICATE_CONFLICT`。
- `reuse` 且同目录、同文件选择：直接返回已有任务 GID，响应 `reused: true`。
- 同目录已有同名输出文件或 `.aria2` 控制文件：返回 409 `BT_OUTPUT_CONFLICT`；`create-copy` 会生成 `name (copy N)` 目录。

种子添加成功后会写入进程内存种子缓存（最多 200 条，不持久化），供 `batch/re-add` 在重启前复用。磁力链接继续走 `addUri`；当磁力链接包含可解析的 v1 info hash 时同样执行去重。Headless 不虚构元数据事件：客户端轮询 `GET /api/tasks/:gid`，以 `metadataReady` 变为 `true`（或 `bittorrentName` 出现）作为元数据就绪信号，并自行控制超时。

批量接口统一返回逐项结果：

```json
{
  "results": [{ "gid": "0123456789abcdef", "success": true, "error": "" }],
  "totalCount": 1,
  "successCount": 1,
  "failedCount": 0
}
```

- `batch/move` 仅作用于等待队列，返回 `{ moved, unchanged, failed }`，非等待任务标记为 `not-waiting`。
- `batch/re-add` 支持 `retry`（失败/已移除）、`redownload`（完成/失败）、`reseed`（已完成 BT）；有种子缓存时按种子重建，否则回退到任务 URI 与文件 URI。`redownload` 在目标文件已存在且未显式传 `overwrite: true` 时拒绝。
- `batch/stop-seeding` 仅对活动任务执行 `forcePause`，非活动任务逐项失败。
- `batch/delete-files` 默认同时删除本地文件（`deleteFiles: false` 时仅移除任务记录）。删除前会校验任务目录位于 `YUNA_ALLOWED_DIRS` 白名单内；仅删除任务目录内部的普通文件，`..` 逃逸、目录外绝对路径和目录本身都会被跳过，并尽力清理空的父目录。Headless 使用永久删除，不接入系统回收站。

```bash
# 添加种子
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"torrent\":\"$(base64 -w0 demo.torrent)\",\"dir\":\"/downloads\"}" \
  http://127.0.0.1:17800/api/tasks

# 批量移动到底部
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"gids":["0123456789abcdef"],"direction":"bottom"}' \
  http://127.0.0.1:17800/api/tasks/batch/move

# 删除任务与文件
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"gids":["0123456789abcdef"],"deleteFiles":true}' \
  http://127.0.0.1:17800/api/tasks/batch/delete-files
```

### 代理、Tracker 与历史记录

`GET /api/settings` 返回 `{ settings: { proxyUrl, trackers } }`。`PUT /api/settings` 支持只提交需要修改的字段：

- `proxyUrl`：空字符串表示不使用代理；非空时仅允许 `http://`、`https://`、`socks5://`、`socks5h://`。
- `trackers`：仅允许 `udp://`、`http://`、`https://`，自动去空、去重，最多 1000 条，拒绝控制字符与换行。

服务端校验通过后调用 `aria2.changeGlobalOption` 下发 `{ "all-proxy": proxyUrl, "bt-tracker": trackers.join(",") }`，aria2 应用成功后才写入设置文件；aria2 不可用时返回 502 且不会持久化。设置文件采用“临时文件 + rename”的原子写入方式，文件不存在时返回 `{ proxyUrl: "", trackers: [] }`，JSON 损坏时回退默认值，POSIX 平台尽力将权限收紧为 `0600`。服务启动时若设置文件存在，会自动读取并重新应用；应用失败只记录日志，不阻止服务启动。

`POST /api/trackers/sync` 仅接受 `http/https` 源地址，请求超时 10 秒、响应上限 1MB，按换行或逗号解析后去重校验，再走与 `PUT /api/settings` 相同的应用与持久化流程。网络失败或非 2xx 返回 502，源地址非法、响应超限或没有有效条目返回 400。

`GET /api/history` 返回已停止任务，支持 `offset`/`limit`、`status` 与 `from`/`to` 时间范围；`limit` 受 `YUNA_MAX_TASK_QUERY` 限制。服务启动后按 `YUNA_HISTORY_POLL_MS` 周期采集 aria2 `tellStopped`，与持久化记录按 GID 合并并保留首次采集时间，aria2 不可用时直接返回持久化记录。

接口读取 SQLite 快照，aria2 新产生的已停止任务会在下一轮采集（默认 10 秒）后可见。历史库以 SQLite 为主、JSON 为镜像与兜底：

- 数据库默认写入 `$YUNA_DATA_DIR/server-history.db`（可由 `YUNA_HISTORY_DB_FILE` 覆盖），JSON 历史仍写入 `YUNA_HISTORY_FILE`，采用原子写入并保留 `YUNA_MAX_HISTORY` 条。首次启动会从 JSON 幂等迁移到 SQLite，迁移标记写入 `headless_migration`，不会重复导入或补发旧通知。
- SQLite 表包含任务终态 `headless_task`、终态事件 `headless_task_occurrence`、活动事件与元数据 `headless_task_activity_event`/`headless_activity_meta`、传输统计 `headless_transfer_totals`/`headless_transfer_bucket`，以及通知 `headless_notification` 与去重台账 `headless_notification_occurrence`。
- 驱动优先使用 `better-sqlite3`；ABI 不匹配或模块不可用时自动回退 Node 内置 `node:sqlite`。两者都不可用时记录告警并降级到 JSON 读写，`/api/history/status` 返回 `degraded: true` 与具体原因，下载主流程不受影响。
- 历史查询按 `recordedAt` 倒序分页；`from` 为包含边界、`to` 为不包含边界。活动接口按自然日聚合，传输接口按 15 分钟分桶累加完成任务的 `completedLength`。
- SQLite 使用 `schema_version` 表记录结构版本，当前支持版本为 `1`。结构版本高于服务支持版本时拒绝写库并降级到 JSON，`/api/history/status` 返回 `schemaState: "newer"`；不会自动降级数据库。
- 数据库损坏（`SQLITE_CORRUPT`、`database disk image is malformed`、`file is not a database` 等）时，会把主库与 WAL/SHM 一并重命名为 `<db>.corrupt-<时间戳>`，随后新建空库并从 JSON 历史重新迁移；状态返回 `recovered: true` 与 `quarantineFile`。手动重建执行 `pnpm run server:history:rebuild -- --data-dir <数据目录>`。

离线备份与恢复：

```bash
pnpm run server:backup -- --out /config/backups/yuna-backup.tar.gz
pnpm run server:backup:inspect -- /config/backups/yuna-backup.tar.gz
pnpm run server:restore -- /config/backups/yuna-backup.tar.gz
pnpm run server:restore -- /config/backups/yuna-backup.tar.gz --yes
```

归档包含 `manifest.json` 与 `payload/`，逐文件记录 SHA-256；默认导出设置、历史、通知、媒体、插件、NAT、GeoIP 与 NAS 目录配置，默认排除认证状态、插件 secrets、桥接凭据、审计日志与下载文件。恢复默认只输出计划，`--yes` 才写入；恢复后需要重启服务。

通知在任务进入 `complete`/`error` 终态时生成，幂等键为 `task:<gid>:<category>`；重复采集不会重复写入。通知默认不展示 `silent` 记录（`silence=exclude`），可通过 `silence=include/only` 查询。`YUNA_NOTICE_*` 提供初始默认值，Web UI 的持久化偏好会覆盖启用、完成、失败与静默开关；分类关闭时不写入新通知，静默记录保留但不计入未读数。通知写入异常只记录日志，不阻断下载主流程。通知 SSE 复用现有事件流帧格式，按 1 秒轮询通知表增量推送。

调用 `POST /api/tasks/clear-stopped` 或删除已停止任务时，会同步清理对应历史任务；通知与终态事件去重台账独立保留。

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

# 历史记录分页与状态过滤
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "http://127.0.0.1:17800/api/history?offset=0&limit=50&status=complete"

# 活动与传输统计
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "http://127.0.0.1:17800/api/history/activity?days=7"
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "http://127.0.0.1:17800/api/history/transfer?days=1"

# 通知分页、未读数与已读
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "http://127.0.0.1:17800/api/notifications?limit=20&unread=1"
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "http://127.0.0.1:17800/api/notifications/unread-count"
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/notifications/1/read
```

### NAT / GeoIP / 限速

NAT、GeoIP 与限速模块已抽离到 `src/server/core/{nat,geoip,speedLimit}`，路由分别由 `createNatRouter`、`createGeoIpRouter`、`createSpeedLimitRouter` 导出。三者只依赖注入接口，不引用 Electron、`Aria2Application` 或 nodeServer 单例；服务装配层挂载到 `/api` 后即可使用上表接口。

```bash
# NAT 状态与一次诊断
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/nat/status
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/nat/diagnostics/run

# 刷新端口映射
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/nat/remap

# GeoIP 查询与更新
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"ips":["8.8.8.8","1.1.1.1"]}' \
  http://127.0.0.1:17800/api/geoip/lookup
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/geoip/update

# 限速：切换到低速档并强制下发
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"turtle":"on"}' \
  http://127.0.0.1:17800/api/speed-limit/turtle
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/speed-limit/apply
```

注入契约：

- NAT：`getSettings`、`getEngine`、`getMappingStatus`、`remap`、可选 `persist`/`initialState`/`probeStun`/`checkPort`；持久化可直接复用桌面 `NatDiagnosticsStore`。
- GeoIP：`dbPath`、`getSettings`、可选 `updateSettings`/`download`；解析、下载与数据源解析复用桌面纯逻辑。
- 限速：`getSettings`、`saveSettings`、`rpc.changeGlobalOption`、`isEngineReady`，可选 `isVideoAppRunning`/`now`/`tickMs`；双档、日程、`turtle` 与自适应语义直接复用桌面 `SpeedLimitController`。

`PUT /api/speed-limit` 的 body 支持 `{ base?, alt?, turtle?, auto? }`；`auto` 支持 `schedule`（`enabled/from/to/days`）、`videoApp`（`enabled/processNames`）与 `adaptive`（`enabled/linkDown/linkUp/headroomPercent`）。非法字段返回 `400 INVALID_SPEED_LIMIT`。

## 4. 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `YUNA_SERVER_HOST` | `127.0.0.1` | 监听地址；非回环地址必须设置令牌 |
| `YUNA_SERVER_PORT` | `17800` | 服务端口 |
| `YUNA_AUTH_TOKEN` | 空 | 操作员令牌；非本机绑定时缺少会自动生成文件令牌 |
| `YUNA_OPERATOR_TOKEN_FILE` | `$YUNA_DATA_DIR/operator-token` | 操作员令牌持久化文件 |
| `YUNA_DEVICE_TOKENS_FILE` | `$YUNA_DATA_DIR/device-tokens.json` | 设备令牌摘要文件 |
| `YUNA_AUTH_TENANT_ID` | `default` | 默认租户标识，写入会话与任务归属 |
| `YUNA_SESSION_TTL_MS` | `43200000` | 会话有效期（毫秒），默认 12 小时 |
| `YUNA_SESSION_COOKIE_NAME` | `yuna_session` | 会话 Cookie 名称 |
| `YUNA_SESSION_COOKIE_SECURE` | TLS 启用时 `true` | 会话 Cookie 是否仅 HTTPS |
| `YUNA_SESSION_COOKIE_SAMESITE` | `lax` | `lax/strict/none` |
| `YUNA_AUTH_OPERATOR_GROUPS` | 空 | 映射为 operator 的分组，逗号分隔 |
| `YUNA_AUTH_ADMIN_GROUPS` | 空 | 映射为 admin 的分组 |
| `YUNA_AUTH_DOWNLOADER_GROUPS` | 空 | 映射为 downloader 的分组 |
| `YUNA_AUTH_VIEWER_GROUPS` | 空 | 映射为 viewer 的分组 |
| `YUNA_AUDIT_MAX_ENTRIES` | `10000` | 审计文件最大保留条数 |
| `YUNA_OIDC_ISSUER` | 空 | OIDC 签发方；与 CLIENT_ID、REDIRECT_URI 同时配置才启用 |
| `YUNA_OIDC_CLIENT_ID` | 空 | OIDC 客户端 ID |
| `YUNA_OIDC_CLIENT_SECRET` | 空 | OIDC 客户端密钥（`client_secret_post`） |
| `YUNA_OIDC_REDIRECT_URI` | 空 | OIDC 回调地址 |
| `YUNA_OIDC_SCOPES` | `openid,profile,email` | 请求范围 |
| `YUNA_OIDC_ROLE_CLAIM` | `groups` | 分组声明字段 |
| `YUNA_OIDC_USERNAME_CLAIM` | `preferred_username` | 用户名声明字段 |
| `YUNA_OIDC_DISPLAY_NAME_CLAIM` | `name` | 展示名声明字段 |
| `YUNA_OIDC_EMAIL_CLAIM` | `email` | 邮箱声明字段 |
| `YUNA_OIDC_POST_LOGOUT_REDIRECT_URI` | 空 | OIDC 登出后跳转地址 |
| `YUNA_OIDC_TIMEOUT_MS` | `10000` | OIDC 请求超时 |
| `YUNA_OIDC_CLOCK_SKEW_MS` | `60000` | ID Token 时钟偏移容忍 |
| `YUNA_LDAP_URL` | 空 | `ldap://` 或 `ldaps://` 地址；与 USER_BASE 同时配置才启用 |
| `YUNA_LDAP_STARTTLS` | `false` | 明文 LDAP 是否升级 StartTLS |
| `YUNA_LDAP_TLS_VERIFY` | `true` | 是否校验 LDAP TLS 证书 |
| `YUNA_LDAP_CA_FILE` | 空 | LDAP CA 文件 |
| `YUNA_LDAP_BIND_DN` | 空 | 搜索用服务账号 DN，留空时匿名搜索 |
| `YUNA_LDAP_BIND_PASSWORD` | 空 | 服务账号密码 |
| `YUNA_LDAP_USER_BASE` | 空 | 用户搜索基准 DN |
| `YUNA_LDAP_USER_FILTER` | `(uid={{username}})` | 用户过滤器模板 |
| `YUNA_LDAP_USERNAME_ATTRIBUTE` | `uid` | 用户名属性 |
| `YUNA_LDAP_DISPLAY_NAME_ATTRIBUTE` | `cn` | 展示名属性 |
| `YUNA_LDAP_EMAIL_ATTRIBUTE` | `mail` | 邮箱属性 |
| `YUNA_LDAP_GROUP_ATTRIBUTE` | `memberOf` | 分组属性 |
| `YUNA_LDAP_TIMEOUT_MS` | `10000` | LDAP 单请求超时 |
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
| `YUNA_HISTORY_FILE` | `$YUNA_DATA_DIR/server-history.json` | 已停止任务历史 JSON 镜像路径 |
| `YUNA_HISTORY_DB_FILE` | 由 `YUNA_HISTORY_FILE` 派生同名 `.db` | SQLite 历史库路径 |
| `YUNA_MAX_HISTORY` | `1000` | 历史最大保留条数 |
| `YUNA_HISTORY_POLL_MS` | `10000` | 历史采集间隔（毫秒） |
| `YUNA_NOTICE_ENABLED` | `true` | 任务通知总开关 |
| `YUNA_NOTICE_TASK_COMPLETE` | `true` | 任务完成通知开关 |
| `YUNA_NOTICE_TASK_ERROR` | `true` | 任务失败通知开关 |
| `YUNA_NOTICE_SILENT` | `false` | 通知静默模式：保留记录但不计入未读、默认不展示 |
| `YUNA_NOTIFICATION_LIMIT` | `500` | 通知最大保留条数 |
| `YUNA_NOTIFICATION_RETENTION_DAYS` | `90` | 通知保留天数 |
| `YUNA_NAT_DIAGNOSTICS_FILE` | `$YUNA_DATA_DIR/nat-diagnostics.json` | NAT 诊断持久化文件；由服务装配层注入 `NatDiagnosticsStore` |
| `YUNA_GEOIP_DB_FILE` | `$YUNA_DATA_DIR/geoip-database.txt` | GeoIP 本地数据库路径；缺失或损坏时查询回退为 `none` |
| `YUNA_SPEED_LIMIT_TICK_MS` | `60000` | 限速日程重算周期；装配层作为 `tickMs` 注入 |
| `YUNA_FFMPEG_PATH` | 自动探测 | Headless 媒体合并使用的 FFmpeg 路径；未设置时依次查找 PATH 与常见安装目录 |
| `YUNA_WEB_DIR` | 自动探测 | Web UI 静态目录 |

> `YUNA_NAT_DIAGNOSTICS_FILE`、`YUNA_GEOIP_DB_FILE`、`YUNA_SPEED_LIMIT_TICK_MS` 由 `config.ts` 解析并注入对应核心服务；NAS 模式还会读取 `YUNA_NAS_*` 并接管监听与身份校验。

Web UI 已覆盖下载任务、媒体下载、历史记录、通知、插件、设置六个业务分区，并提供登录门与管理员分区：支持操作员令牌换取 HttpOnly 会话 Cookie、OIDC 跳转、LDAP 用户名/密码登录、退出登录，浏览器不再保存访问令牌；operator/admin 可查看用户与角色、会话撤销、审计日志。业务分区支持批量暂停/恢复/移动/重下/停止做种/删除文件、BT 文件选择、目录浏览、通知筛选与已读、插件安装/更新/启停/卸载/命令/诊断，以及代理、Tracker、限速、NAT/GeoIP 设置写入与诊断入口；所有操作按钮在请求期间保持禁用并显示处理中状态；支持跳转主内容、方向键切换标签、弹窗焦点圈定与恢复、可见焦点环、减少动效与高对比度媒体查询。

## 5. 安全模型

- 默认只绑定 `127.0.0.1`，本机可免密；非回环绑定必须启用 TLS、声明可信反向代理，或显式设置 `YUNA_ALLOW_INSECURE_PUBLIC=1`。
- 操作员令牌与设备令牌都使用 SHA-256 摘要后常量时间比较，支持 Bearer 与 `x-yuna-token`。
- 设备配对令牌只下发一次，默认 5 分钟过期；设备管理只接受操作员令牌。
- 内置 TLS 仅在证书与私钥同时配置时启用，启动时校验私钥/证书匹配；不提供忽略证书错误开关。
- 下载目录必须为绝对路径，并位于白名单内；创建目录后再次用 `realpath` 校验，阻止符号链接逃逸。
- aria2 选项过滤：禁止 `on-*`（命令执行钩子）、`rpc-*`、`input-file`、`save-session`、`log`、`dir`、`out`、`dht-file-path*` 等。
- 地址仅允许配置的协议，拒绝控制字符与畸形 magnet。
- Web UI 设置 CSP、`X-Frame-Options: DENY`、`nosniff`、`Permissions-Policy`、`Cross-Origin-Opener-Policy: same-origin`；API 响应 `Cache-Control: no-store`，HSTS 仅在 TLS 请求下返回。
- 公开绑定安全约束：监听非回环地址时必须启用内置 TLS，或通过 `YUNA_TRUST_PROXY` 声明可信反向代理；两者都缺失时拒绝装配应用并给出明确错误。NAS 网关模式由平台终止 TLS，不受该限制。确需明文公开访问时必须显式设置 `YUNA_ALLOW_INSECURE_PUBLIC=1`。
- 登录、配对与 MDXP 命令入口启用内存滑动窗口限流；登录与配对失败达到阈值后临时锁定，超限返回 `429` 与 `Retry-After`。限流按客户端地址计数并限制键数量，普通任务轮询不受影响。
- 携带会话 Cookie 的写请求必须通过 `Sec-Fetch-Site` 或同源 `Origin` 校验；Bearer/设备令牌与 NAS 网关身份不受影响，缺少来源头的非浏览器客户端由 `HttpOnly + SameSite` 兜底。CSRF 失败返回 `403 CSRF_REJECTED` 并写入审计。
- 请求日志只记录方法与路径，不记录查询参数与请求体；日志与未知异常响应统一脱敏令牌、Cookie 与密钥字段。
- 会话令牌仅以 SHA-256 摘要持久化到 `$YUNA_DATA_DIR/auth-sessions.json`，Cookie 为 `HttpOnly` 且可服务端撤销；用户表、任务归属与审计文件均以 `0600` 权限原子写入。
- OIDC 不加载第三方库；ID Token 仅接受 `RS256/ES256/PS256`，拒绝 `none` 与未知 `kid`，并校验 `iss/aud/exp/iat/nbf/nonce/azp`。
- LDAP 错误对外统一脱敏，不透出服务端诊断文本、DN 或凭据；启动 StartTLS 后仍按配置校验证书。
- 任务/历史/通知按 `ownerId + tenantId` 过滤；operator/admin 为唯一跨租户角色，未知历史 GID 默认归操作员。

公开部署安全配置：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `YUNA_SECURITY_RATE_LIMIT_ENABLED` | `1` | 是否启用登录/配对/MDXP 限流 |
| `YUNA_SECURITY_LOGIN_MAX` | `10` | 登录窗口内最大请求数 |
| `YUNA_SECURITY_LOGIN_WINDOW_MS` | `60000` | 登录限流窗口 |
| `YUNA_SECURITY_LOGIN_MAX_FAILURES` | `5` | 登录失败锁定阈值 |
| `YUNA_SECURITY_LOGIN_LOCK_MS` | `300000` | 登录失败锁定时间 |
| `YUNA_SECURITY_PAIRING_MAX` | `30` | 配对窗口内最大请求数 |
| `YUNA_SECURITY_PAIRING_WINDOW_MS` | `60000` | 配对限流窗口 |
| `YUNA_SECURITY_PAIRING_MAX_FAILURES` | `10` | 配对失败锁定阈值 |
| `YUNA_SECURITY_PAIRING_LOCK_MS` | `300000` | 配对失败锁定时间 |
| `YUNA_SECURITY_MDXP_MAX` | `600` | MDXP 窗口内最大请求数，允许 4 秒轮询 |
| `YUNA_SECURITY_MDXP_WINDOW_MS` | `60000` | MDXP 限流窗口 |
| `YUNA_SECURITY_MDXP_MAX_FAILURES` | `50` | MDXP 失败锁定阈值 |
| `YUNA_SECURITY_MDXP_LOCK_MS` | `60000` | MDXP 失败锁定时间 |
| `YUNA_SECURITY_CSRF_ENABLED` | `1` | 是否校验会话 Cookie 写请求来源 |
| `YUNA_ALLOW_INSECURE_PUBLIC` | `0` | 显式允许非回环明文公开访问 |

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

# 5. 历史与通知定向测试
pnpm exec jest src/server/__tests__/historyStore.test.ts src/server/__tests__/historySqliteStore.test.ts src/server/__tests__/notifications.test.ts --runInBand

# 6. 认证与隔离定向测试
pnpm exec jest src/server/__tests__/authModel.test.ts src/server/__tests__/authConfig.test.ts src/server/__tests__/oidc.test.ts src/server/__tests__/ldap.test.ts src/server/__tests__/isolation.test.ts --runInBand

# 7. 定向 lint
pnpm exec eslint "src/server/**/*.ts" "src/server/web/*.js"
```

Docker：

```bash
cp .env.example .env
# 修改 .env 中的 ARIA2_SECRET 与 YUNA_AUTH_TOKEN
docker compose up --build
```

打开 `http://<NAS_IP>:17800`，输入 `YUNA_AUTH_TOKEN` 后即可查看与添加任务。

> `.env.example` 为内网直连预置 `YUNA_ALLOW_INSECURE_PUBLIC=1`；公网部署请配置 TLS 或可信反代，并把该值改为 `0`。

## 7. NAS 部署骨架

- 端口：仅暴露 `17800`；aria2 的 `6800` 只在 compose 内部网络使用。
- 卷：`./downloads` 映射下载目录，`./data/aria2` 保存 aria2 会话文件，`./data/server` 保存代理/Tracker 设置与下载历史。
- 架构：ARM64/x86_64 均可使用 `node:24-bookworm-slim`，aria2 由 Debian 包提供。
- 反向代理：如需 HTTPS，在 NAS 网关或反向代理中终止 TLS，并把 `17800` 作为上游。
- 权限：容器内以 root 运行以便写入挂载目录；如 NAS 需要指定 UID/GID，可在 compose 中增加 `user: "1000:1000"` 并调整目录权限。

### 7.1 NAS 认证模式

`YUNA_AUTH_MODE` 选择认证模式：

| 模式 | 监听 | 身份来源 |
| --- | --- | --- |
| `operator`（默认） | `YUNA_SERVER_HOST:YUNA_SERVER_PORT` | 操作员令牌、设备令牌、会话或回环免密 |
| `synology` | `YUNA_NAS_SOCKET` Unix 套接字 | DSM 会话 Cookie 与本地管理员账号 |
| `fnos` | `YUNA_NAS_SOCKET` Unix 套接字 | fnOS 网关身份头 |

NAS 模式仅接受受信 Unix 监听：服务端监听地址必须等于 `YUNA_NAS_SOCKET`，且连接不得带 TCP 对端地址。不满足时返回 `403 UNTRUSTED_NAS_LISTENER`；平台身份缺失或校验失败返回 `401 NAS_IDENTITY_REJECTED`。平台网关负责 TLS 终止，NAS 模式禁止配置 `YUNA_TLS_*`。

| 变量 | 说明 |
| --- | --- |
| `YUNA_AUTH_MODE` | `operator`/`synology`/`fnos`，默认 `operator` |
| `YUNA_NAS_SOCKET` | NAS 模式必填，Unix 套接字绝对路径 |
| `YUNA_NAS_ROOTS` | 下载根目录，Linux 支持逗号或冒号分隔 |
| `YUNA_NAS_CONFIG_FILE` | Synology 目录授权文件，默认 `$YUNA_DATA_DIR/nas-directories.json` 或 `$SYNOPKG_PKGVAR/directories.json` |
| `YUNA_NAS_GATEWAY_SOCKET` | 平台只读接口套接字，默认 DSM `/run/synoscgi.sock` 或 fnOS `/var/run/trim_open_gateway_apiscope.socket` |
| `YUNA_NAS_SOCKET_GROUP` | 套接字附加组；Synology 默认 `http`，fnOS 默认私有 |
| `YUNA_NAS_ADMIN_ROLE` | 平台管理员映射角色，默认 `admin` |
| `YUNA_NAS_USER_ROLE` | 普通账号映射角色，默认 `downloader` |
| `YUNA_NAS_TRUSTED_ORIGINS` | 允许的浏览器 Origin，逗号分隔；缺省时写请求按 `Origin` 与 `Host` 同源校验 |
| `YUNA_NAS_TIMEOUT_MS` | 平台账号/ACL 查询超时，默认 `5000` |
| `SYNOPKG_PKGVAR` / `TRIM_APPDEST` | 平台包目录，NAS 模式校验套接字必须位于包目录内 |
| `TRIM_API_TOKEN` | fnOS 文件 API 令牌，每次调用读取，不落盘 |

身份映射沿用现有角色模型：平台管理员映射为 `admin`，普通账号映射为 `downloader`；`operator` 不作为 NAS 映射目标。任务、媒体与文件归属复用 `ownership/principal`，未知任务默认归操作员，普通账号越权返回 403 且不可见。NAS 平台路由：

- `GET /api/nas/status`：当前平台、账号、角色与可见根目录。
- `GET /api/nas/browse?path=`：浏览授权目录，跳过符号链接。
- `POST /api/nas/files/remove`：删除授权目录内文件或空目录。
- `POST /api/nas/tasks/:gid/authorize`：按归属与平台 ACL 校验任务输出文件。

目录与文件校验会规范化绝对路径、拒绝 `..`、校验真实路径、拒绝符号链接，并叠加平台 ACL；平台 API 失败时拒绝访问。Synology/fnOS 原生的安装、权限、健康检查、卸载与回滚边界见 `deploy/nas/synology/README.md` 与 `deploy/nas/fnos/README.md`。

## 8. 已知阻塞与下一阶段

1. **现有 handler 仍依赖 Electron 单例**：`Aria2Application`、`ConfigManager`、`EngineClient` 需要先抽出 `RuntimePaths`、`SettingsStore`、`NoticeSink` 接口，才能让 Electron handler 与 Headless 共用。
2. **BT/Magnet 全链路已补齐主链路**：当前支持种子/Metalink 添加、infoHash 去重、输出冲突拒绝、批量暂停/恢复/删除、等待队列移动、重加/重下、停止做种与受目录白名单约束的文件删除。仍未迁移：磁力元数据预取事件流（Headless 仅提供轮询就绪信号）、持久化种子缓存（当前为进程内存）、BT 存储操作日志与桌面端通知；外部插件运行时已在第 10 节落地。种子/Metalink 载荷受全局 100KB JSON 上限约束，解码后上限 64KiB。
3. **SQLite 历史与通知已落地 Headless**：任务终态、活动、传输统计与通知均持久化到 SQLite，启动时从 JSON 幂等迁移，`better-sqlite3` ABI 不匹配时回退 `node:sqlite`，两者不可用则降级 JSON。通知偏好 UI 已支持启用、完成、失败与静默；尚未迁移：桌面端系统通知通道、系统/插件分类开关、静默时段、完整下载元数据（tracker/peer/文件级统计）与跨进程通知总线。NAT 诊断、GeoIP 与限速核心已抽离为 Headless 可注入服务，但路由注册、环境变量解析与装配层接线仍待统一接入。
4. **多用户/权限模型**已落地 OIDC/LDAP 登录、用户/角色/租户、可撤销会话、审计、任务/历史/通知归属隔离，以及 Web UI 登录门与 operator/admin 管理页。仍有限制：任务归属仅覆盖经 Headless API 创建的任务，直接写入 aria2 或特性上线前的任务默认归操作员；分组映射在登录时解析，未提供 SCIM/实时目录同步；未实现 refresh token。
5. **TLS**：已支持内置 HTTPS；反向代理仍可用于 WebSocket/大流量卸载，二者不要同时终止。
6. **MDXP**：已实现自有协议的任务管理子集，尚未覆盖媒体提取、目录枚举、任务 reveal 等桌面专属能力。

下一阶段建议顺序：先抽出配置与路径接口 → 让现有 handler 依赖 `DownloadCore` → 补齐 NAT/GeoIP/限速装配层接线 → 增加筛选与文件级历史、系统/插件通知分类与静默时段、多用户令牌与 MDXP 媒体能力。

## 9. 媒体能力（Headless P2）

媒体实现位于 `src/server/core/media`，路由由 `createMediaRouter({ service })` 导出，服务由 `createMediaService(deps)` 创建。模块只依赖注入接口与纯 Node 能力，不引用 Electron、nodeServer 或 sqlite。

### 9.1 API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/media` | 创建媒体任务；body 支持 `url`、`kind`、`dir`、`filename`、`referrer`、`userAgent`、`headers`、`cookies`、`sourcePage` |
| GET | `/api/media?status=all&offset=0&limit=100` | 任务列表；`status` 支持 `all/queued/downloading/paused/merging/completed/failed/cancelled` |
| GET | `/api/media/:id` | 任务详情；请求期间可持续轮询进度 |
| POST | `/api/media/:id/pause` | 暂停下载；保存已完成分片，合并阶段不可暂停 |
| POST | `/api/media/:id/resume` | 恢复暂停任务，跳过已完成分片 |
| POST | `/api/media/:id/cancel` | 取消任务并清理临时文件与未完成输出 |
| POST | `/api/media/:id/retry` | 重试失败或取消的任务，重新选择输出路径 |
| POST | `/api/media/clean` | 清理已结束任务记录，不删除输出文件 |
| GET | `/api/media/ffmpeg` | 查询 FFmpeg 是否可用、路径与来源 |

创建成功返回 `202 { task }`，任务后台执行；`task` 字段包含 `status`、`progress`、`downloadedBytes`、`segmentsTotal`、`segmentsCompleted`、`outputPath`、`error` 与 `failureReason`。

错误码：

- `MEDIA_INVALID_REQUEST`：URL、kind、请求头或查询参数非法。
- `MEDIA_PRIVATE_HOST`：入口地址或清单分片指向私网。
- `MEDIA_DRM_PROTECTED`：检测到 DRM 或非 AES-128 加密。
- `MEDIA_UNSUPPORTED`：直播清单或不受支持的媒体形态。
- `MEDIA_LIMIT`：清单、分片数量或分片大小超限。
- `MEDIA_NETWORK` / `MEDIA_PARSE`：清单或分片网络失败、解析失败。
- `MEDIA_DUPLICATE`：同 URL、同目录存在未结束任务。
- `MEDIA_FFMPEG_MISSING`：未找到 FFmpeg。
- `MEDIA_FFMPEG_FAILED` / `MEDIA_FFMPEG_TIMEOUT`：合并失败或超时。
- `MEDIA_TASK_NOT_FOUND` / `MEDIA_TASK_CONFLICT` / `INVALID_MEDIA_ID`：任务不存在、状态不允许或标识非法。

```bash
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://cdn.example.com/movie.m3u8","dir":"/downloads"}' \
  http://127.0.0.1:17800/api/media

curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "http://127.0.0.1:17800/api/media?status=downloading"
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/media/<id>/pause
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/media/<id>/resume
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/media/ffmpeg
```

### 9.2 依赖注入与接线

`createMediaService` 接收 `directoryPolicy`，并可注入以下依赖：`taskStore`、`segmentEngine`、`ffmpegPath`、`ffmpegRunner`、`now`、`probeManifest`、`resolvePlan`、`allowPrivateHosts`、`resolveHost`、`limits`、`onFinished`。

- `directoryPolicy`：复用 `src/server/core/directoryPolicy` 的目录白名单与真实路径校验。
- `taskStore`：JSON 任务持久化；未注入时仅内存保存。装配层可使用 `createJsonMediaTaskStore(path)`，建议路径 `$YUNA_DATA_DIR/media-tasks.json`。重启后未结束任务会标记为 `failed` 且 `interrupted: true`，可手动重试。
- `segmentEngine`：默认 HTTP 分段引擎，支持 Range、超时、取消与单分片大小限制；测试可注入假实现。
- `ffmpegPath` / `ffmpegRunner`：显式传 `null` 表示 FFmpeg 缺失；缺省时按 `YUNA_FFMPEG_PATH`、PATH、常见目录解析。
- `allowPrivateHosts` / `resolveHost`：默认拒绝私网与 DNS 解析到私网的地址；仅在可信内网部署时由装配层显式开启。

### 9.3 能力边界

- 仅支持 HLS/DASH 点播清单；DRM（Widevine/PlayReady/FairPlay/ClearKey/SAMPLE-AES 等）与直播清单直接拒绝。
- 仅支持 AES-128 分片解密；密钥通过分段引擎拉取并缓存。
- 分片并发默认 4、单分片重试默认 3 次、清单 4MB、最多 3000 个分片、单分片 64MB，可通过 `limits` 覆盖。
- 单轨（HLS combined）与双轨（DASH/HLS 分离音视频）使用 FFmpeg 合并；不下载、不安装 FFmpeg。
- 暂停仅作用于分片下载阶段；合并阶段暂停返回冲突错误，取消会终止 FFmpeg 子进程。
- 临时分片写入系统临时目录，完成、失败、取消或重试时清理；取消/失败同时删除未完成输出。
- 任务持久化为 JSON，不依赖 `better-sqlite3`，避免 sqlite ABI 问题。

### 9.4 复用点与测试

- 清单探测与计划解析复用 `src/main/utils/mediaDownload` 的纯 Node 解析器（HLS/DASH、字节范围、AES-128 计划）。
- 分片拼装与解密复用 `segmentAssembler`、`segmentDecryptor`。
- FFmpeg 参数与子进程执行复用 `downloadPlugins/ffmpeg` 的安全参数校验、双流合并参数与运行器。
- 定向测试：

```bash
pnpm exec jest src/server/__tests__/mediaProbe.test.ts src/server/__tests__/mediaService.test.ts src/server/__tests__/mediaServiceControls.test.ts src/server/__tests__/mediaRoutes.test.ts --runInBand
pnpm exec eslint "src/server/core/media/**/*.ts" "src/server/routes/media.ts" "src/server/__tests__/mediaProbe.test.ts" "src/server/__tests__/mediaService.test.ts" "src/server/__tests__/mediaServiceControls.test.ts" "src/server/__tests__/mediaRoutes.test.ts" "src/server/__tests__/helpers/mediaHarness.ts"
```

## 10. 外部插件运行时（Headless P3）

插件实现位于 `src/server/core/plugins`，路由由 `createPluginsRouter({ plugins })` 导出。运行时复用桌面外部插件的 QuickJS 沙箱、清单与权限语义，但显式解耦 Electron：不引用 `app.getPath`、`shell`、`safeStorage` 或 nodeServer 单例。

### 10.1 安装与信任

- 支持目录、`.zip`、`.yunaext` 安装；包内必须有 `plugin.json`，清单基础字段与桌面外部插件一致（`apiVersion: 2`、`id`、`version`、`hooks`、`permissions`、`optionalPermissions`、`config`、`engines`、`hostPermissions`、`main`、`rules`、`commands`）。非 `.zip`/`.yunaext` 的插件包扩展名直接拒绝。
- `commands` 在桌面字段基础上扩展 `public`、`params`、`result`：`public` 默认 `false`；`params`/`result` 为受控 JSON Schema 子集（object/array/string/number/integer/boolean、required、additionalProperties、items、min/max、enum），拒绝未知关键字与危险属性名。
- 安装包默认必须提供 Ed25519 签名 `plugin.sig`，签名载荷绑定 `keyId + id + version + digest`，摘要排除 `plugin.sig` 本身。仅测试或显式迁移场景可通过管理器构造参数 `allowUnsigned: true` 或环境变量 `YUNA_HEADLESS_PLUGIN_ALLOW_UNSIGNED=1` 放开。
- 信任根默认只使用代码内置只读锚（`BUILTIN_TRUST_ANCHOR`），不读取文件、环境变量或 cwd；管理器可通过 `trustedKeys` 或 `trustAnchor` 显式注入可信公钥，属于显式部署/测试注入而非路径回退。
- `engines` 只允许 `yuna`：非 Yuna 引擎字段或缺少 `yuna` 的清单在解析阶段直接拒绝并返回 `PLUGIN_ENGINE_UNSUPPORTED`，不提供别名或静默兼容；`engines.yuna` 在清单校验阶段验证 semver 范围，安装/更新时按宿主版本复核，不满足返回 `PLUGIN_ENGINE_INCOMPATIBLE`。
- `hostPermissions` 在清单阶段解析并在 `http` 能力调用时强制执行；`<all_urls>`、通配协议/主机被视为高风险，诊断中返回 `hostPermissionRisk`。
- 可选权限默认拒绝；安装/更新可通过 `grants` 只授予清单声明的可选权限，必需权限不可被关闭。

### 10.2 QuickJS 沙箱与能力

- 沙箱复用桌面 `quickjs-wasi` 工作线程实现，具有执行超时（默认 2 秒）与内存上限（默认 16MiB），脚本无法访问 `require`、`process`、`fetch`、`eval`、`Function`、`Proxy` 等宿主入口。
- 单插件钩子/命令异常会被捕获并写入该插件日志，不阻断其他插件或下载主流程。
- 能力网关：

| 能力 | 说明 |
| --- | --- |
| `log` | 写入插件日志 |
| `app` / `i18n` | 宿主信息与内置文案 |
| `storage` | 插件键值存储，持久化到插件状态文件 |
| `metadata` | 单次钩子作用域元数据，仅 `beforeCreate` 可写 |
| `notify` | 通知事件，写入插件日志并转发给可选通知 sink |
| `http` | 受控 HTTP，执行 `hostPermissions` 与私网地址校验 |
| `crypto` | md5/sha1/sha256、HMAC、随机字节、Base64 |
| `ffmpeg` | 探测、转码、抽音轨、合流、缩略图、状态/中止；需要宿主安装 FFmpeg |
| `fs.storage.read/write` | 插件独立文件存储，路径沙箱与配额由 `fsStorage` 保证 |
| `secret.read/write` | 插件独立密钥存储，Headless 使用本机随机密钥做 AES-256-GCM 加密 |

- Headless FFmpeg 能力使用 `YUNA_FFMPEG_PATH` / `YUNA_FFPROBE_PATH` 或 PATH 探测，不下载、不安装 FFmpeg；输入路径必须位于插件文件存储或钩子允许的文件路径内，输出路径必须位于插件文件存储内。

### 10.3 钩子与下载链路集成

钩子分发器实现 `PluginHookDispatcher`：

- `dispatchBeforeCreate(request)`：按插件标识顺序执行，先运行声明式规则，再运行脚本；返回 `{ request, appliedPlugins, errors }`。
- `dispatchBeforeFinalize(context)`：仅允许返回 `{ filePath }`，路径需为非空、长度受限且不含 `\0`。
- `dispatchAfterComplete(context)`：先执行全部 `beforeFinalize`，再执行全部 `afterComplete`。
- `dispatchOnError(context)`：执行 `onError`。
- `handleTaskSnapshot(task, previousStatus?)`：任务状态从未终态进入 `complete`/`error` 时自动分发；相同状态不会重复触发。

各方法均返回被隔离的 `errors`，调用方无需 `try/catch` 单个插件。装配层可在 `DownloadCore.addTasks` 前后以及任务终态采集处调用分发器；`src/server/core/downloadCore` 不包含任何插件硬编码。

```ts
const manager = createHeadlessPluginManager({
  baseDir: path.join(config.dataDir, 'plugins'),
  notify: (pluginId, event) => noticeSink.publish(pluginId, event),
});

const before = await manager.dispatchBeforeCreate({
  taskType: 'uri',
  uris,
  saveDir: dir,
  options,
});
const gids = await core.addTasks({ ...before.request, uris: before.request.uris });

// 任务进入终态后
await manager.handleTaskSnapshot(task, previousStatus);
```

### 10.4 命令

- 限定名固定为 `<pluginId>.<commandId>`，按最长插件标识前缀解析，支持插件标识与命令标识同时包含 `.`。
- `public` 默认关闭。路由调用只允许执行 `public: true` 的命令；服务端内部调用可显式传 `caller: 'internal'`。
- 调用前校验 `params`，调用后校验 `result`；不匹配分别返回 `PLUGIN_COMMAND_INVALID_ARGUMENTS` / `PLUGIN_COMMAND_INVALID_RESULT`。
- 默认最大调用深度 4，默认限流 30 次/10 秒（按限定命令名计）。超限返回 `PLUGIN_COMMAND_DEPTH_EXCEEDED` / `PLUGIN_COMMAND_RATE_LIMITED`。
- 每次命令调用写入 `[audit] command=<name> caller=<route|internal> depth=<n> status=<ok|error> duration=<ms>` 审计日志。

插件脚本注册命令：

```js
yuna.commands.register('echo', function (payload) {
  return { text: payload.text };
});
```

### 10.5 路由契约

路由工厂只导出 `createPluginsRouter(deps)` 与 `PluginsRouteService`/`PluginsRouteDeps` 接口，不修改全局 `app`。装配时必须挂载在既有鉴权之后，例如：

```ts
app.use('/api', auth, createPluginsRouter({ plugins: manager }));
```

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/plugins` | 列出已安装插件 |
| GET | `/api/plugins/diagnostics` | 诊断快照：信任根、签名策略、完整性、签名、权限风险、最近日志 |
| GET | `/api/plugins/:pluginId` | 插件详情 |
| POST | `/api/plugins/install` | 安装，body：`{ sourcePath, requireConsent?, confirm?, grants? }` |
| POST | `/api/plugins/:pluginId/update` | 更新，body 同上 |
| DELETE | `/api/plugins/:pluginId` | 卸载并清理插件数据 |
| POST | `/api/plugins/:pluginId/enable` | 启用 |
| POST | `/api/plugins/:pluginId/disable` | 停用 |
| POST | `/api/plugins/commands/execute` | 执行公开命令，body：`{ name, args }` |

错误码：`PLUGIN_INVALID_MANIFEST`、`PLUGIN_ENGINE_INCOMPATIBLE`、`PLUGIN_SIGNATURE_MISSING`、`PLUGIN_SIGNATURE_UNTRUSTED`、`PLUGIN_SIGNATURE_INVALID`、`PLUGIN_TRUST_ROOT_INVALID`、`PLUGIN_ALREADY_INSTALLED`、`PLUGIN_NOT_INSTALLED`、`PLUGIN_VERSION_CONFLICT`、`PLUGIN_CONSENT_REQUIRED`、`PLUGIN_DISABLED`、`PLUGIN_COMMAND_NOT_FOUND`、`PLUGIN_COMMAND_NOT_PUBLIC`、`PLUGIN_COMMAND_RATE_LIMITED`、`PLUGIN_COMMAND_DEPTH_EXCEEDED`、`PLUGIN_COMMAND_INVALID_ARGUMENTS`、`PLUGIN_COMMAND_INVALID_RESULT`、`PLUGIN_COMMAND_FAILED`、`PLUGIN_TIMEOUT`、`PLUGIN_CAPABILITY_UNAVAILABLE`、`PLUGIN_STORE_FAILED`。

```bash
# 安装并确认权限
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"sourcePath":"/plugins/demo","requireConsent":true,"confirm":true}' \
  http://127.0.0.1:17800/api/plugins/install

# 诊断与命令
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/plugins/diagnostics
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"demo.plugin.echo","args":{"text":"hello"}}' \
  http://127.0.0.1:17800/api/plugins/commands/execute
```

### 10.6 边界与测试

- 当前不包含远程插件市场自动更新、跨插件命令调用宿主操作或插件级定时器；命令只通过 `yuna.commands.register` 暴露。
- `http` 能力不会绕过 `hostPermissions`；未声明网络作用域时拒绝访问。
- 签名校验、完整性复核、权限差异与可选权限语义复用桌面纯逻辑；Electron 专属的 `safeStorage`、用户数据目录、系统通知与 FFmpeg 管理器已替换为 Headless 实现。
- 定向测试：

```bash
pnpm exec jest src/server/__tests__/plugins.manifest.test.ts src/server/__tests__/plugins.signature.test.ts src/server/__tests__/plugins.lifecycle.test.ts src/server/__tests__/plugins.runtime.test.ts src/server/__tests__/plugins.commands.test.ts src/server/__tests__/plugins.routes.test.ts --runInBand
pnpm exec eslint "src/server/core/plugins/**/*.ts" "src/server/routes/plugins.ts" "src/server/__tests__/plugins.*.test.ts" "src/server/__tests__/helpers/pluginFixtures.ts"
```
