# Headless Server / Docker / NAS / Web UI（Phase 2-B）

本阶段目标是在不依赖 Electron 主进程的前提下，提供可运行的 Headless 下载服务：Express HTTP、健康检查、任务/媒体/历史/通知/设置/Tracker/NAT/GeoIP/限速/插件 API，以及无构建依赖的 Web UI。服务直接对接 aria2 JSON-RPC，不使用 mock 数据。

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
│   ├── settings.ts              # 代理/Tracker/黑名单/探测选项类型与校验
│   ├── history.ts               # 历史记录类型、合并与持久化接口
│   ├── trackerSync.ts           # 远程 Tracker 列表拉取（10s / 1MB）
│   ├── tracker/                 # 健康探测（HTTP/UDP BEP 15）、有效列表、状态持久化与定时同步
│   ├── uriPolicy.ts             # 协议白名单与地址校验
│   ├── nat/                     # NAT 状态/诊断/映射刷新（注入 settings/engine/persist/remap）
│   ├── geoip/                   # GeoIP 数据库加载、按 IP 查询、更新与缺失/损坏回退
│   ├── speedLimit/              # 全局/双档/日程/turtle 限速与 aria2 changeGlobalOption 下发
│   ├── btStorage/               # 持久化种子、存储操作 journal 与 move/locate/recheck 服务
│   ├── media/                   # HLS/DASH 媒体任务、分片下载、AES-128 解密与 FFmpeg 合并
│   ├── plugins/                 # 外部插件清单、签名、生命周期、QuickJS 沙箱与命令
│   ├── tuning/                  # 全局下载调优参数校验、基线合并与确定性建议
│   ├── taskInspector.ts         # 任务检查器 DTO、限额与脱敏
│   └── finalizeRename.ts        # beforeFinalize 改名落盘与 journal 恢复
├── settings/
│   └── settingsStore.ts         # 设置 JSON 原子读写与权限控制
├── history/
│   ├── historyStore.ts          # JSON + SQLite 混合存储、迁移与降级
│   ├── terminalJournal.ts       # 终态 durable journal（追加 + fsync、压缩）
│   ├── terminalRecovery.ts      # 启动时幂等回放终态 journal
│   ├── sqliteDriver.ts          # better-sqlite3 / node:sqlite 驱动适配
│   ├── sqliteStore.ts           # 任务终态、活动、传输统计 SQLite 查询
│   ├── query.ts                 # 历史/通知查询参数归一化
│   └── types.ts                 # 历史与通知查询契约
├── notice/
│   ├── policy.ts                # 通知开关、静默与任务通知内容构建
│   ├── preferences.ts           # 静默时段、未读策略与环境默认值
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
├── backup/                      # 离线备份、检查与恢复命令
├── bridgeSecure/                # 远程扩展 WSS 桥、准入、协议与升级限流
├── http/                        # HTTP 关闭编排（含 SSE 连接收尾）
├── mdxp/                        # MDXP JSON-RPC 方法、SSE 与错误映射
├── platform/                    # NAS 平台运行时（nas/synology/fnos）
├── lifecycle.ts                 # 关闭编排与就绪状态
├── middleware/                  # 鉴权、角色校验、安全头、错误处理、异步包装
├── routes/                      # health/config/stats/metrics/diagnostics/settings/trackers/history/notifications/tasks/taskCreate/taskStorage/torrentUpload/auth/users/audit/nat/geoip/speedLimit/media/plugins
└── web/                         # 无构建依赖 HTML/CSS/JS
```

## 3. API

所有业务接口默认要求访问令牌；健康检查公开。

机器可读契约见 [`docs/openapi/headless-server.yaml`](./openapi/headless-server.yaml)。修改接口后需执行 `pnpm run docs:openapi:check` 校验 OpenAPI 3.1 结构、operationId 唯一性、路径参数、responses 与本地 `$ref`。

当前 `/api` 无版本前缀，按 v1 处理；v1 内只做加法兼容，弃用周期、旧客户端兼容窗口与 `Deprecation`/`Sunset` 约定见 [`docs/api-versioning.md`](./api-versioning.md)。本文只描述接口行为，不重复版本策略。统一错误结构、稳定错误码、分页/限流/幂等契约与重试建议见 [`docs/api-error-codes.md`](./api-error-codes.md)。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 服务与 aria2 可达性，含 `live`、`ready` |
| GET | `/api/health/live` | 存活探针，进程存活即返回 200 |
| GET | `/api/health/ready` | 就绪探针，引擎可达且未关闭返回 200，否则 503 |
| GET | `/api/config` | 脱敏配置快照 |
| GET | `/api/stats` | 全局下载/上传速度与任务计数 |
| GET | `/api/metrics` | 稳定 JSON 指标快照，含运行时长、内存、任务计数、通知计数与引擎状态，仅 operator/admin |
| GET | `/api/diagnostics` | 可下载诊断包，含版本、运行时长、健康、脱敏配置摘要、日志尾部与指标快照，仅 operator/admin |
| GET | `/api/settings` | 读取代理、Tracker、NAT、GeoIP、限速、调优与通知偏好；代理密码不回传，仅返回 `proxyPasswordConfigured` |
| PUT | `/api/settings` | 更新设置，body：`{ proxyUrl?, proxyUsername?, proxyPassword?, noProxy?, trackers?, blacklist?, sourceUrl?, probeEnabled?, autoSyncHours?, minSuccessRate?, nat?, geoip?, speedLimit?, tuning?, notifications? }` |
| GET | `/api/settings/tuning` | 读取全局下载调优参数 |
| PUT | `/api/settings/tuning` | 更新调优参数，body：`{ tuning }`，支持部分字段并返回 `{ settings, tuning }` |
| GET | `/api/settings/tuning/recommendation` | 基于引擎统计、下载目录磁盘空间与当前设置返回确定性调优建议 |
| GET | `/api/trackers` | Tracker 配置、有效列表、黑名单、健康记录、最近同步时间与设置 |
| PUT | `/api/trackers/blacklist` | 更新黑名单并下发引擎，body：`{ blacklist }` |
| PUT | `/api/trackers/settings` | 更新源地址/探测开关/自动同步间隔/成功率阈值 |
| POST | `/api/trackers/probe` | 探测当前 Tracker，持久化健康状态并下发有效列表 |
| POST | `/api/trackers/sync` | 从远程地址同步 Tracker，body：`{ url }` 或 `{ sourceUrl }` |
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
| GET | `/api/tasks/:gid/inspector` | 任务检查器详情，含 Tracker、节点、服务器、选项、地址与分片位图 |
| POST | `/api/tasks` | 添加任务，body：`{ uris?, torrent?, metalink?, dir?, out?, options?, duplicatePolicy? }`，三种来源互斥（torrent 可附带 uris 作为补充地址）；支持 `Idempotency-Key` 请求头，同键同请求返回首次结果，同键不同请求返回 409 |
| POST | `/api/tasks/torrent` | 原始种子二进制上传通道，`Content-Type: application/x-bittorrent` 或 `application/octet-stream`；查询参数 `dir/paused/options/name`；支持 `Idempotency-Key`；超限返回 413 |
| POST | `/api/tasks/batch/pause` | 批量暂停，body：`{ gids }` |
| POST | `/api/tasks/batch/resume` | 批量恢复，body：`{ gids }` |
| POST | `/api/tasks/batch/remove` | 批量删除任务记录，body：`{ gids }` |
| POST | `/api/tasks/batch/move` | 批量移动等待队列，body：`{ gids, direction }`，direction 支持 `up/down/top/bottom` |
| POST | `/api/tasks/batch/re-add` | 批量重新添加，body：`{ gids, mode, overwrite? }`，mode 支持 `retry/redownload/reseed` |
| POST | `/api/tasks/batch/stop-seeding` | 批量停止做种，body：`{ gids }`；仅对 BT 任务生效，活动/等待 BT 任务执行暂停，已暂停/已完成的 BT 任务按幂等成功返回，HTTP 任务返回明确失败 |
| POST | `/api/tasks/:gid/seed-target` | 更新单个任务做种目标，body：`{ seedRatio?, seedTime? }`，`seedTime` 单位为分钟，0 表示不限制 |
| POST | `/api/tasks/batch/seed-target` | 批量更新任务做种目标，body：`{ gids, seedRatio?, seedTime? }` |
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
| GET | `/api/auth/providers` | 公开身份提供方可用性（OIDC/LDAP/会话/设备），`scim` 与 `directorySync` 固定为 `false` |
| GET | `/api/auth/capabilities` | 公开企业认证能力摘要：自定义 CA、mTLS、`private_key_jwt`、刷新与登出撤销；不返回证书或凭据 |
| POST | `/api/auth/operator/login` | 操作员令牌换取 HttpOnly 会话 Cookie，body：`{ token }` |
| GET | `/api/auth/session` | 当前身份（操作员令牌、设备令牌或会话） |
| GET | `/api/auth/oidc/login?returnTo=/tasks` | 跳转 OIDC 授权，内置 state/nonce/PKCE |
| GET | `/api/auth/oidc/callback` | OIDC 回调，校验后签发会话 Cookie |
| POST | `/api/auth/ldap/login` | LDAP 登录，body：`{ username, password }` |
| POST | `/api/auth/refresh` | 使用会话保存的 OIDC 刷新令牌换取新会话并轮换 Cookie；失败撤销会话并清 Cookie |
| POST | `/api/auth/logout` | 撤销当前会话与刷新令牌并清除 Cookie，返回可选 OIDC 登出地址 |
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
| POST | `/api/tasks/:gid/select-files` | 选择 BT 任务要下载的文件，body：`{ indexes: number[], priority?: "normal" }` |
| POST | `/api/tasks/:gid/verification` | 对已完成 BT 任务发起重新校验，body：`{ resume?: boolean }`，返回 202 与操作快照 |
| GET | `/api/tasks/:gid/verification` | 读取最近一次持久化校验结果与文件能力声明 |
| POST | `/api/tasks/:gid/cancel` | 取消活动/等待任务，或清除已停止任务记录 |
| POST | `/api/tasks/:gid/pause` | 暂停活动或等待任务 |
| POST | `/api/tasks/:gid/resume` | 恢复已暂停任务 |
| POST | `/api/tasks/:gid/storage` | 创建 BT 存储操作，body：`{ mode, directory?, name?, resume? }`，mode 支持 `move/locate/recheck`，返回 202 与操作快照 |
| GET | `/api/tasks/:gid/storage/:operationId` | 查询存储操作阶段、进度、校验结果与错误 |
| POST | `/api/tasks/:gid/storage/:operationId/cancel` | 取消运行中的存储操作并回滚 |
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
2. `GET /api/auth/oidc/callback` 消费 `state`，以 `authorization_code` 交换令牌。客户端认证支持 `client_secret_post`、`client_secret_basic`、`private_key_jwt`、`mtls` 与 `none`；`private_key_jwt` 使用配置的私钥签发 `client_assertion`（`RS256/ES256/PS256`，可带 `kid`），断言受众为令牌端点。
3. 校验 ID Token 签名与声明：仅接受 `RS256/ES256/PS256`，按 JWKS 的 `kid` 取公钥，校验 `iss/aud/exp/iat/nbf/nonce`，多受众时校验 `azp`；签名失败、算法为 `none`、未知 `kid` 一律拒绝。
4. 可选 `userinfo` 补全用户名/展示名/邮箱；`sub` 不一致则拒绝。
5. 写入用户表并签发服务端会话，Cookie 固定 `HttpOnly`、`Path=/`、`SameSite`（默认 `Lax`），HTTPS 下按配置追加 `Secure`。令牌响应中的 `refresh_token` 与访问令牌过期时间随会话保存，不写入公开配置。
6. `POST /api/auth/refresh` 使用刷新令牌重新校验身份并轮换 Cookie；刷新失败会撤销旧会话。登出会尽力调用发现文档中的撤销端点使刷新令牌失效，再撤销本地会话；配置 `end_session_endpoint` 时返回 OIDC 登出地址。
7. 自定义私有 CA 通过 `YUNA_OIDC_CA` 或 `YUNA_OIDC_CA_FILE` 配置，证书链校验失败返回 `OIDC_TLS_CERT_ERROR`；`YUNA_OIDC_TLS_VERIFY=false` 仅用于明确接受的测试环境。mTLS 客户端证书与私钥必须成对配置并在启动时校验匹配。

OIDC 未配置完整（缺少 issuer/clientId/redirectUri）时自动关闭，不影响操作员令牌与设备令牌登录。SCIM 2.0 与实时目录同步当前不实现，`GET /api/auth/providers` 固定返回 `scim: false`、`directorySync: false`，`GET /api/auth/capabilities` 给出明确原因。

**LDAP simple bind + search**

- 使用 `node:net` / `node:tls` 实现的 LDAPv3 最小客户端，支持 `ldap://`（可 `StartTLS`）与 `ldaps://`，不引入第三方库。
- 可选服务账号绑定后按 `YUNA_LDAP_USER_FILTER`（默认 `(uid={{username}})`) 搜索用户，再以用户 DN + 密码重新绑定完成校验；用户名会按 RFC4515 转义。
- 展示名/邮箱/分组分别由 `cn`/`mail`/`memberOf`（可配置）映射；绑定失败统一返回 `LDAP 凭据无效`，不向客户端暴露服务端诊断信息。
- LDAPS 与 StartTLS 支持自定义 CA（`YUNA_LDAP_CA` 内联 PEM 或 `YUNA_LDAP_CA_FILE`）和可选客户端证书（`YUNA_LDAP_CLIENT_CERT*` / `YUNA_LDAP_CLIENT_KEY*`）；证书与私钥在启动时校验格式与匹配关系。
- 所有请求带超时，连接错误、超时与结果码（49/32/50 等）映射为脱敏错误；证书链失败返回 `LDAP_TLS_CERT_ERROR`，域名不匹配返回 `LDAP_TLS_HOSTNAME_MISMATCH`；LDAP 未配置时关闭。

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

