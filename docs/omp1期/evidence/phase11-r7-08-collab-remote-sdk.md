# 第十一轮 R7-08：协作 / 远程会话 / wire/SDK 协议可搬运逻辑探索

> 角色：第十一轮 OMP 同步第七轮（R7）探索代理 R7-08。
> 上游只读：`D:\code\oh-my-pi`，tag `v19.2.1`（`b55cd1bb`）→ `v19.4.0`（`b28a3d93`）；分析 HEAD `2c974c4c`（`v19.4.1`，未发版，不采用）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，HEAD `03e9729d1`；`package.json:6` 依赖 `@oh-my-pi/pi-coding-agent@19.2.1`）。
> 性质：**只读审计 + 只写本文件**。未改业务代码、未改上游、未提交、未运行 build/test/install。下游工作区存在其他会话改动，本文件不触碰。
> 输入：`66` §4、`67` §6、`phase11-r5-05-api-breaking.md`（§3.5 wire 兼容、§5.4 传递依赖 N/A）、`phase11-r6-11-conformance-matrix.md`（§4 N/A 依据、矩阵 #74/#86）。
> 日期：2026-12-03。

---

## 1. 结论摘要

1. **包级 N/A 结论仍然成立，但需要按「文件级」细化**：66/67/R6-11 将 `collab-web`、`metaharness`、`packages/tui`、CLI/RPC 整体判为 N/A 无可验证层面均成立；但 `packages/wire` 与 `collab-web/src/lib` 中确有**与 UI/终端解耦的纯协议/纯逻辑**（重连退避、自动重加入预算、条目树锚点重链、背压队列），本轮识别 **8 个候选**，其中 **2 个建议立即搬运**（均为小体量纯逻辑）、**4 个待评估/条件搬运**、**1 个暂缓**。
2. **下游协作是自研独立实现，不消费上游 collab/wire 包**：下游 `src/main/utils/aiRuntime/ide/collab/` 已具备协议编解码、密封、快照分块、op 日志、relay 双角色、权限状态机（`protocolCore.ts`/`cryptoCore.ts`/`snapshotCore.ts`/`opLogCore.ts`/`relayClientCore.ts`/`roomCore.ts`）。因此不能整包搬运，只能抽取**协议无关的纯逻辑**回灌。
3. **R7-08 真正的搬运点集中在两个上游增量**（19.2.1→19.4.0）：
   - `packages/wire/src/relay-retry.ts`（新增，±25% 抖动退避，被 host/guest 共用）；
   - `packages/coding-agent/src/collab/relay-client.ts`（条数上限改为纯字节预算 + per-entry overhead + 按 charge 逐出最重 peer）。
   另有 `host.ts` 的条目树锚点重链（19.4.0 新增）属纯树遍历，但下游当前无消费者，判「条件搬运」。
4. **RPC/SDK 语言绑定、protocol v2 `rpc_chunk`、host tools/URIs、`clear_context`、AIU、ACP agent-server、daemon 协议**：下游不启动/驱动 `omp --mode rpc`，其 ACP 为「客户端」而非「agent 端」，IPC 走自研 nodeServer（Express POST），故判 N/A，并给出可验证依据（§5）。
5. **下游协作目前是只读观察模型**：下游协议只有 `welcome/snapshot-chunk/op/state/bye/error` 下行与 `hello/resync` 上行，`collabRpc` 动作集无 `prompt/abort/agent-cmd`（`collabRpc.ts:146-361`），guest `readOnly` 固定 true（`relayGuestSession.ts:83`）。上游的写令牌与 guest 控制通道属**能力缺口**，非纯逻辑，本轮不搬。

---

## 2. 上游能力盘点

### 2.1 包与文档分布

