# Headless Server / Docker / NAS / Web UI（Phase 2-B）

本阶段目标是在不依赖 Electron 主进程的前提下，提供可运行的下载服务骨架：Express HTTP、健康检查、任务列表/详情/添加/取消、下载目录策略、配置读取，以及无构建依赖的 Web UI。Phase 2-B 补齐任务详情与 BT 文件选择能力。服务直接对接 aria2 JSON-RPC，不使用 mock 数据。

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
│   └── uriPolicy.ts             # 协议白名单与地址校验
├── middleware/                  # 鉴权、安全头、错误处理、异步包装
├── routes/                      # health / config / tasks
└── web/                         # 无构建依赖 HTML/CSS/JS
```

## 3. API

所有业务接口默认要求访问令牌；健康检查公开。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 服务与 aria2 可达性 |
| GET | `/api/config` | 脱敏配置快照 |
| GET | `/api/stats` | 全局下载/上传速度与任务计数 |
| GET | `/api/tasks?status=all&offset=0&limit=100` | 任务列表，status 支持 `all/active/waiting/stopped` |
| GET | `/api/tasks/:gid` | 单个任务详情，含 BT 字段 |
| POST | `/api/tasks` | 添加任务，body：`{ uris, dir?, out?, options? }` |
| POST | `/api/tasks/pause-all` | 暂停全部活动与等待任务 |
| POST | `/api/tasks/resume-all` | 恢复全部已暂停任务 |
| POST | `/api/tasks/clear-stopped` | 清理全部已停止任务记录 |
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

## 4. 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `YUNA_SERVER_HOST` | `127.0.0.1` | 监听地址；非回环地址必须设置令牌 |
| `YUNA_SERVER_PORT` | `17800` | 服务端口 |
| `YUNA_AUTH_TOKEN` | 空 | 访问令牌；非本机绑定时强制要求 |
| `YUNA_DOWNLOAD_DIR` | `./downloads` | 默认下载目录 |
| `YUNA_ALLOWED_DIRS` | 默认目录 | 允许写入的目录白名单，逗号分隔 |
| `YUNA_ARIA2_RPC_URL` | `http://127.0.0.1:6800/jsonrpc` | aria2 JSON-RPC 地址 |
| `YUNA_ARIA2_SECRET` | 空 | aria2 RPC 密钥 |
| `YUNA_ARIA2_TIMEOUT_MS` | `5000` | RPC 超时 |
| `YUNA_MAX_TASKS_PER_ADD` | `50` | 单次添加任务上限 |
| `YUNA_MAX_TASK_QUERY` | `200` | 单次查询上限 |
| `YUNA_ALLOW_URL_SCHEMES` | `http,https,ftp,magnet` | 允许的下载协议 |
| `YUNA_WEB_DIR` | 自动探测 | Web UI 静态目录 |

Web UI 支持全局速度/任务计数、添加任务、单任务与全局暂停/恢复、删除与清理记录；所有操作按钮在请求期间保持禁用并显示处理中状态。

## 5. 安全模型

- 默认只绑定 `127.0.0.1`，本机可免密；绑定 `0.0.0.0` 时没有令牌会直接拒绝启动。
- 令牌使用常量时间比较，支持 Bearer 与 `x-yuna-token`。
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
node dist-server/index.js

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
- 卷：`./downloads` 映射下载目录，`./data/aria2` 保存会话文件。
- 架构：ARM64/x86_64 均可使用 `node:24-bookworm-slim`，aria2 由 Debian 包提供。
- 反向代理：如需 HTTPS，在 NAS 网关或反向代理中终止 TLS，并把 `17800` 作为上游。
- 权限：容器内以 root 运行以便写入挂载目录；如 NAS 需要指定 UID/GID，可在 compose 中增加 `user: "1000:1000"` 并调整目录权限。

## 8. 已知阻塞与下一阶段

1. **现有 handler 仍依赖 Electron 单例**：`Aria2Application`、`ConfigManager`、`EngineClient` 需要先抽出 `RuntimePaths`、`SettingsStore`、`NoticeSink` 接口，才能让 Electron handler 与 Headless 共用。
2. **BT/Magnet 全链路未完全迁移**：Phase 2-B 已支持任务详情中的 BT 字段与 `select-file` 文件选择；磁力元数据预取、BT 输出冲突预留、历史库与插件钩子仍待后续阶段迁移。
3. **下载完成通知、SQLite 历史、Tracker 同步、代理与 NAT 诊断**仍绑定桌面端，未纳入 Headless。
4. **多用户/权限模型**未实现：当前为单令牌、单租户。
5. **TLS**未内置：建议通过反向代理提供 HTTPS，或在后续阶段增加证书配置。

下一阶段建议顺序：先抽出配置与路径接口 → 让现有 handler 依赖 `DownloadCore` → 迁移 BT/Magnet 元数据与历史存储 → 增加可选 TLS 与多用户令牌。