证书与私钥必须同时配置，且私钥不得提交。内置 TLS 与反向代理不要同时终止同一连接。反向代理与服务端同机并终止 TLS 时，服务端可只监听回环；需要读取 `X-Forwarded-*` 或按真实来源限流时，把 `YUNA_TRUST_PROXY` 设为 `loopback`，跨机时设为精确 IP/CIDR 列表，其余情况保持为空。

MDXP 接口（Yuna 自有协议）：

- `POST /mdxp` 支持 `yuna/initialize`、`system/ping`、`download/add`、`task/list`、`task/get`、`task/pause`、`task/resume`、`task/cancel`、`task/remove`、`stats/get`、`engine/status`。
- `task/cancel` 对活动/等待/暂停任务返回 `{ ok, taskId, cancelled, previousStatus }` 回执，并清理历史记录；已停止任务只清理记录。
- `yuna/initialize` 是固定握手方法，不提供其他生态的初始化别名；未知方法返回 JSON-RPC `-32601`。
- `GET /mdxp/events` 使用 SSE 推送 `$/task/progress`、`$/task/completed`、`$/task/error`、`$/task/cancelled`、`$/stats`；服务优雅关闭时主动结束全部事件流。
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
YUNA_REMOTE_EXTENSION_ALLOWED_ORIGINS=chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
YUNA_REMOTE_EXTENSION_ATTESTATION_PUBLIC_KEYS=primary=<32字节Ed25519公钥base64url> \
YUNA_BRIDGE_DATA_DIR=/config/bridge \
pnpm server:start
```

`YUNA_REMOTE_EXTENSION_ALLOWED_ORIGINS` 为可选精确白名单，逗号分隔；为空时不启用额外限制以保持兼容，生产环境建议显式配置。仅接受 32 位 `[a-p]` 的 `chrome-extension://` 与标准 UUID 的 `moz-extension://`，带路径、查询、片段、端口或用户信息的来源会被拒绝。配对帧中的扩展 ID 必须与已验证来源主机一致；Firefox 扩展需提交来源 UUID，旧版清单别名会被拒绝并要求升级后重新配对。

`YUNA_REMOTE_EXTENSION_ATTESTATION_PUBLIC_KEYS` 与 `YUNA_REMOTE_EXTENSION_ATTESTATION_SHARED_SECRET` 为可选 attestation 受信密钥。配置后 `pairHello` 必须携带覆盖 nonce、Origin、扩展 ID 与时间戳的签名；失败返回 `attestationRequired`/`attestationInvalid`/`attestationExpired`/`attestationReplayed`/`attestationRateLimited`，不会静默降级。未配置时 `GET /api/bridge/status` 的 `attestation.enabled` 为 `false`，保持既有行为。签名载荷与扩展端契约见 [`docs/download-center-bridge-protocol.md`](./download-center-bridge-protocol.md) 第 6 节；生产密钥与真实扩展实机联调仍需发布前完成。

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

### 任务检查器

`GET /api/tasks/:gid/inspector` 返回 `{ task }`，在基础任务字段之上追加检查器数据，复用与任务详情一致的鉴权、归属与 NAS 访问校验：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `trackers` | `Array<{ uri, tier }>` | Tracker 列表，最多 100 条 |
| `peers` | `Array<{ peerId, ip, port, amChoking, peerChoking, downloadSpeed, uploadSpeed, seeder }>` | 对等节点列表，最多 100 条 |
| `servers` | `Array<{ index, uri, currentUri, downloadSpeed }>` | 下载服务器列表，最多 100 条 |
| `options` | `Record<string, string>` | 安全处理后的任务选项，最多 200 条、值最多 512 字符 |
| `uris` | `Array<{ uri, status }>` | 任务地址列表，最多 100 条 |
| `pieces` | `{ pieceLength, numPieces, bitfield, bitfieldTruncated, completedPieces? }` | 分片位图，位图最多展示 4096 字符 |

检查器会调用 `aria2.getOption`、`aria2.getPeers`、`aria2.getServers`、`aria2.getUris` 并在 `tellStatus` 中读取 Tracker 与分片信息。可选方法不可用或任务不支持时，对应字段返回空列表或省略，不影响基础任务字段。选项中的请求头、账号密码、密钥与文件路径类字段会被过滤；地址中的账号密码会被移除。列表接口不返回检查器字段，继续按基础任务 DTO 输出。

```bash
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  "http://127.0.0.1:17800/api/tasks/0123456789abcdef/inspector"
```

`POST /api/tasks/:gid/select-files` 用于 BT/Magnet 任务选择要下载的文件。`indexes` 为 aria2 文件序号（从 1 开始），服务端会校验为正整数、去重后通过 `aria2.changeOption` 的 `select-file` 下发，单次最多 10000 项；空数组、0、负数、非整数均返回 400，任务不存在返回 404。

- 只允许 BT 任务；非 BT 任务返回 400 `BT_FILE_SELECTION_NOT_BT`。
- 仅活动、等待或暂停状态允许调整；完成、错误、已移除等状态返回 409 `BT_FILE_SELECTION_STATUS_UNSUPPORTED`。
- 序号必须落在任务真实文件范围内，越界返回 400 `FILE_INDEX_OUT_OF_RANGE`。
- 未选中文件即跳过，aria2 不会为这些文件创建落盘数据；已存在且被跳过的文件不会被删除。
- aria2 没有逐文件优先级语义。`priority` 仅接受 `normal`；传入 `high`、`low` 等值返回 400 `BT_FILE_PRIORITY_UNSUPPORTED`，服务端不会伪造优先级。