| 区域 | 内容 | 关键证据 |
|---|---|---|
| `packages/wire` | 纯 JSON 协议契约：collab 帧、TSP、Tape、stream、skillshare、envelope/link、`RelayRetry` | `wire/README.md:1-31`；`wire/src/index.ts:1-686`；`wire/src/relay-retry.ts:1-33` |
| `packages/collab-web` | 浏览器 guest（协议客户端）+ 工具渲染 + 本地 relay/mock host | `collab-web/src/lib/client.ts:1-738`、`socket.ts:1-218`、`codec.ts:1-35`、`jsonl.ts:1-22` |
| `packages/coding-agent/src/collab` | host/guest 权威实现、AES-GCM、relay 背压队列、本机 host 注册表 | `collab/host.ts:1-1568`、`relay-client.ts:1-946`、`crypto.ts:1-40` |
| `packages/metaharness` | 基准/实验/任务集（scope/edit/compaction bench），无产品运行时 | `metaharness/README.md`、`src/{benchmarks,experiments,runner}.ts` |
| `sdk/{go,python,rust}` | `omp --mode rpc` 的三种语言客户端（生成 + 手写传输） | `sdk/go/omp-rpc/README.md:1-170`、`sdk/python/omp-rpc/README.md:1-535`、`sdk/rust/omp-rpc/README.md:1-120` |
| `packages/coding-agent/src/modes/rpc` | JSONL RPC 协议、protocol v2 `rpc_chunk`、host tools/URIs、`clear_context` | `docs/rpc.md:1-1892`、`modes/rpc/wire/*`、`modes/rpc/host-request.ts:1-57` |
| `packages/coding-agent/src/modes/acp` | **ACP agent 端**（把 omp 暴露给 ACP 客户端） | `modes/acp/acp-agent.ts:1-3596` |
| `packages/coding-agent/src/daemon` | 进程单元/守护协议（open/stop/detach/logs） | `daemon/protocol.ts:1-311` |
| `docs/collab.md` / `docs/stream.md` / `docs/sdk.md` | 协作、终端直播、进程内 SDK | `collab.md:1-203`、`stream.md:1-109`、`sdk.md:1-492` |

### 2.2 collab 协议（hub 权威、guest 不 peer）

- 传输：AES-256-GCM 密封帧 + 明文 `[4B uint32 BE peerId][sealed]` 信封，relay 只看到路由前缀与密文（`packages/wire/src/index.ts:448-473`；`collab-web/src/lib/link.ts:1-24`）。
- 版本：`COLLAB_PROTO = 3`（v1 内联 entries → v2 welcome 元数据 + `snapshot-chunk` → v3 `ui-request`/`ui-response`）（`wire/src/index.ts:421-433`）。
- 帧：host→guest `welcome`/`snapshot-chunk`/`entry`/`event`/`state`/`bus`/`agents`/`ui-request`/`ui-request-end`/`transcript`/`bye`/`error`；guest→host `hello`/`prompt`/`abort`/`resume`/`deliver-queue`/`agent-cmd`/`fetch-transcript`/`ui-response`（`coding-agent/src/collab/protocol.ts:63-106`；`docs/collab.md:191-201`）。
- 权限：全量链接 = 32B 房间密钥 + 16B 写令牌（可 prompt/abort/agent-cmd），只读链接 = 裸 32B 密钥；host 校验写令牌并拒绝只读 peer（`wire/src/index.ts:480-501`；`docs/collab.md:111-146`）。
- 重连接入：`takeAutoRejoin`（5 分钟内最多 3 次自动 rejoin）+ 30s welcome 超时 + 30s 每快照块进度超时（`wire/src/index.ts:487-501`；`collab-web/src/lib/client.ts:80-84,299-320,362-368`）。
- 条目树：host 广播 durable entry 前把 `parentId`/`activeLeafId` 重链到「guest 能收到的最近祖先」，越过 `/clear` 边界置空并做环检测（`collab/host.ts:135-176,620-628,980-988`；`docs/collab.md:194`）。

### 2.3 wire 增量与共用件