`POST /api/tasks/:gid/verification` 对已完成或有完整数据的 BT 任务发起重新校验，复用 `recheck` 存储操作链路：先按种子分片 SHA-1 校验，校验失败时返回操作快照的 `state: error` 与 `verification` 明细，不删除任何已完成文件；修复文件后再次调用即可重试。`GET /api/tasks/:gid/verification` 返回最近一次持久化结果（`$YUNA_DATA_DIR/aria2/bt-verification.json`）与 `capabilities`，其中 `priority` 固定为 `false`。尚无记录返回 404 `TASK_VERIFICATION_NOT_FOUND`。

```bash
# 触发重新校验
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"resume":false}' \
  http://127.0.0.1:17800/api/tasks/0123456789abcdef/verification

# 读取最近一次校验结果
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/tasks/0123456789abcdef/verification
```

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

`torrent` / `metalink` 支持可选的 `data:...;base64,` 前缀。服务端会做严格 base64 校验、空值检查和解码后体积限制（当前 64 KiB）；非法输入返回 400，超限返回 413。该 JSON 通道保留 100KB 请求体上限以兼容既有客户端。

大种子请使用独立二进制上传通道 `POST /api/tasks/torrent`：

- `Content-Type` 仅接受 `application/x-bittorrent` 或 `application/octet-stream`（可带 charset），其他类型返回 415。
- 请求体为 `.torrent` 原始字节；超过 `YUNA_MAX_TORRENT_UPLOAD_BYTES` 返回 413 `PAYLOAD_TOO_LARGE`，响应消息包含当前上限字节数。
- 查询参数：`dir` 目标目录、`paused` 布尔值（映射 aria2 `pause`）、`options` JSON 对象字符串（经服务端选项策略过滤）、`name` 单文件种子输出名称。
- 支持 `Idempotency-Key`：请求指纹由二进制摘要与查询元数据共同生成，同键同内容重放返回首次结果，同键不同内容返回 409。
- 认证、任务归属、允许目录与 `beforeCreate` 插件语义与 `POST /api/tasks` 一致。

```bash
# 原始种子二进制上传
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/x-bittorrent" \
  --data-binary @demo.torrent \
  "http://127.0.0.1:17800/api/tasks/torrent?dir=/downloads&paused=true"
```

反向代理需同步放行大请求体，例如 Nginx 配置 `client_max_body_size 32m;`（或与 `YUNA_MAX_TORRENT_UPLOAD_BYTES` 对齐），并避免对上传路径做请求体缓冲以外的额外大小限制。

种子任务会解析 `infoHash`，并对活动、等待、已停止任务做去重检查；`duplicatePolicy` 支持 `reuse`（默认）、`create-copy`、`use-existing`：

- 相同 info hash 仍在活动/等待/暂停状态：返回 409 `BT_DUPLICATE_CONFLICT`。
- `reuse` 且同目录、同文件选择：直接返回已有任务 GID，响应 `reused: true`。
- 同目录已有同名输出文件或 `.aria2` 控制文件：返回 409 `BT_OUTPUT_CONFLICT`；`create-copy` 会生成 `name (copy N)` 目录。

种子添加成功后会原子写入 `$YUNA_DATA_DIR/aria2/torrents/<infoHash>.torrent`，同时保留最多 200 条进程内存缓存作为快速路径；重启后按 info hash 按需从磁盘加载，供 `batch/re-add` 与存储操作复用。单个种子文件受 `YUNA_MAX_TORRENT_UPLOAD_BYTES` 限制，超过上限拒绝写入。磁力链接继续走 `addUri`；当磁力链接包含可解析的 v1 info hash 时同样执行去重。Headless 不虚构元数据事件：客户端轮询 `GET /api/tasks/:gid`，以 `metadataReady` 变为 `true`（或 `bittorrentName` 出现）作为元数据就绪信号，并自行控制超时。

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
- `batch/stop-seeding` 仅对 BT 任务生效：对活动或等待中的 BT 任务执行 `forcePause`；已暂停或已完成的 BT 任务按幂等成功返回 `stopped: false`，不会重复暂停或报错；活动或等待中的 HTTP 任务返回单项失败，提示“仅 BT 任务支持停止做种”。
- `:gid/seed-target` 与 `batch/seed-target` 将 `seedRatio`（0–100，0 不限制）和 `seedTime`（0–525600 分钟，0 不限制）写入 aria2 的 `seed-ratio` / `seed-time`。活动任务会先暂停、修改选项、再恢复；暂停或等待任务直接修改。达到任一目标后由 aria2 原生停止做种并进入完成状态；服务端每 15 秒扫描仅对仍未停止的活动做种任务记录 warn，不再强制暂停，避免任务永久停留在暂停态且缺少完成历史。选项读取失败时跳过该任务并记录日志。
- 新增任务可在 `options` 中直接传 `seed-ratio` / `seed-time`，与桌面端共用同一套范围校验；非法值返回 `400 INVALID_SEED_TARGET`。
- `batch/delete-files` 默认同时删除本地文件（`deleteFiles: false` 时仅移除任务记录）。删除前会校验任务目录位于 `YUNA_ALLOWED_DIRS` 白名单内；仅处理任务目录内部的普通文件，`..` 逃逸、目录外绝对路径、符号链接和目录本身都会被跳过，并尽力清理空的父目录。
- 默认保持永久删除。配置 `YUNA_TRASH_DIR` 后默认切换为回收站模式，也可用 `YUNA_DELETE_MODE=permanent|trash` 显式指定；回收站模式会移动到 `<YUNA_TRASH_DIR>/<YYYYMMDD-HHmmss>-<gid>/` 下并保留任务内相对路径。同一时间戳与任务重复删除时自动追加序号，避免覆盖历史文件。
- 回收站目标与下载目录跨文件系统时先复制再删除源文件；复制或删除源文件失败会回滚目标文件并保留源文件。回收站目录不可用时任务文件保持原样，并在逐项结果中返回失败原因。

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

### BT 任务存储操作

Headless 支持对已完成 BT 任务执行存储变更，接口为 `/api/tasks/:gid/storage`，异步返回操作快照，通过 `GET /api/tasks/:gid/storage/:operationId` 轮询进度：

| 模式 | 目标目录 | 行为 |
| --- | --- | --- |
| `move` | 必填 | 校验源文件完整性后搬移到目标目录，重建任务并移除旧任务；失败时回滚文件 |
| `locate` | 必填 | 复用目标目录中已有文件，校验通过后重建任务指向新位置 |
| `recheck` | 不需要 | 对当前文件重新做分片校验，必要时重建任务并恢复 |

请求体字段：

- `mode`：`move`、`locate` 或 `recheck`，其他值返回 400 `INVALID_STORAGE_MODE`。
- `directory`：目标父目录，`move/locate` 必填并受 `YUNA_ALLOWED_DIRS` 与真实路径校验；不在白名单返回 400 `DIRECTORY_NOT_ALLOWED`。
- `name`：可选目标任务根名称，仍会做路径分隔符、控制字符与保留名校验。
- `resume`：可选，操作完成后是否恢复任务；缺省沿用原任务是否处于活动/等待状态。

操作阶段依次为 `prepared → checking → moving → rebinding → resuming → completed`，失败为 `failed`，取消为 `cancelling → cancelled`。`state` 取 `running/success/error/cancelled`。快照包含校验分片数、搬移文件数、目标路径、新任务 GID、校验结果与错误信息。

安全与状态语义：

- 鉴权、任务归属与 NAS 输出权限校验与任务路由一致；只读角色返回 403。
- 同一任务同时只允许一个运行中操作，重复创建返回 409 `STORAGE_OPERATION_CONFLICT`；任务不存在返回 404 `TASK_NOT_FOUND`。
- 任务非 BT、状态不支持或未下载完成时返回 400/409；缺少持久化种子元数据返回 409 `TORRENT_METADATA_MISSING`。
- 目标路径已被其他任务占用、目标已存在或存在同名控制文件时返回 409。
- 引擎重加失败、校验失败或取消时，已搬移文件会回滚到源位置并尽力恢复原任务；种子字节在操作前后始终保留。
- 操作 journal 原子写入 `$YUNA_DATA_DIR/aria2/storage-journal.json`；服务启动时恢复未完成操作：优先保留新任务，否则回滚文件并按需从种子重建原任务。
- `recheck` 无论成功或失败都会把最近一次校验结果原子写入 `$YUNA_DATA_DIR/aria2/bt-verification.json`；失败记录包含缺失/损坏文件示例，可通过 `GET /api/tasks/:gid/verification` 读取并重试。校验不会删除已完成文件。

```bash
# 创建移动操作
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"mode":"move","directory":"/downloads/archive","resume":true}' \
  http://127.0.0.1:17800/api/tasks/0123456789abcdef/storage

# 查询进度
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/tasks/0123456789abcdef/storage/<operationId>

# 取消操作
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/tasks/0123456789abcdef/storage/<operationId>/cancel
```

### 代理、Tracker 与历史记录

`GET /api/settings` 返回 `{ settings: { proxyUrl, proxyUsername, proxyPasswordConfigured, noProxy, trackers, blacklist, sourceUrl, probeEnabled, autoSyncHours, minSuccessRate, nat, geoip, speedLimit, tuning, notifications } }`，不回传 `proxyPassword`。`PUT /api/settings` 支持只提交需要修改的字段：

- `proxyUrl`：空字符串表示不使用代理；非空时仅允许 `http://`、`https://`。URL 中携带的 `user:pass@` 会在服务端拆分到 `proxyUsername`/`proxyPassword` 后存储，`proxyUrl` 本身不再包含凭据；旧设置文件中的带凭据 URL 读取时自动迁移。aria2 1.36 不原生支持 SOCKS5/SOCKS5H，提交 `socks5://` 或 `socks5h://` 会返回 `400 PROXY_UNSUPPORTED`；桌面端可使用本地 SOCKS5 桥接。旧版本已保存的 SOCKS5 配置在未修改代理时按直连降级并记录告警，修改为 HTTP/HTTPS 后恢复代理。
- `proxyUsername` / `proxyPassword`：可单独更新；`proxyPassword` 空字符串表示清除密码，省略表示保留当前密码；`proxyUsername` 为空会同时清除密码。`GET` 只返回 `proxyPasswordConfigured`，不返回密码原文。
- `noProxy`：逗号分隔的域名、可选前导点的后缀域名、IPv4/IPv6 或 CIDR；非法规则返回 `400 INVALID_PROXY`，空字符串表示不使用绕过列表。
- `trackers`：仅允许 `udp://`、`http://`、`https://`，自动去空、去重，最多 1000 条，拒绝控制字符与换行。
- `blacklist`：与 `trackers` 同规则校验，命中的 Tracker 不参与下发。
- `sourceUrl`：Tracker 订阅源，仅允许 `http/https` 且不能携带账号信息。
- `probeEnabled`：默认开启健康探测；`autoSyncHours` 默认 0（关闭），最大 720；`minSuccessRate` 默认 0.5。

服务端校验通过后调用 `aria2.changeGlobalOption` 下发 `{ "all-proxy": 不含凭据的 proxyUrl, "all-proxy-user": proxyUsername, "all-proxy-passwd": proxyPassword, "no-proxy": noProxy, "bt-tracker": 有效列表, "bt-exclude-tracker": blacklist }`，aria2 应用成功后才写入设置文件；代理变更下发失败返回 `502 PROXY_APPLY_FAILED`，其他下发失败返回 502，均不会持久化，原有设置与任务保持不变。Headless 不支持 PAC：aria2 不会读取 PAC 文件，需要代理时请填写固定 HTTP/HTTPS 代理。有效列表为 `trackers` 去掉 `blacklist`，健康样本足够且成功率低于阈值时也会被过滤；全部被过滤时回退为最佳候选，避免空列表。设置文件采用“临时文件 + 原子 rename”的写入方式，文件不存在时返回默认设置，JSON 损坏时回退默认值，POSIX 平台尽力将权限收紧为 `0600`。服务启动时若设置文件存在，会自动读取并重新应用；应用失败只记录日志，不阻止服务启动。

设置应用通过任务操作闸门独占执行：`changeGlobalOption` 下发与持久化完成前，新增任务、任务控制等操作会等待，避免代理/调优参数与任务添加交错。设置下发失败时闸门立即释放，后续任务操作恢复。

Headless 不管理 aria2 进程，CA 证书链必须由外部 aria2 启动参数提供。`deploy/nas/aria2-entrypoint.sh` 默认传入 `--ca-certificate=/etc/ssl/certs/ca-certificates.crt`，可用 `ARIA2_CA_CERTIFICATE` 指向自定义 PEM；自建 aria2 未传该参数时，HTTPS 代理下载会报 `unable to get local issuer certificate`。`changeGlobalOption` 不能补设 CA 证书，必须在 aria2 启动时配置。

健康状态独立写入 `$YUNA_DATA_DIR/tracker-state.json`，保存每个 Tracker 的最近样本、成功率、最近探测时间与最近同步时间；文件损坏时回退空状态。HTTP/HTTPS 探测使用 5 秒超时、最多 5 次重定向并限制读取体积；UDP 使用 BEP 15 `connect` 请求，3 秒超时，环境不支持 UDP 时记录错误但不影响进程。批量探测并发上限 8，按地址去重并受 1000 条上限约束，拒绝账号信息与 `http/https/udp` 之外的协议。

`POST /api/trackers/sync` 仅接受 `http/https` 源地址，请求超时 10 秒、响应上限 1MB，按换行或逗号解析后去重校验，再走与 `PUT /api/settings` 相同的应用与持久化流程。网络失败或非 2xx 返回 502，源地址非法、响应超限或没有有效条目返回 400。`autoSyncHours > 0` 且配置 `sourceUrl` 时，服务在引擎就绪后执行首轮同步，并按间隔同步、探测与下发；关闭服务时清理定时器，失败只记录日志。

`GET /api/trackers` 返回 `{ trackers, effective, blacklist, health, lastSyncAt, settings }`；`PUT /api/trackers/blacklist`、`PUT /api/trackers/settings` 与 `POST /api/trackers/probe` 均在成功后返回同一结构。

`GET /api/history` 返回已停止任务，支持 `offset`/`limit`、`status` 与 `from`/`to` 时间范围；`limit` 受 `YUNA_MAX_TASK_QUERY` 限制。服务启动后按 `YUNA_HISTORY_POLL_MS` 周期采集 aria2 `tellStopped`，与持久化记录按 GID 合并并保留首次采集时间，aria2 不可用时直接返回持久化记录。

接口读取 SQLite 快照，aria2 新产生的已停止任务会在下一轮采集（默认 10 秒）后可见。历史库以 SQLite 为主、JSON 为镜像与兜底：

- 数据库默认写入 `$YUNA_DATA_DIR/server-history.db`（可由 `YUNA_HISTORY_DB_FILE` 覆盖），JSON 历史仍写入 `YUNA_HISTORY_FILE`，采用原子写入并保留 `YUNA_MAX_HISTORY` 条。首次启动会从 JSON 幂等迁移到 SQLite，迁移标记写入 `headless_migration`，不会重复导入或补发旧通知。
- SQLite 表包含任务终态 `headless_task`、终态事件 `headless_task_occurrence`、活动事件与元数据 `headless_task_activity_event`/`headless_activity_meta`、传输统计 `headless_transfer_totals`/`headless_transfer_bucket`，以及通知 `headless_notification` 与去重台账 `headless_notification_occurrence`。
- 驱动优先使用 `better-sqlite3`；ABI 不匹配或模块不可用时自动回退 Node 内置 `node:sqlite`。两者都不可用时记录告警并降级到 JSON 读写，`/api/history/status` 返回 `degraded: true` 与具体原因，下载主流程不受影响。
- 历史查询按 `recordedAt` 倒序分页；`from` 为包含边界、`to` 为不包含边界。活动接口按自然日聚合，传输接口按 15 分钟分桶累加完成任务的 `completedLength`。
- SQLite 使用 `schema_version` 表记录结构版本，当前支持版本为 `1`。结构版本高于服务支持版本时拒绝写库并降级到 JSON，`/api/history/status` 返回 `schemaState: "newer"`；不会自动降级数据库。
- 数据库损坏（`SQLITE_CORRUPT`、`database disk image is malformed`、`file is not a database` 等）时，会把主库与 WAL/SHM 一并重命名为 `<db>.corrupt-<时间戳>`，随后新建空库并从 JSON 历史重新迁移；状态返回 `recovered: true` 与 `quarantineFile`。手动重建执行 `pnpm run server:history:rebuild -- --data-dir <数据目录>`。
- 任务进入 `complete`/`error`/`removed` 终态时，先把终态快照追加到 `$YUNA_DATA_DIR/terminal-finalize-journal.jsonl`（可由 `YUNA_TERMINAL_JOURNAL_FILE` 覆盖），每行追加后执行 `fsync`，再写入 JSON 历史与 SQLite 统计；常规写入成功后追加应用标记并压缩 journal。启动时幂等回放未标记记录，重复回放不会产生重复历史、重复通知或统计翻倍；JSON 写入成功但 SQLite 未落盘时，回放会强制重放一次以确保活动与传输统计补齐。文件损坏或末行截断时逐行解析，跳过坏行并保留其余可恢复记录。

离线备份与恢复：

```bash
pnpm run server:backup -- --out /config/backups/yuna-backup.tar.gz
pnpm run server:backup:inspect -- /config/backups/yuna-backup.tar.gz
pnpm run server:restore -- /config/backups/yuna-backup.tar.gz
pnpm run server:restore -- /config/backups/yuna-backup.tar.gz --yes
```

归档包含 `manifest.json` 与 `payload/`，逐文件记录 SHA-256；默认导出设置、历史、通知、媒体、插件、NAT、GeoIP 与 NAS 目录配置，默认排除认证状态、插件 secrets、桥接凭据、审计日志与下载文件。恢复默认只输出计划，`--yes` 才写入；恢复后需要重启服务。

通知在任务进入 `complete`/`error` 终态时生成，幂等键为 `task:<gid>:<category>`；重复采集不会重复写入。通知默认不展示 `silent` 记录（`silence=exclude`），可通过 `silence=include/only` 查询。`YUNA_NOTICE_*` 提供初始默认值，Web UI 的持久化偏好会覆盖启用、完成、失败、系统、插件、静默、聚合时长、静默时段与未读策略；分类关闭时不写入新通知，静默记录保留但不计入未读数。静默时段按服务器本地时间生效，支持 `start > end` 跨越午夜，开始等于结束视为未配置窗口；静默窗口只抑制系统通知展示，通知记录仍按未读策略保留。未读策略中 `unreadPolicy.byDefault=false` 时新通知直接标记已读，`unreadPolicy.silentUnread=false` 时静默通知不保留未读状态。系统分类覆盖 `engine`/`tracker`/`task-add`，插件分类覆盖 `plugin`；`durationSec` 用于系统与插件重复通知的聚合去重窗口。通知写入异常只记录日志，不阻断下载主流程。通知 SSE 复用现有事件流帧格式，按 1 秒轮询通知表增量推送。

调用 `POST /api/tasks/clear-stopped` 或删除已停止任务时，会同步清理对应历史任务；通知与终态事件去重台账独立保留。