- `RelayRetry`：新增共享退避类，1s 起、30s 封顶、±25% 抖动；host 与 web guest 共用（`wire/src/relay-retry.ts:1-33`；`collab/relay-client.ts:15,125,937`；`collab-web/src/lib/socket.ts:10,42,213`）。
- relay 背压队列（19.4.0 重写）：仅 16MiB 字节预算 + 每项 1024B overhead，**取消条数上限**，按 charge 逐出最重 peer（单 peer ≤32），避免大快照占队首时条数上限饿死实时帧（`collab/relay-client.ts:56-75,384-400,418-426,441-452`）。
- 加密提取：`sealText`/`openText` 抽到 `pi-utils/aes-gcm`，host 与 web 共用（`collab/crypto.ts`、`collab-web/src/lib/codec.ts` 的 19.4.0 版本）。

### 2.4 RPC / SDK / ACP / daemon 边界

- RPC：自定义 JSONL（非 JSON-RPC 2.0），stdin 命令 + stdout ready/response/event，`id` 相关；protocol v2 用 `rpc_chunk` 重组 >1MiB 逻辑帧，stdin 64MiB 上限、非 UTF-8 拒绝（`docs/rpc.md:1-85`）。
- SDK：进程内 `createAgentSession`（`docs/sdk.md:1-492`）；RPC 是三语言跨进程绑定（`sdk/*/README.md`）。
- ACP：上游 `modes/acp` 是 **agent 端**，19.4.0 变更含 `<booldeck>` 表单卡、AIU 成本、模型注册后台刷新、取消原因（`acp-agent.ts` diff）。
- daemon：`DaemonOp` 增 `detach`（移出被收养的 proc 单元但不停进程），units/logs 语义调整（`daemon/protocol.ts:110-180`）。

---

## 3. 下游现状

### 3.1 多窗口 / 多会话 / 远程

- Electron 多窗口 + 每窗口渲染进程（`features/yuna`）+ 主进程 nodeServer（Express POST，`src/main/utils/nodeServer/`）承载渲染↔主通信。
- 会话/终端：`aiRuntime/ide/session`、`terminalSession`（PTY）、`remoteTerminal`（WS 令牌）、`ssh`、`team`、`irc`、`subagents`。
- 窗口广播有去重节流：`windowBroadcast/throttlePolicies.ts`、`windowBroadcastCenter.ts`。

### 3.2 协作能力（自研，非上游 collab）

- 路由：`IdeCollabRpc = '/ide/collab/rpc'`、`IdeCollabEvents = '/ide/collab/events'`（`nodeServer/consts/router.ts:1462,1464`）。
- 主进程核心在 `src/main/utils/aiRuntime/ide/collab/`：
  - 编解码/校验：`protocolCore.ts:1-42`、`protocolFrameValidate.ts`、`types.ts`（`COLLAB_PROTOCOL_VERSION=1`、`COLLAB_MAX_FRAME_BYTES=1MiB`）；
  - 加密：`cryptoCore.ts:79-102`（Node `aes-256-gcm`，`base64(iv+ciphertext+tag)`，scrypt 口令派生 + HMAC verifier）；
  - 快照：`snapshotCore.ts:44-83` 分块、`:116-180` 乱序/摘要校验；
  - 增量：`opLogCore.ts:16-20`（500 ops / 256KiB，超出推进 `baseSeq` 触发 resync）、`:112-118`；
  - 队列：`queueCore.ts:16-19`（`maxFrames=32` + `maxBytes=1MiB`），超限丢增量并标记 `resyncRequired`；
  - relay：`relayClientCore.ts:118-121`（500ms 起 / 15s 封顶 / **无抖动**）、`:599-617`；
  - guest：`relayGuestSession.ts:104-108`（每次重连 `requestResync`）、`:58-383`；
  - 权限：`roomCore.ts`（仅 host 可 stop/switch/update-scope；口令校验；guest `readOnly = room.readOnly`）。