```bash
# 读取设置
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/settings

# 设置 HTTP 代理、绕过列表并替换 Tracker
curl -s -X PUT -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"proxyUrl":"http://127.0.0.1:7890","noProxy":"localhost,10.0.0.0/8","trackers":["udp://tracker.example:6969/announce"]}' \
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

NAT、GeoIP 与限速模块位于 `src/server/core/{nat,geoip,speedLimit}`，路由分别由 `createNatRouter`、`createGeoIpRouter`、`createSpeedLimitRouter` 导出。三者只依赖注入接口，不引用 Electron、`Aria2Application` 或 nodeServer 单例；启动装配在 `src/server/index.ts` 中创建服务，`createApp` 在认证与 `operator/admin` 守卫之后把路由挂载到 `/api`，`YUNA_NAT_DIAGNOSTICS_FILE`、`YUNA_GEOIP_DB_FILE`、`YUNA_SPEED_LIMIT_TICK_MS` 分别透传给对应服务。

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

### 全局下载调优

`tuning` 覆盖全局并发、分段、连接、缓存、文件分配、BT 节点、做种与全局限速基线，默认值采用 aria2 的默认取值：`maxConcurrentDownloads=5`、`split=5`、`maxConnectionPerServer=1`、`minSplitSize=20MiB`、`diskCache=16MiB`、`fileAllocation=prealloc`、`btMaxPeers=55`、`btRequestPeerSpeedLimit=50KiB/s`、`seedRatio=1`、`seedTime=0`、`maxOverallDownloadLimit=0`、`maxOverallUploadLimit=0`。旧设置文件缺失 `tuning` 时自动补默认值；字段越界或类型错误返回 `400 INVALID_TUNING`。

`PUT /api/settings/tuning` 接受 `{ tuning }` 部分补丁；也兼容 `PUT /api/settings` 的 `tuning` 字段。服务端校验后通过 `aria2.changeGlobalOption` 下发全部调优项，引擎成功后才持久化，失败返回 502 且不写入设置文件。

限速优先级：`speedLimit` 的 `max-overall-download-limit` / `max-overall-upload-limit` 是即时生效值；`tuning` 的同名项是基线。某个方向存在生效限速时，设置更新不会覆盖该方向的即时值；限速为 0（不限速）时由限速下发逻辑补入调优基线。

`GET /api/settings/tuning/recommendation` 返回 `{ tuning, stats, disk, recommendations, generatedAt }`。建议仅由当前统计、磁盘空间与设置确定：等待队列超过并发上限时建议提高并发；`split` 大于每服务器连接上限时建议提高上限；活动任务较多时建议提高磁盘缓存与 BT 节点上限；做种比例与时长为 0 时建议设置做种比例。引擎不可用时 `stats` 为 `null`，仅返回设置与磁盘层面的建议，不使用随机值。

`disk` 由服务端对 `downloadDir` 执行磁盘空间探测得到，结构为 `{ path, totalBytes, freeBytes, freeRatio }`。探测只读取目标目录所在文件系统的容量信息，不写入、不创建目录；目录不存在、权限不足或当前平台不支持时 `disk` 为 `null`，接口仍返回 200，其他建议照常生成。

磁盘建议为确定性规则且同一时刻只给出一条：可用比例低于 5% 或可用空间低于 2 GiB 视为低空间，若当前文件分配模式不是 `none`，建议改为 `none`，原因包含剩余空间大小与百分比；可用空间不低于 50 GiB 且可用比例不低于 20% 视为空间充足，若当前分配模式为 `none`，建议改为 `prealloc`。低空间优先且不会与空间充足建议同时出现；磁盘缓存属于内存缓存，不受磁盘空间阈值约束。Web UI 的“下载调优”面板可编辑并保存全部字段，展示下载目录的剩余/总空间与比例，逐条展示建议原因并支持一键应用；探测失败时显示“磁盘探测不可用”，不影响其他建议。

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
| `YUNA_OIDC_CLIENT_SECRET` | 空 | OIDC 客户端密钥（`client_secret_post` / `client_secret_basic`） |
| `YUNA_OIDC_CLIENT_AUTH_METHOD` | 自动推断 | `client_secret_post/client_secret_basic/private_key_jwt/mtls/none` |
| `YUNA_OIDC_PRIVATE_KEY` / `YUNA_OIDC_PRIVATE_KEY_FILE` | 空 | `private_key_jwt` 私钥内容或文件，不能同时配置 |
| `YUNA_OIDC_PRIVATE_KEY_ID` | 空 | 客户端断言 `kid` |
| `YUNA_OIDC_PRIVATE_KEY_ALG` | `RS256` | 客户端断言签名算法：`RS256/ES256/PS256` |
| `YUNA_OIDC_PRIVATE_KEY_AUDIENCE` | 空 | 客户端断言受众；缺省使用令牌端点 |
| `YUNA_OIDC_PRIVATE_KEY_PASSPHRASE` | 空 | `private_key_jwt` 加密私钥口令 |
| `YUNA_OIDC_CA` / `YUNA_OIDC_CA_FILE` | 空 | OIDC 自定义 CA 证书链，内容或文件二选一 |
| `YUNA_OIDC_TLS_VERIFY` | `true` | 是否校验 OIDC 服务端证书 |
| `YUNA_OIDC_CLIENT_CERT` / `YUNA_OIDC_CLIENT_CERT_FILE` | 空 | mTLS 客户端证书，必须与私钥成对配置 |
| `YUNA_OIDC_CLIENT_KEY` / `YUNA_OIDC_CLIENT_KEY_FILE` | 空 | mTLS 客户端私钥，必须与证书匹配 |
| `YUNA_OIDC_CLIENT_KEY_PASSPHRASE` | 空 | mTLS 客户端私钥口令 |
| `YUNA_OIDC_REFRESH_SCOPES` | 空 | 刷新令牌时请求的范围，逗号分隔 |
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
| `YUNA_LDAP_CA_FILE` | 空 | LDAP CA 文件；与 `YUNA_LDAP_CA` 二选一 |
| `YUNA_LDAP_CA` | 空 | LDAP CA 内联 PEM 证书链 |
| `YUNA_LDAP_CLIENT_CERT` / `YUNA_LDAP_CLIENT_CERT_FILE` | 空 | LDAP mTLS 客户端证书，必须与私钥成对配置 |
| `YUNA_LDAP_CLIENT_KEY` / `YUNA_LDAP_CLIENT_KEY_FILE` | 空 | LDAP mTLS 客户端私钥，必须与证书匹配 |
| `YUNA_LDAP_CLIENT_KEY_PASSPHRASE` | 空 | LDAP mTLS 客户端私钥口令 |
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
| `YUNA_REMOTE_EXTENSION_ENABLED` | `false` | 是否启用远程浏览器扩展 WSS 安全桥 |
| `YUNA_REMOTE_EXTENSION_PUBLIC_URL` | 空 | 公开 ws/wss 地址；启用远程桥时必填 |
| `YUNA_REMOTE_EXTENSION_ALLOWED_ORIGINS` | 空 | 扩展来源精确白名单，逗号分隔；为空时不启用额外限制 |
| `YUNA_REMOTE_EXTENSION_ATTESTATION_PUBLIC_KEYS` | 空 | Ed25519 受信公钥，逗号分隔 `keyId=base64url`；配置后强制签名 |
| `YUNA_REMOTE_EXTENSION_ATTESTATION_SHARED_SECRET` | 空 | HMAC-SHA256 受信密钥，逗号分隔 `keyId=base64url`，至少 32 字节 |
| `YUNA_BRIDGE_DATA_DIR` | `$YUNA_DATA_DIR/bridge` | 远程桥实例与凭据目录 |
| `YUNA_DOWNLOAD_DIR` | `./downloads` | 默认下载目录 |
| `YUNA_ALLOWED_DIRS` | 默认目录 | 允许写入的目录白名单，逗号分隔 |
| `YUNA_DELETE_MODE` | `permanent` | 任务文件删除模式：`permanent` 永久删除，`trash` 移入回收站；配置 `YUNA_TRASH_DIR` 时默认 `trash` |
| `YUNA_TRASH_DIR` | 空 | 回收站目录；配置后默认启用回收站模式，目录不可用时删除失败且保留源文件 |
| `YUNA_ARIA2_RPC_URL` | `http://127.0.0.1:6800/jsonrpc` | aria2 JSON-RPC 地址 |
| `YUNA_ARIA2_SECRET` | 空 | aria2 RPC 密钥 |
| `YUNA_ARIA2_TIMEOUT_MS` | `5000` | RPC 超时 |
| `YUNA_MAX_TASKS_PER_ADD` | `50` | 单次添加任务上限 |
| `YUNA_MAX_TASK_QUERY` | `200` | 单次查询上限 |
| `YUNA_MAX_TORRENT_UPLOAD_BYTES` | `33554432` | 原始种子上传上限（字节），区间 1 MiB ~ 256 MiB，非法值回退默认 |
| `YUNA_ALLOW_URL_SCHEMES` | `http,https,ftp,magnet` | 允许的下载协议 |
| `YUNA_DATA_DIR` | `./data` | 数据目录 |
| `YUNA_SETTINGS_FILE` | `$YUNA_DATA_DIR/server-settings.json` | 代理/Tracker 设置文件路径 |
| `YUNA_HISTORY_FILE` | `$YUNA_DATA_DIR/server-history.json` | 已停止任务历史 JSON 镜像路径 |
| `YUNA_HISTORY_DB_FILE` | 由 `YUNA_HISTORY_FILE` 派生同名 `.db` | SQLite 历史库路径 |
| `YUNA_TERMINAL_JOURNAL_FILE` | `$YUNA_DATA_DIR/terminal-finalize-journal.jsonl` | 终态 durable journal 路径 |
| `YUNA_MAX_HISTORY` | `1000` | 历史最大保留条数 |
| `YUNA_HISTORY_POLL_MS` | `10000` | 历史采集间隔（毫秒） |
| `YUNA_NOTICE_ENABLED` | `true` | 任务通知总开关 |
| `YUNA_NOTICE_TASK_COMPLETE` | `true` | 任务完成通知开关 |
| `YUNA_NOTICE_TASK_ERROR` | `true` | 任务失败通知开关 |
| `YUNA_NOTICE_SYSTEM` | `true` | 系统通知开关（engine/tracker/task-add） |
| `YUNA_NOTICE_PLUGIN` | `true` | 插件通知开关 |
| `YUNA_NOTICE_SILENT` | `false` | 通知静默模式：保留记录但不计入未读、默认不展示 |
| `YUNA_NOTICE_DURATION_SEC` | `5` | 系统与插件通知默认聚合去重时长（秒） |
| `YUNA_NOTICE_SILENT_HOURS_ENABLED` | `false` | 初始静默时段开关，Web UI 持久化偏好可覆盖 |
| `YUNA_NOTICE_SILENT_HOURS_START` | `22:00` | 初始静默时段开始时间 `HH:mm` |
| `YUNA_NOTICE_SILENT_HOURS_END` | `07:00` | 初始静默时段结束时间 `HH:mm`，支持跨越午夜 |
| `YUNA_NOTICE_UNREAD_BY_DEFAULT` | `true` | 新通知默认未读；关闭后新通知直接标记已读 |
| `YUNA_NOTICE_SILENT_UNREAD` | `true` | 静默通知保留未读状态 |
| `YUNA_NOTIFICATION_LIMIT` | `500` | 通知最大保留条数 |
| `YUNA_NOTIFICATION_RETENTION_DAYS` | `90` | 通知保留天数 |
| `YUNA_NAT_DIAGNOSTICS_FILE` | `$YUNA_DATA_DIR/nat-diagnostics.json` | NAT 诊断持久化文件；启动装配注入 `NatDiagnosticsStore` |
| `YUNA_GEOIP_DB_FILE` | `$YUNA_DATA_DIR/geoip-database.txt` | GeoIP 本地数据库路径；缺失或损坏时查询回退为 `none` |
| `YUNA_SPEED_LIMIT_TICK_MS` | `60000` | 限速日程重算周期；启动装配作为 `tickMs` 注入 |
| `YUNA_FFMPEG_PATH` | 自动探测 | Headless 媒体合并使用的 FFmpeg 路径；未设置时依次查找 PATH 与常见安装目录 |
| `YUNA_FFMPEG_SHA256` | 空 | 期望的 FFmpeg SHA-256；配置后 `/api/media/ffmpeg` 会返回 `verified` 或 `failed`，未配置时为 `unverified`。Headless 不校验 ffprobe，`YUNA_FFPROBE_*` 仅供桌面端 |
| `YUNA_FFMPEG_SIGNATURE` | 空 | Base64 发布签名；必须与 `YUNA_FFMPEG_PUBLIC_KEY` 配对，错误时校验失败 |
| `YUNA_FFMPEG_PUBLIC_KEY` | 空 | PEM 公钥文本或公钥文件路径；配置签名但缺少公钥时校验失败 |
| `YUNA_FFMPEG_SIZE_BYTES` / `YUNA_FFMPEG_MIN_BYTES` / `YUNA_FFMPEG_MAX_BYTES` | 空 | 精确大小或最小/最大字节数；未配置精确大小时默认最小 1 MiB |
| `YUNA_FFMPEG_RELEASE_METADATA` | 同目录 `ffmpeg-release.json` | 发布元数据路径，读取 `binaries.ffmpeg` 的摘要、签名与大小；ffprobe 条目仅桌面端使用 |
| `YUNA_WEB_DIR` | 自动探测 | Web UI 静态目录 |
| `YUNA_LOG_FILE` | 空 | 可选文件日志路径；留空不写文件，设置后按大小轮转 |
| `YUNA_LOG_MAX_BYTES` | `10485760` | 单个日志文件字节上限；非法值回退默认，区间 1 KiB ~ 1 GiB |
| `YUNA_LOG_MAX_FILES` | `5` | 保留的轮转文件数量，最多 100 |
| `YUNA_CLEANUP_ENABLED` | `true` | 是否启用残留清理（启动、定时与关闭前） |
| `YUNA_CLEANUP_RETENTION_DAYS` | `7` | 残留清理保留天数 |
| `YUNA_CLEANUP_INTERVAL_MS` | `21600000` | 残留清理间隔（毫秒），默认 6 小时 |
| `YUNA_HEADLESS_PLUGIN_ALLOW_UNSIGNED` | 空 | 设为 `1` 允许未签名插件安装/更新，仅用于迁移或测试 |
| `YUNA_PLUGIN_MARKET_URL` | 空 | 插件注册表市场索引地址；也可使用 `marketplace-source.json` |