- 结论：**下行是只读观察**。`collabRpc.ts:146-361` 的动作集为 `create/join/leave/stop/switch/status/poll/resync/sweep/update-scope/relay`，无 `prompt/abort/agent-cmd`；`relayGuestSession.ts:83,119,148` 将 guest 固定为 `readOnly: true`。

### 3.3 RPC / ACP / 插件协议

- 下游不驱动上游 RPC：全仓检索 `--mode rpc|omprpc|rpc_chunk|host_tool_call|host_uri_request` 仅命中一条**注释**（`shared/data/presets/codeCliTools.ts:217`，指外部独立的 `pi-acp` adapter 包）；`@oh-my-pi/pi-coding-agent` 仅用 `daemon/server`（`ideToolWorker.ts:107-120`）与工具/LSP 子路径。
- 下游 ACP 是**客户端**：`src/main/utils/codeCliAcp/`（`connection.ts`、`permission-router.ts`、`acpElicitationCore.ts` 等），驱动 claude-code/copilot/hermes 等外部 CLI，与上游 ACP agent 端方向相反。
- 插件/Skill：下游自研 `aiRuntime/ide/{ecosystem,plugins,skills}`，与上游 `wire/src/skillshare.ts` 注册表协议不同源。

---

## 4. 可搬运候选（表格）

> 可搬运性：高=纯逻辑、无平台绑定、可直接改写；中=概念可借但要改契约；低=需换传输/远端配合。
> 工作量：S(<0.5d) / M(0.5–2d) / L(>2d)。价值为该缺口对下游的正确性/稳定性贡献。

| 编号 | 能力 | 上游证据（文件:行） | 下游缺口（文件:行） | 可搬运性 | 价值 | 工作量 | 风险 | 依赖 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| C-01 | 指数退避 **±25% 抖动**（1s 起 30s 封顶），host/guest 共用 | `wire/src/relay-retry.ts:1-33`；`collab/relay-client.ts:15,125,937`；`collab-web/src/lib/socket.ts:10,42,213` | `relayClientCore.ts:118-121`（500ms/15s）、`:599-617`（无抖动） | 高 | 中 | S | 低 | 无 | **立即搬运** | `relayClientCore.ts` 抽 `RelayBackoff.schedule(attempt, retry, maxMs)` | `relayClientRoles.test.ts` 增 attempt/抖动区间断言 |
| C-02 | guest **自动重加入预算**（5min 内 ≤3 次）+ welcome 30s + 每快照块 30s 进度超时 | `wire/src/index.ts:487-501`；`collab-web/src/lib/client.ts:80-84,299-320,362-368` | `relayGuestSession.ts:104-108`（每次重连都 `requestResync`）；无重加入上限/进度超时 | 高 | 中高 | S-M | 中 | C-01 | **立即搬运**（限 guest，耗尽交还用户） | `relayGuestSession.ts` onOpen/reconnect + `relayClientCore` | `relayGuestSession.test.ts` 增 3 次内成功 / 第 4 次停止并暴露 resync |
| C-03 | 复制条目树锚点重链：`parentId`/`activeLeafId` → 最近可复制祖先，`/clear` 边界置空，环检测 | `collab/host.ts:135-176,620-628,980-988`；`docs/collab.md:194` | `sessionSource.ts:142-154` 全量投影、`opLogCore` 直保 `parentId`；guest 仅渲染、不从副本恢复原生树 | 中 | 低（条件） | S | 低 | 下游副本是否可恢复/是否过滤非共享条目 | 条件搬运（先登记） | `sessionSource.ts` 投影后处理 | 构造含 `/clear`、缺父、环的链 |
| C-04 | **纯字节预算背压**（16MiB + 每项 1024B overhead，无条数上限）+ 按 charge 逐出最重 peer（单 peer ≤32） | `collab/relay-client.ts:56-75,384-400,418-426,441-452` | `queueCore.ts:16-19`（同时限条数 32/字节 1MiB），超限丢增量并标记 resync | 中 | 中 | M | 中 | 需定「丢帧 vs 逐出 peer vs 结束房间」策略 | 待评估（先复现压测） | `queueCore.ts`/`roomCore.enqueueGuestFrame` | `queueCore.test.ts` 大快照头 + 实时帧洪峰 |
| C-05 | relay **关闭码分级**（4001/4004/4009/4029 → fatal/retry） | `collab-web/src/lib/socket.ts:14-19,174-193`；`collab/relay-client.ts:22-26` | `RelaySocketLike.onclose` 无 code/reason（`relayClientCore.ts:40-54`）；`relayProtocolCore` 用 JSON `error.code` | 低-中 | 中 | S-M | 中 | 下游自营 relay 的 close-code 契约 | 待评估 | `relayClientCore.ts` + `RelaySocketLike` | `relayClientRoles.test.ts` 模拟带 code 关闭 |
| C-06 | 4B BE `peerId` 信封 + 广播/定向路由，guest 恒 0 由 relay 改写 | `wire/src/index.ts:448-473` | `relayProtocolCore` 用 JSON `senderId/targetId` 文本，非二进制信封 | 低 | 低 | M | 中 | relay 服务端配合 | 暂缓/不建议 | — | — |
| C-07 | 增量 **JSONL 解析**（`carry` 跨块残行、坏行跳过） | `collab-web/src/lib/jsonl.ts:8-22`；`transcript-poll.ts:24-34` | 无经 relay 的子代理转录拉取；无 `parseJsonl`/`carry` | 高 | 低（条件） | S | 低 | 新功能（远程转录流） | 条件（随功能） | 若引入转录流放 collab 工具 | 分块/残行/坏行 |
| C-08 | 通用 **host 往返注册器**（fresh id、settle-once、abort 清理并回 cancel） | `modes/rpc/host-request.ts:1-57`（19.4.0 新增）；`host-tools.ts`/`host-uris.ts` 复用 | 自研 nodeServer/SSE 各自维护 pending Map | 中 | 低 | S | 低 | 与上游 frame 语义绑定 | 条件/模式参考 | 若需要，放 nodeServer 公共工具 | settle-once/abort/未知 id |