> `YUNA_NAT_DIAGNOSTICS_FILE`、`YUNA_GEOIP_DB_FILE`、`YUNA_SPEED_LIMIT_TICK_MS`、`YUNA_LOG_*` 由 `config.ts` 解析并注入对应核心服务；NAS 模式还会读取 `YUNA_NAS_*` 并接管监听与身份校验。

> 文件日志与诊断包：启用 `YUNA_LOG_FILE` 后，结构化 JSON 日志在写入文件时仍复用同一套脱敏规则；达到 `YUNA_LOG_MAX_BYTES` 时轮转为 `server.log.1`、`server.log.2`…，超过 `YUNA_LOG_MAX_FILES` 的最旧文件被删除。写入失败只告警并降级控制台，不影响请求处理。`GET /api/diagnostics` 以附件形式返回 JSON 诊断包，日志尾部会再次脱敏，配置摘要不包含令牌、RPC 密钥或 Cookie；`GET /api/metrics` 返回稳定 JSON 指标，便于外部监控采集。两个接口均要求 operator/admin。

Web UI 已覆盖下载任务、媒体下载、历史记录、通知、插件、设置六个业务分区，并提供登录门与管理员分区：支持操作员令牌换取 HttpOnly 会话 Cookie、OIDC 跳转、LDAP 用户名/密码登录、退出登录，浏览器不再保存访问令牌；operator/admin 可查看用户与角色、会话撤销、审计日志。业务分区支持批量暂停/恢复/移动/重下/停止做种/删除文件、BT 文件选择、目录浏览、通知筛选与已读、插件安装/更新/启停/卸载/命令/诊断，以及代理、Tracker、限速、NAT/GeoIP 设置写入与诊断入口；所有操作按钮在请求期间保持禁用并显示处理中状态；支持跳转主内容、方向键切换标签、弹窗焦点圈定与恢复、可见焦点环、减少动效与高对比度媒体查询，并支持明暗/系统主题跟随与浏览器内主题选择持久化。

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
- OIDC 不加载第三方库；ID Token 仅接受 `RS256/ES256/PS256`，拒绝 `none` 与未知 `kid`，并校验 `iss/aud/exp/iat/nbf/nonce/azp`。客户端认证支持 `private_key_jwt` 与 mTLS，自定义 CA 与客户端证书均不写入公开摘要、日志或错误信息。
- OIDC/LDAP 证书与私钥可在启动时校验格式、证书链与配对关系；证书链失败返回 `OIDC_TLS_CERT_ERROR` / `LDAP_TLS_CERT_ERROR`，域名不匹配返回对应主机名错误，不降级为忽略校验。
- LDAP 错误对外统一脱敏，不透出服务端诊断文本、DN 或凭据；StartTLS 与 LDAPS 均按配置校验证书链，并可选用客户端证书。
- OIDC 刷新令牌与访问令牌过期时间随会话保存；刷新失败撤销本地会话，登出尽力调用 IdP 撤销端点。SCIM 与实时目录同步未实现，接口与文档明确返回不支持。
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

优雅关闭：

- `SIGTERM` / `SIGINT` 共用 `src/server/lifecycle.ts` 的幂等编排；重复信号不会重复执行清理。
- 关闭顺序固定为 HTTP/SSE/WS、定时器、最后一次历史采集、终态 journal `fsync`、aria2 RPC、插件、媒体 FFmpeg 子进程、SQLite、NAS socket。
- 关闭前会等待 `captureHistory` 完成并压缩终态 journal；重启回放后活动与传输统计保持一致。
- 媒体任务存储与 FFmpeg 子进程在关闭时一并等待或强制终止；默认 8 秒超时后退出，避免悬挂子进程。

```bash
# 发送优雅关闭信号
kill -TERM <pid>

# 崩溃后查看终态 journal 是否已回放（重启日志）
docker compose logs --tail=200 server | grep -E "journal|媒体任务恢复"
```

Docker：

完整的前置条件、密钥生成、目录权限、健康检查、升级回滚与排障以 [`docs/download-center-operations.md`](./download-center-operations.md) 第 3 节为准；这里只保留最小启动命令。

```bash
cp .env.example .env
# 修改 .env 中的 ARIA2_SECRET 与 YUNA_AUTH_TOKEN
docker compose up --build
```

打开 `http://<NAS_IP>:17800`，输入 `YUNA_AUTH_TOKEN` 后即可查看与添加任务。

> `.env.example` 为内网直连预置 `YUNA_ALLOW_INSECURE_PUBLIC=1`；公网部署请配置 TLS 或可信反代，并把该值改为 `0`。

## 7. NAS 部署骨架

完整的安装、权限、健康检查、卸载与回滚步骤以 [`docs/download-center-operations.md`](./download-center-operations.md) 第 4 节和平台 README 为准；本节只保留 NAS 模式边界与接口。