> 计数：**候选 8**；**建议立即搬运 2**（C-01、C-02）；待评估/条件 5（C-03、C-04、C-05、C-07、C-08）；暂缓 1（C-06）。

---

## 5. 纯逻辑 vs N/A 判定

### 5.1 判为「可搬运纯逻辑」的依据

- 与 UI/终端无关：`relay-retry.ts` 无 import，仅 `setTimeout`；`takeAutoRejoin` 仅数组 + `Date.now`；`wireAncestorId` 仅 `Map` 回调；`parseJsonl` 仅 `split` + `JSON.parse`。
- 与上游包解耦：均可改写为下游风格（不新增 `@oh-my-pi/pi-wire` 依赖），符合 AGENTS「静态 import、无 any、可注释」要求。
- 有明确测试参照：上游 `collab-web/test/socket-reconnect.test.ts`、`transcript-polling.test.ts`；下游已有 `relayClientRoles.test.ts`、`queueCore.test.ts`、`relayGuestSession.test.ts` 可扩展。

### 5.2 N/A 依据（逐项可验证）

| 编号 | N/A 项 | 理由 | 可验证依据 |
|---|---|---|---|
| N-01 | TSP / Tape 终端表面协议 | 终端原生 UI 协议（APC 帧），下游为 React IDE，无终端表面消费方 | `wire/src/tsp.ts:1-19`（APC 定义）；下游无 `pi-wire` 导入（检索仅 `ideToolVendor.d.ts:481`、`ideToolWorker.ts:110` 的 daemon 声明） |
| N-02 | stream 直播协议 | 单向终端屏幕流，下游无直播/频道产品 | `wire/src/stream.ts:1-14`；`docs/stream.md:1-5` |
| N-03 | skillshare 注册表协议 | npm 风格技能 registry（`skills.omp.sh`），下游有自研技能/插件生态 | `wire/src/skillshare.ts:1-18`；下游 `src/main/utils/aiRuntime/ide/{skills,ecosystem,plugins}` |
| N-04 | collab-web UI（组件/tool-render/theme） | 浏览器 guest 的 React 视图，下游有自研设置/共享视图 | `collab-web/src/components/**`、`tool-render/**`；下游 `features/yuna/components/settings/collab/**` |
| N-05 | collab-web 浏览器 guest 客户端整体 | 浏览器 replica + rAF 合并，下游 guest 在主进程用 SSE/relay 重建 | `collab-web/src/lib/client.ts:1-738`；下游 `relayGuestSession.ts:58-383`（仅 C-02/C-07 抽出） |
| N-06 | metaharness | 基准/实验/任务集，无产品运行时入口 | `metaharness/README.md`、`src/{benchmarks,experiments,runner}.ts` |
| N-07 | RPC 协议 / SDK 语言绑定 / protocol v2 / host tools·URIs / `clear_context`·AIU·`exited`·logout signOut·form booldeck | 下游不启动/驱动 `omp --mode rpc`；其 IPC 为自研 nodeServer，跨进程场景走 ACP 客户端 | `docs/rpc.md:1-8`；`sdk/{go,python,rust}`；检索 `--mode rpc` 仅注释 `codeCliTools.ts:217`；`package.json:6` 仅依赖 `pi-coding-agent` 的 daemon/工具子路径 |
| N-08 | ACP agent-server 变更 | 上游把 omp 暴露为 ACP agent；下游是 ACP 客户端，方向相反 | 上游 `modes/acp/acp-agent.ts`；下游 `src/main/utils/codeCliAcp/{connection,permission-router,acpElicitationCore}.ts` |
| N-09 | daemon 协议（`detach`/units/logs） | 下游只 import `daemon/server` 的启动入口，不用 `DaemonOp` 协议 | `daemon/protocol.ts:110-180`；`ideToolWorker.ts:107-120` 仅 `startDaemonFromEnvironment()` |
| N-10 | 可分享链接 parse/format + 写令牌 | 下游加入 = `roomId` + 口令 + relay 地址，无 URL 链接模型 | `wire/src/index.ts:509-670`；`CollabJoinSection.tsx`（字段 roomId/passphrase/relayUrl）；`collabRegistry.joinRoom` |
| N-11 | guest 控制通道/写令牌权限 | 下游 collab 只读：无 guest→host prompt/abort，guest 固定只读 | 上游 `docs/collab.md:128-146`；下游 `collabRpc.ts:146-361` 动作集、`relayGuestSession.ts:83,119,148` |

> 校验：N-07/N-08/N-09 与 R5-05 §5.4「下游未直连 wire/agent/catalog」、R6-11 §4「TUI/CLI/协作聚合 N/A」一致；本轮补充的是：**N/A 是包级结论，其内部纯逻辑仍须逐文件过一遍**，故 C-01~C-08 单列，不因包级 N/A 而漏判。

### 5.3 未确认（不作结论）

- 下游自营 relay 是否发送 WS close code（决定 C-05 可行性）—— 未在仓库内找到 relay 服务端契约文档/源码。
- 下游 guest 副本是否规划「可恢复/可继续」会话树（决定 C-03）。
- 是否规划经 relay 的子代理转录流（决定 C-07）。
- `daemon/protocol.ts` 的 `detach` 等 op 是否被下游其他进程消费 —— 仅观察到 `daemon/server` 启动，未穷举全部调用方。

---

## 6. 排序建议

1. **C-01 退避抖动**（S，零依赖，直接消除 relay 重启惊群）→ 立即。
2. **C-02 自动重加入预算 + 进度超时**（S-M，依赖 C-01）→ 立即（限定 guest，耗尽交还用户）。
3. **C-04 字节预算背压**（M）→ 先对下游 `queueCore` 做「大快照头 + 实时帧洪峰」压测；能复现条数饥饿再改，否则维持现设计。
4. **C-05 关闭码分级**（S-M）→ 与 relay 服务端契约一起定，再改 `RelaySocketLike`。
5. **C-03 条目树锚点重链**（S）→ 仅在副本要变可恢复/开始过滤条目时启用。
6. **C-07 JSONL 解析 / C-08 host 往返注册器**（S）→ 随对应新功能或公共工具重构时顺带。
7. **C-06 二进制信封**→ 暂缓；下游 JSON 文本路由已满足，收益仅省字节，需 relay 配合，不划算。