- 端口：仅暴露 `17800`；aria2 的 `6800` 只在 compose 内部网络使用。
- 卷：`./downloads` 映射下载目录，`./data/aria2` 保存 aria2 会话文件，`./data/server` 保存代理/Tracker 设置与下载历史。
- 架构：ARM64/x86_64 均可使用 `node:24-bookworm-slim`，aria2 由 Debian 包提供。
- 反向代理：如需 HTTPS，在 NAS 网关或反向代理中终止 TLS，并把 `17800` 作为上游。
- 权限：`Dockerfile` 以 `node` 用户运行，通常对应 UID/GID `1000:1000`；宿主机需把 `downloads`、`data/aria2`、`data/server` 调整为该用户可写，或在 compose 中为 `server` 与 `aria2` 覆盖 `user: "<uid>:<gid>"`。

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
- `GET|HEAD /api/nas/tasks/:gid/files/:index/content?disposition=`：流式下载或内联打开任务输出文件。

任务文件内容接口先校验任务归属、授权根目录、真实路径、符号链接与 `readable` ACL，再以流式响应返回文件。仅支持单段 `Range: bytes=...`；目录、特殊文件、越界路径、缺失文件与非法范围分别返回 `400/403/404/416`。`disposition=attachment`（默认）强制下载，`disposition=inline` 仅对文本、图片、音视频与 PDF 等安全类型内联，HTML、SVG、脚本等类型自动降级为附件，并统一附带 `X-Content-Type-Options: nosniff` 与 `Content-Security-Policy: sandbox`。Web UI 任务检查器的「文件」页提供「打开」「下载」操作。

目录与文件校验会规范化绝对路径、拒绝 `..`、校验真实路径、拒绝符号链接，并叠加平台 ACL；平台 API 失败时拒绝访问。Synology/fnOS 原生的安装、权限、健康检查、卸载与回滚边界见 `deploy/nas/synology/README.md` 与 `deploy/nas/fnos/README.md`。

## 8. 已知限制与下一阶段

1. **现有 handler 仍依赖 Electron 单例**：`Aria2Application`、`ConfigManager`、`EngineClient` 需要先抽出 `RuntimePaths`、`SettingsStore`、`NoticeSink` 接口，才能让 Electron handler 与 Headless 共用。
2. **BT/Magnet 主链路与存储操作已落地**：当前支持种子/Metalink 添加、infoHash 去重、输出冲突拒绝、批量暂停/恢复/删除、等待队列移动、重加/重下、停止做种、受目录白名单约束的文件删除，以及 `move/locate/recheck` 存储操作、JSON 操作 journal 与启动恢复；种子按 infoHash 原子写入 `$YUNA_DATA_DIR/aria2/torrents/`，重启后按需加载。仍未迁移：磁力元数据预取事件流（Headless 仅提供轮询就绪信号）与桌面端通知；外部插件运行时已在第 10 节落地。JSON 通道仍受全局 100KB 请求体与 64KiB 解码上限约束；大种子改走 `POST /api/tasks/torrent` 原始二进制通道（默认 32 MiB，可配置）。
3. **SQLite 历史与通知已落地 Headless**：任务终态、活动、传输统计与通知均持久化到 SQLite，启动时从 JSON 幂等迁移，`better-sqlite3` ABI 不匹配时回退 `node:sqlite`，两者不可用则降级 JSON。通知偏好 UI 已支持启用、完成、失败、系统、插件、静默、聚合时长、静默时段与未读策略，并接入插件通知与 Tracker 同步失败的系统通知；尚未迁移：桌面端系统通知通道与跨进程通知总线。NAT 诊断、GeoIP 与限速服务已在启动装配中创建、注入并挂载到 `/api`，环境变量由 `config.ts` 解析。
4. **多用户/权限模型**已落地 OIDC/LDAP 登录、用户/角色/租户、可撤销会话、审计、任务/历史/通知归属隔离，以及 Web UI 登录门与 operator/admin 管理页。企业认证已补齐自定义 CA/LDAPS 证书链、`private_key_jwt`、mTLS、OIDC 刷新令牌与登出撤销；仍有限制：任务归属仅覆盖经 Headless API 创建的任务，直接写入 aria2 或特性上线前的任务默认归操作员；分组映射在登录时解析，SCIM 2.0 与实时目录同步不实现；真实企业 IdP 矩阵联调仍保留验证项。
5. **TLS**：已支持内置 HTTPS；反向代理仍可用于 WebSocket/大流量卸载，二者不要同时终止。
6. **MDXP**：已实现自有协议的任务管理子集，尚未覆盖媒体提取、目录枚举、任务 reveal 等桌面专属能力。

下一阶段建议顺序：先抽出配置与路径接口 → 让现有 handler 依赖 `DownloadCore` → 增加历史筛选、活动明细与 MDXP 媒体能力。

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
| GET | `/api/media/:id/segments` | 列出任务目录内可手动合并的分片；任务正在写入时拒绝 |
| POST | `/api/media/:id/merge` | 按 `segments` 顺序手动合并分片；body 支持 `segments`、`filename` |
| POST | `/api/media/clean` | 清理已结束任务记录，不删除输出文件 |
| GET | `/api/media/ffmpeg` | 查询 FFmpeg 是否可用、路径、来源与校验状态 `verification` |

手动合并按请求中的 `segments` 顺序拼接分片，并在完成后校验输出字节数等于分片总字节数；目标文件已存在时自动改用 `名称 (1).扩展名`，不覆盖已有文件。任务处于 `queued`、`downloading` 或 `merging` 时拒绝合并；分片必须位于任务目录内且格式受支持。合并失败会清理未完成输出，可直接重试。

创建成功返回 `202 { task }`，任务后台执行；`task` 字段包含 `status`、`progress`、`downloadedBytes`、`segmentsTotal`、`segmentsCompleted`、`outputPath`、`error` 与 `failureReason`。

`/api/media/ffmpeg` 的 `verification` 包含 `status`（`verified` / `unverified` / `failed`）、`issues`、`digestConfigured`、`signatureChecked` 与 `trust`。未提供摘要或签名时只报告 `unverified`；校验失败时 `available` 仍表示二进制存在，但调用方应结合 `verification.status` 决定是否继续。macOS 下 `trust.requiresUserAction` 为真时需用户在系统设置中确认隔离或信任，服务不会自动清除隔离属性。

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
- `MEDIA_MERGE_ACTIVE`：任务仍在写入，或所选分片是正在写入的输出文件。
- `MEDIA_MERGE_EMPTY` / `MEDIA_MERGE_LIMIT` / `MEDIA_MERGE_DUPLICATE`：未选择分片、数量超限或重复选择。
- `MEDIA_MERGE_PATH_ESCAPE`：分片或输出路径超出任务目录。
- `MEDIA_MERGE_SEGMENT_MISSING` / `MEDIA_MERGE_SEGMENT_INVALID`：分片不存在、为空或不是普通文件。
- `MEDIA_MERGE_UNSUPPORTED`：分片或输出扩展名不受支持。
- `MEDIA_MERGE_OUTPUT_SIZE_MISMATCH` / `MEDIA_MERGE_FAILED`：输出大小校验失败或合并执行失败，可重试。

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
curl -s -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  http://127.0.0.1:17800/api/media/<id>/segments
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"segments":["part-0.ts","part-1.ts"],"filename":"movie-merged.ts"}' \
  http://127.0.0.1:17800/api/media/<id>/merge
```

### 9.2 依赖注入与接线

`createMediaService` 接收 `directoryPolicy`，并可注入以下依赖：`taskStore`、`segmentEngine`、`ffmpegPath`、`ffmpegRunner`、`mergeRunner`、`now`、`probeManifest`、`resolvePlan`、`allowPrivateHosts`、`resolveHost`、`limits`、`onFinished`、`recoverInterrupted`。

- `directoryPolicy`：复用 `src/server/core/directoryPolicy` 的目录白名单与真实路径校验。
- `taskStore`：JSON 任务持久化；未注入时仅内存保存。启动装配使用 `createJsonMediaTaskStore($YUNA_DATA_DIR/media-tasks.json)`。重启后 `queued`、`downloading`、`merging` 任务自动重新排队并删除旧输出，`paused` 保持暂停，`completed`、`failed`、`cancelled` 不恢复；恢复失败会记录 `error` 与 `failureReason`。`recoverInterrupted: false` 可关闭自动恢复。
- `segmentEngine`：默认 HTTP 分段引擎，支持 Range、超时、取消与单分片大小限制；测试可注入假实现。
- `ffmpegPath` / `ffmpegRunner`：显式传 `null` 表示 FFmpeg 缺失；缺省时按 `YUNA_FFMPEG_PATH`、PATH、常见目录解析。
- `allowPrivateHosts` / `resolveHost`：默认拒绝私网与 DNS 解析到私网的地址；仅在可信内网部署时通过构造选项显式开启，当前启动装配未开启。
- 恢复语义：任务响应保留 `interrupted` 与 `failureReason`；自动恢复开始时清理旧输出并重置分片进度，恢复失败继续返回 `failed`，不新增错误码。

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
pnpm exec jest src/server/__tests__/mediaProbe.test.ts src/server/__tests__/mediaService.test.ts src/server/__tests__/mediaServiceControls.test.ts src/server/__tests__/mediaRecovery.test.ts src/server/__tests__/mediaRoutes.test.ts --runInBand
pnpm exec eslint "src/server/core/media/**/*.ts" "src/server/routes/media.ts" "src/server/__tests__/mediaProbe.test.ts" "src/server/__tests__/mediaService.test.ts" "src/server/__tests__/mediaServiceControls.test.ts" "src/server/__tests__/mediaRecovery.test.ts" "src/server/__tests__/mediaRoutes.test.ts" "src/server/__tests__/helpers/mediaHarness.ts"
```

## 10. 外部插件运行时（Headless P3）