---

## 7. 风险与待决

| # | 类型 | 说明 | 处置 |
|---|---|---|---|
| R-01 | 设计 | C-02 的「自动重连」计数口径：relay socket 重连 vs 应用层 `requestResync` 是否合并计一次 | 先定语义：以「guest 发起 rejoin/hello」为一次，relay 传输层重连不计；补测试锁定 |
| R-02 | 一致性 | C-04 改队列会改变 `resyncRequired` 触发时机，可能掩盖真实丢帧 | 压测 + 断言「丢帧必 resync」，不允许静默丢 |
| R-03 | 契约 | C-05 依赖 relay 服务端 close code；下游 relay 可能只有 JSON `error.code` | 先补 relay 契约文档/实测，无依据不改 |
| R-04 | 范围 | 包级 N/A 可能掩盖纯逻辑（本轮即例）；后续轮次对 N/A 包也应做文件级扫 | 在 66/67 登记「N/A 包需文件级复核」 |
| R-05 | 语义 | C-03 若误用于渲染会改动父引用，影响树/分支显示 | 仅用于「副本恢复」路径，或加开关 |
| R-06 | 平台 | 下游协作只在主进程 + SSE 观察，未实机跑双窗口/双机 | 搬运后需按 AGENTS 实机核对设置页共享视图 |
| R-07 | 观察 | 上游 19.4.1 未发版，`commit hookSession`/`ShellFilesystem.onAccess` 等不在本区间 | 本轮锁 `v19.4.0`，不采用 19.4.1 |

---

## 8. 结论

1. **可搬运且值得先做的是两个小体量纯逻辑**：C-01 退避抖动、C-02 自动重加入预算（含 welcome/快照进度超时）。二者与下游现有 `relayClientCore`/`relayGuestSession` 同构，改写成本低、无新依赖。
2. **C-04/C-05/C-03/C-07/C-08 属条件或待评估**，需先补齐「下游 relay 契约」「副本是否可恢复」「是否引入远程转录」三项决策，不宜直接照搬。
3. **collab-web / metaharness / TSP / stream / skillshare / RPC / SDK / ACP-agent / daemon 协议判 N/A**，依据见 §5.2；其中 RPC/SDK/ACP 与 R6-11 的 N/A 口径一致，并补充了「下游是 ACP 客户端、不驱动 omp RPC」的可验证证据。
4. **能力缺口（非纯逻辑）需单独立项**：下游协作为只读观察，缺 guest 控制通道与写令牌权限（对应上游 `docs/collab.md:128-146`）；这属于产品特性，不是本轮搬运目标，登记以便后续评估。
5. **下一步**：Sir 确认 C-01/C-02 的落地分支 → 先写失败用例（退避抖动区间、3 次重加入上限）→ 改 `relayClientCore`/`relayGuestSession` → 实机核对设置页共享会话；C-04/C-05 待 relay 契约与压测结论后再排期。

---

*证据边界：本文件基于上游 `v19.2.1..v19.4.0` 的只读 `git diff/show` 与源码阅读，及下游 `vite` 分支工作区只读检索；未运行 build/test/install，未修改业务代码、上游仓库或其他文档。*