插件实现位于 `src/server/core/plugins`，路由由 `createPluginsRouter({ plugins })` 导出。运行时复用桌面外部插件的 QuickJS 沙箱、清单与权限语义，但显式解耦 Electron：不引用 `app.getPath`、`shell`、`safeStorage` 或 nodeServer 单例。

### 10.1 安装与信任

- 支持目录、`.zip`、`.yunaext` 安装；包内必须有 `plugin.json`，清单基础字段与桌面外部插件一致（`apiVersion: 2`、`id`、`version`、`hooks`、`permissions`、`optionalPermissions`、`config`、`engines`、`hostPermissions`、`main`、`rules`、`commands`）。非 `.zip`/`.yunaext` 的插件包扩展名直接拒绝。
- `commands` 在桌面字段基础上扩展 `public`、`params`、`result`：`public` 默认 `false`；`params`/`result` 为受控 JSON Schema 子集（object/array/string/number/integer/boolean、required、additionalProperties、items、min/max、enum），拒绝未知关键字与危险属性名。
- 新安装与更新默认必须提供 Ed25519 签名 `plugin.sig`，签名载荷绑定 `keyId + id + version + digest`，摘要排除 `plugin.sig` 本身。仅测试或显式迁移场景可通过管理器构造参数 `allowUnsigned: true` 或环境变量 `YUNA_HEADLESS_PLUGIN_ALLOW_UNSIGNED=1` 放开。
- 签名策略只作用于安装与更新；升级前已持久化且带未签名记录的插件仍会加载，并在诊断中标记为未签名，便于逐步迁移。
- 安装与更新来源支持四类，同一请求只能提供其一：`sourcePath`（服务器本地目录、`.zip`、`.yunaext`）、`url`（远程下载）、上传（raw `zip`/`yunaext`）、`registry`（已配置市场源中的标识与版本）。所有来源最终都进入同一解包、清单解析、签名校验、暂存与原子替换链路。
- URL 来源仅允许 `http`/`https`，拒绝凭据、本地与私网地址；最多跟随 5 次重定向，单包上限 32 MiB，下载临时文件写入插件暂存目录，安装结束或失败后删除。
- 上传来源使用 `POST /api/plugins/install/upload` 与 `POST /api/plugins/:pluginId/update/upload`，请求体为 `application/zip`、`application/x-zip-compressed`、`application/x-yunaext` 或 `application/octet-stream`；`filename` 查询参数必填，只允许基础文件名与 `.zip`/`.yunaext` 扩展名，单包上限 32 MiB，超限返回 413。
- 注册表来源只接受插件标识与可选版本，禁止传入本地路径；市场索引地址来自 `marketplace-source.json` 或 `YUNA_PLUGIN_MARKET_URL`，索引签名与包摘要均复用现有市场信任锚；`allowUnsigned: true` 进入迁移兼容模式时同样放开未签名索引，但插件包签名仍按当前策略执行。
- 失败回滚：下载或解包失败不创建安装目录；已移动到版本目录后注册或持久化失败会删除该目录并清理空插件父目录，不留下半安装状态。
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

各方法均返回被隔离的 `errors`，调用方无需 `try/catch` 单个插件。当前启动装配中，任务路由在 `core.addTasks` 前调用 `dispatchBeforeCreate`；`src/server/index.ts` 的终态回调在任务进入 `complete`/`error` 时调用 `dispatchAfterComplete`/`dispatchOnError`，再经 finalize journal 应用改名；`handleTaskSnapshot` 作为统一入口供其他装配复用，当前启动装配未使用。`src/server/core/downloadCore` 不包含任何插件硬编码。

```ts
const manager = createHeadlessPluginManager({
  baseDir: path.join(config.dataDir, 'plugins'),
  notify: (pluginId, event) => {
    const now = Date.now();
    historyStore.emitNotification({
      sourceKey: `plugin:${pluginId}:${event.title}:${now}`,
      category: 'plugin',
      severity: event.level ?? 'info',
      title: event.title,
      body: event.body,
      gid: '',
      createTime: now,
    });
  },
});

const before = await manager.dispatchBeforeCreate({
  taskType: 'uri',
  uris,
  saveDir: dir,
  options,
});
const gids = await core.addTasks({ ...before.request, uris: before.request.uris });

// 若使用统一入口，可在任务进入终态后调用；当前启动装配直接调用 dispatchAfterComplete/dispatchOnError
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

路由工厂只导出 `createPluginsRouter(deps)` 与 `PluginsRouteService`/`PluginsRouteDeps` 接口，不修改全局 `app`。当前装配由 `createApp` 在 `app.use('/api', auth)` 之后把插件路由加入受保护路由，并对 `/api/plugins` 施加 `operator/admin` 守卫；路由工厂本身不负责鉴权。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/plugins` | 列出已安装插件 |
| GET | `/api/plugins/diagnostics` | 诊断快照：信任根、签名策略、完整性、签名、权限风险、最近日志 |
| GET | `/api/plugins/:pluginId` | 插件详情 |
| POST | `/api/plugins/install` | 安装，body：`{ sourcePath \| url \| registry, requireConsent?, confirm?, grants? }`，三选一 |
| POST | `/api/plugins/install/upload` | 安装上传包，raw zip/yunaext，查询参数 `filename`、`requireConsent?`、`confirm?`、`grants?` |
| POST | `/api/plugins/:pluginId/update` | 更新，body 同安装 |
| POST | `/api/plugins/:pluginId/update/upload` | 更新上传包，参数同上 |
| DELETE | `/api/plugins/:pluginId` | 卸载并清理插件数据 |
| POST | `/api/plugins/:pluginId/enable` | 启用 |
| POST | `/api/plugins/:pluginId/disable` | 停用 |
| POST | `/api/plugins/commands/execute` | 执行公开命令，body：`{ name, args }` |

错误码：`PLUGIN_INVALID_MANIFEST`、`PLUGIN_ENGINE_INCOMPATIBLE`、`PLUGIN_SIGNATURE_MISSING`、`PLUGIN_SIGNATURE_UNTRUSTED`、`PLUGIN_SIGNATURE_INVALID`、`PLUGIN_TRUST_ROOT_INVALID`、`PLUGIN_SOURCE_INVALID`、`PLUGIN_SOURCE_UNSUPPORTED_URL`、`PLUGIN_SOURCE_TOO_LARGE`、`PLUGIN_SOURCE_DOWNLOAD_FAILED`、`PLUGIN_SOURCE_REDIRECT_LIMIT`、`PLUGIN_UPLOAD_INVALID_NAME`、`PLUGIN_UPLOAD_TOO_LARGE`、`PLUGIN_UPLOAD_EMPTY`、`PLUGIN_REGISTRY_UNAVAILABLE`、`PLUGIN_REGISTRY_ENTRY_NOT_FOUND`、`PLUGIN_REGISTRY_REVOKED`、`PLUGIN_REGISTRY_PACKAGE_MISSING`、`PLUGIN_ALREADY_INSTALLED`、`PLUGIN_NOT_INSTALLED`、`PLUGIN_VERSION_CONFLICT`、`PLUGIN_CONSENT_REQUIRED`、`PLUGIN_DISABLED`、`PLUGIN_COMMAND_NOT_FOUND`、`PLUGIN_COMMAND_NOT_PUBLIC`、`PLUGIN_COMMAND_RATE_LIMITED`、`PLUGIN_COMMAND_DEPTH_EXCEEDED`、`PLUGIN_COMMAND_INVALID_ARGUMENTS`、`PLUGIN_COMMAND_INVALID_RESULT`、`PLUGIN_COMMAND_FAILED`、`PLUGIN_TIMEOUT`、`PLUGIN_CAPABILITY_UNAVAILABLE`、`PLUGIN_STORE_FAILED`。

```bash
# 本地路径安装并确认权限
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"sourcePath":"/plugins/demo","requireConsent":true,"confirm":true}' \
  http://127.0.0.1:17800/api/plugins/install

# URL 下载安装
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://plugins.example.com/demo.zip"}' \
  http://127.0.0.1:17800/api/plugins/install

# 上传包安装
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/zip" \
  --data-binary @demo.zip \
  "http://127.0.0.1:17800/api/plugins/install/upload?filename=demo.zip"

# 注册表安装（先配置 marketplace-source.json 或 YUNA_PLUGIN_MARKET_URL）
curl -s -X POST -H "Authorization: Bearer $YUNA_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"registry":{"id":"demo.plugin","version":"1.0.0"}}' \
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

- 当前不包含远程插件市场浏览、自动更新或跨插件命令调用宿主操作，也不包含插件级定时器；注册表安装只按已知标识与版本取包，不提供搜索、分页或任意索引地址覆盖；命令只通过 `yuna.commands.register` 暴露。
- `http` 能力不会绕过 `hostPermissions`；未声明网络作用域时拒绝访问。
- 签名校验、完整性复核、权限差异与可选权限语义复用桌面纯逻辑；Electron 专属的 `safeStorage`、用户数据目录与 FFmpeg 管理器已替换为 Headless 实现；插件通知转发到 Headless 通知 sink（写入 Web UI 通知），不接桌面系统通知通道。
- 定向测试：

```bash
pnpm exec jest src/server/__tests__/plugins.manifest.test.ts src/server/__tests__/plugins.signature.test.ts src/server/__tests__/plugins.lifecycle.test.ts src/server/__tests__/plugins.runtime.test.ts src/server/__tests__/plugins.commands.test.ts src/server/__tests__/plugins.routes.test.ts src/server/__tests__/plugins.sources.test.ts --runInBand
pnpm exec eslint "src/server/core/plugins/**/*.ts" "src/server/routes/plugins.ts" "src/server/routes/pluginInstall.ts" "src/server/routes/pluginInstallSource.ts" "src/server/__tests__/plugins.*.test.ts" "src/server/__tests__/helpers/pluginFixtures.ts"
```
