# 第十一期 R5-09：下游 Electron 适配契约设计清单（nodeServer / IPC / 服务层）

> 性质：**只读探索 + 契约设计**。本文件不修改任何业务代码、不提交、不触碰上游仓库。
> 上游：`D:\code\oh-my-pi` @ `2c974c4c29`（19.4.1），基线 `v19.2.1`；证据采用 `git diff v19.2.1..v19.4.1 -- <path>`。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，worker 锁 19.2.1）。
> 输入：`docs/omp1期/66-第十一期OMP同步清单.md`、`67-第十一期并行搬运计划.md`、`evidence/phase11-deep-06/07/09`、`phase11-r3-08`。
> 约束：所有接口用 `interface` / 判别联合表达，**禁止 `any`**；未确认项单列 §7。

---

## 1. 结论摘要

1. 共设计 **25 条适配契约（CT-01..CT-25）**，覆盖 P0 全部 13 项与 P1 主要跨进程项。
2. 通道划分原则：**请求/响应一律 nodeServer POST**；**主进程→渲染层的流式增量、交互表单、状态推送走 Electron IPC（`ide-chat:event` / `broadcastToYunaWindows`）或既有 SSE**；**纯主进程逻辑走服务层接口，不新造路由**。
3. 新增 nodeServer URL **共 14 条**：MCP mount/unmount/mount-list/describe/elicitation（5）、MCP reauthorize/unauthorize 为既有路由扩参（0 新增）、Rust `PiNatives*`（9，含可选 status）、`PiNativesStatus` 能力扩展（0 新增）。
4. 复用既有路由/动作 **12 处**：`IdeChatRpc`、`IdeSettingsRpc`、`IdeSettingsActionsRpc`、`IdeProviderOauthRpc`、`IdeMcpRpc`、`IdeServiceRpc`、`IdePluginRpc`、`IdeObservabilityRpc`、`McpReauthorize`/`McpUnauthorize`、`McpStatusEvents`、`YunaWindow*`。
5. 需新增测试文件 **30 个**（含条件项 CT-17；若浏览器中继采用方案 A 则 29 个），另需扩展约 20 个既有测试文件。
6. 关键风险：新增 MCP mount 路由与既有 `IdeMcpRpc`（`ide.` 临时 server）语义重叠，必须按「配置/激活 vs IDE 临时」分层；MCP elicitation 表单必须与 ACP 表单共用同一队列，避免双弹窗。

---

## 2. 下游现状证据

### 2.1 nodeServer 契约骨架

| 关注点 | 证据 | 现状 |
|---|---|---|
| URL 枚举 | `src/main/utils/nodeServer/consts/router.ts:2` | 单一 `NodeIPCServerUrl` 枚举；IDE RPC 见 `:1424`（`IdeMcpRpc`）、`:1429`（`IdeSettingsRpc`）、`:1433`（`IdeChatRpc`）、`:1444`（`IdeServiceRpc`）、`:1450`（`IdeObservabilityRpc`）、`:1482`（`IdeProviderOauthRpc`） |
| GET/POST 覆盖 | `src/main/utils/nodeServer/router/index.ts:135` | `NeedCustomPostRequestUrl` 仅为少数查询放宽 GET；`:466` 将 `McpStatusEvents` 声明为仅 GET SSE |
| 懒加载分组 | `src/main/utils/nodeServer/router/lazyGroups.ts:126` | 仅有 openclaw/wallpaper/video/edge/asyncBrowser/asyncWindow；**无 piNatives 组** |
| 注册与返回 | `src/main/utils/nodeServer/router/index.ts:594`、`utils/registerRouter.ts:251` | handler 返回值即 `res.status(200).json(data)`；`:261` 异常归一为 `{ code, message }` + HTTP 状态 |
| 请求信封 | `server/ideAsync/chatRpc.ts:10177`、`:4270`、`:4279` | RPC 采用 `{ action?: string; args?: unknown[]; yunaWinId?: string }` → `{ ok: boolean; error?: string; [key: string]: unknown }` |
| 默认超时 | `src/renderer/packages/ide/src/config/setupAxios.ts:85` | axios 默认 30s，个别接口显式覆盖 |
| 调用侧 | `src/renderer/src/hooks/useRequest.ts` | 统一 `useRequest`，请求期间强制 loading（AGENTS） |

### 2.2 现有相关路由与处理器

| 域 | 证据 | 现状 |
|---|---|---|
| 对话 RPC | `server/ideAsync/chatRpc.ts:10194`（`dispatchChatRpcAction`） | 动作：`chat:send`（`:11257`）、`chat:continue`（`:11600`）、`queue:take`（`:11434`）、`thread:rewind`、`thread:resumeFromSummary` 等 |
| 对话流式 | `aiRuntime/ide/chat/ideChatService.ts:2437`（`IDE_CHAT_EVENT_CHANNEL='ide-chat:event'`）、`:20440`（`pushIdeChatEvent`）、`routerWin/ide/yunaAppWindow.ts:990`（`broadcastToYunaWindows`） | **流式增量走 Electron IPC 广播，不走 nodeServer** |
| 设置 | `server/ideAsync/settingsRpc.ts:653`（`get`/`set`）、`:42`/`:53`（Req/Resp） | 整包 `settings: Record<string, unknown>` 写回；无 schema 强类型 |
| 设置动作 | `server/ideAsync/settingsActionsRpc.ts:196`、`:210` | `settings:discoverProviderModels` 等动作 |
| Provider OAuth | `server/ideAsync/providerOauthRpc.ts:248`、`:255`、`:261` | 动作 `settings:cancelProviderOAuthLogin` / `settings:runProviderOAuthLogin`；**无 signOut** |
| MCP 管理 | `server/ai/mcp.ts:52` 起；`aiRuntime/mcp/McpService.ts:45/119/308` | 既有 add/edit/connect/retry/restart/trust/reauthorize/unauthorize；**无 mount/unmount** |
| IDE 临时 MCP | `server/ideAsync/ideMcpRpc.ts:58`、`:75` | 仅 `connect/disconnect/remove/statuses`，且强制 `ide.` 前缀；是 mount 的现成底座 |
| MCP 类型 | `aiRuntime/mcp/types.ts:4`（transport）、`:10`（`McpServerConfig`）、`:81`（runtime）、`:97`（`McpStatusEvent`） | 无 `origin`、无 `oauth`、无 media/resource_link 联合 |
| ACP 表单 | `server/ai/codeCliAcp.ts:1058`（`acpElicitationHandler`）、`codeCliAcp/service.ts:68`（默认 5min）、`shared/types/codeCliAcp.ts:229`（`PendingElicitation`） | 已有「表单投影 + nodeServer 回执 + IPC 推送」范式，可直接复用 |
| 插件 | `server/ideAsync/pluginRpc.ts:240`（`plugins:install`） | 有安装/市场，但**依赖安装策略未显式** |
| 服务状态 | `server/ideAsync/serviceRpc.ts:194`（`services:status`） | 可承载 LSP 子进程退出态 |
| 观测 | `server/ideAsync/observabilityRpcCore.ts:283`（`approvalReplay`）、`:286`（`usageJournalRange`） | 有审批回放/用量账本，无 AI credits（aiu） |
| 浏览器中继 v2 | `aiRuntime/ide/browser/v2/protocol.ts:85`（`PanelCall`）、`:162`（`ToNativeHostMessage`） | 无 `pastSessions` / `resume` |

### 2.3 现有服务层核心（契约落点）

| 域 | 证据 | 现状 |
|---|---|---|
| 恢复 | `aiRuntime/ide/chat/restoreInterruptedTurnCore.ts:17`（checkpoint）、`:52`（是否恢复）、`:86`（失败消息） | 只有 `restore-record` / `salvage`，**无「已启动 tool call 不重放」语义** |
| 恢复接线 | `server/ideAsync/chatRpc.ts:2343`（`interruptedBootThreads`）、`:2455`（`buildInterruptedTurnRestorePlan`）、`:11607`（`chat:continue` 短路） | 恢复后 `chat:continue` 返回 `interrupted-restored` |
| 工具循环 | `aiRuntime/ide/chat/ideToolCallLoopGuard.ts:11`、`:127` | 仅比较「完全相同 args」，**无 unresolvedToolCallIds / 参数漂移** |
| 错误分类 | `aiRuntime/core/llmErrorClassifyCore.ts:16`、`:118`、`:201` | 有 rate-limit 细节与退避，**无 signedContentRejection / RetriesExhausted** |
| 压缩设置 | `aiRuntime/prompt/compactionSettings.ts:23`、`:67` | 无 `summaryMaxTokens` / `handoffTimeoutSeconds` / 封顶 |
| 压缩阈值 | `aiRuntime/ide/chat/modelCompactionThresholdCore.ts:34`、`:41`、`:108` | `standard` tier = `0.85` 且 `Infinity`，1M 窗口≈850K，**无 690K 封顶** |
| 目录发现 | `aiHelper/ai/provider/discoveredModelMetadataCore.ts:17`、`:205`、`:328` | 只解析 `supportsReasoning: boolean`，无梯度对象 |
| 异步 job | `aiRuntime/ide/chat/workerAsyncJobRegistry.ts`、`ideProcUrlCore.ts` | id 已按不透明串透传；无显式分类 |
| 原生加载 | `aiRuntime/ide/chat/commit/piNativesVcs.ts:45`（版本提示） | 仅 `vcsGitDiscover`；无独立 native 适配层 |

### 2.4 上游行为 tag diff 证据

| 项 | 上游证据（`git diff v19.2.1..v19.4.1`） | 关键事实 |
|---|---|---|
| P0-03 恢复 | `packages/coding-agent/src/session/turn-recovery.ts` | 新增 `retry(prunedTerminalFailure,{replayTools:false})`、`hasAbortedToolCallTail`、`toolReplayStart`；已启动 tool call 不重放 |
| P0-04 错误 | `packages/ai/src/error/flags.ts` | 新增 `Flag.RetriesExhausted=0x400`、`isSignedContentRejection(api,message)`（Anthropic 400 + immutable thinking / `compaction_content_mismatch`） |
| P0-05 循环 | `packages/ai/src/utils/tool-call-loop-guard.ts` | 新增 `unresolvedToolCallIds`、`normalizeToolCallValue`（路径/进度键保持原值，其余数字归 `<n>`）、`kind: repeated_tool_call \| unresolved_tool_call` |
| P0-06 MCP | `packages/coding-agent/src/mcp/host/http-upstream.ts`、`peers.ts` | `HttpUpstreamMode="modern"\|"legacy"`；`LEGACY_HTTP_STATUS` 含 `415/422`；legacy GET SSE 建连与保活 |
| P0-07 压缩 | `packages/agent/src/compaction/compaction.ts:216` | `DEFAULT_THRESHOLD_CEILING_TOKENS = 690_000`；`:462` `Math.min(budget, CEILING)` |
| P0-08 OAuth | `packages/ai/src/registry/oauth/callback-server.ts` | `stateMatches` 恒定时间比较；`access_denied + genuine => canceled`（HTTP 200）；`AbortSignal.timeout(timeoutMs)`；手动粘贴解析 `error` |
| P1-03 MCP | `packages/coding-agent/src/mcp/manager.ts:137/338/375/1785/1829`、`oauth-reauth.ts:182/220/902`、`tool-bridge.ts:235/321` | `MCPToolGrant`、`mountServer/unmountServer`、`sessionOwned`、`saveMediaBlob`、`resource_link` |
| P1-04 设置 | `packages/agent/src/compaction/compaction.ts:197/246`、`coding-agent/src/session/context-settings.ts:252/308`、`session-handoff.ts:39` | `summaryMaxTokens`、`handoffTimeoutSeconds` |
| P1-04 reasoning | `packages/ai/src/utils/tool-call-loop-guard.ts`、catalog discovery | `supported_efforts` / `default_effort` / `reasoning_required` 对象形态 |
| P1-09 native | `packages/agent/src/tokenizer.ts:17/225/591` | `MessageCounter`、`ThinkingReplay` 等新导出 |
| P1-11 Rust | `crates/diff`、`crates/xfs`、`packages/natives/native/index.d.ts` | 已由 R3-08 给出精确签名 |

---

## 3. 契约清单

### 3.0 通用约定

- **返回形状**：沿用下游既有扁平 `{ ok: true, ...payload }` / `{ ok: false, error: string, message?: string }`，不引入 `data` 包裹，避免渲染侧大改。
- **错误码**：字符串 kebab（与 `chat-in-flight`、`invalid-params` 同风格）；未捕获异常由 `registerRouter.ts:261` 归一为 `{ code, message }` + HTTP 4xx/5xx。
- **幂等**：写操作必须可重入；重复触发由渲染层 loading/禁用兜底（AGENTS 强制），服务端再做一次幂等判定。
- **节流**：列表/状态轮询走既有 SSE 或增量版本号；按钮类交互在请求期间 loading。
- **超时**：未特别注明取 axios 默认 30s；长任务显式放大。

### 3.1 智能体 / 对话

#### CT-01 恢复不重放已启动工具调用 / 子代理不重复 spawn（P0-03）

- 用途：会话崩溃/重启恢复时，已派发的 tool call 只补失败记录、不重跑；子代理只 wait 不重派。
- 上游：`git diff v19.2.1..v19.4.1 -- packages/coding-agent/src/session/turn-recovery.ts`（`replayTools:false`、`toolReplayStart`）。
- 通道：**服务层**（主进程内部）；不新增 nodeServer URL。
- 下游现状：`restoreInterruptedTurnCore.ts:17/52/86`、`chatRpc.ts:2455/11607`。
- 入参 / 出参（新增字段，保持向后兼容）：

```ts
/** 中断轮检查点（在原 InterruptedTurnCheckpoint 上追加） */
export interface InterruptedTurnCheckpoint {
  threadId: string;
  updatedAt: number;
  text: string;
  structured?: string;
  epoch?: number;
  started?: boolean;
  /** 本轮已真正派发到工具/子代理的 toolCallId（恢复时禁止重放） */
  startedToolCallIds?: readonly string[];
  /** 本轮子代理是否已 spawn（true=只 wait，不重派） */
  subagentSpawned?: boolean;
}

/** 恢复计划（在原 InterruptedTurnRestorePlan 上追加） */
export interface InterruptedTurnRestorePlan {
  key: string;
  actions: readonly ('restore-record' | 'salvage' | 'skip-replay')[];
  record: { role: 'assistant'; content: string; status: 'failed' } | null;
  transcript: string | null;
  clear: boolean;
  duplicate: boolean;
  /** 恢复后 dispatchTurn 需跳过的 toolCallId */
  suppressedToolCallIds: readonly string[];
  /** 子代理仅等待，不重新 spawn */
  waitOnlySubagents: boolean;
}
```

- 错误：无路由错误；内部守卫失败降级为「只写失败记录」。
- 超时：恢复窗口沿用 `INTERRUPTED_TURN_RESTORE_WINDOW_MS`（24h）。
- 幂等：`buildInterruptedTurnCheckpointKey` 已按内容去重；新增字段必须纳入 key，避免同轮重复恢复。
- 落点：`restoreInterruptedTurnCore.ts`、`turnCheckpointStore.ts`、`chatRpc.ts:2455`、`subSessionLifecycleCore.ts`。
- 测试：`__tests__/restoreInterruptedTurnNoReplay.test.ts`（新增）。

#### CT-02 错误分类短路面（P0-04）

- 用途：把「签名内容拒绝」与「传输重试耗尽」作为不可重试/不可轮转标记送到渲染层与 fallback 链。
- 上游：`packages/ai/src/error/flags.ts`（`RetriesExhausted`、`isSignedContentRejection`）。
- 通道：**Electron IPC 推送**（`ide-chat:event`），不新增 URL。
- 下游现状：`llmErrorClassifyCore.ts:16/118/201`；`ideChatService.ts:20440`。
- 入参 / 出参（事件载荷）：

```ts
export type ProviderFailureKind =
  | 'signed-content-rejection'
  | 'retries-exhausted'
  | 'rate-limit'
  | 'context-overflow'
  | 'other';

export interface ProviderErrorFlags {
  /** Anthropic 400 不可变 thinking / compaction_content_mismatch */
  signedContentRejection: boolean;
  /** 传输层已耗尽重试预算，后续层不得再重试 */
  retriesExhausted: boolean;
  retryable: boolean;
  /** 是否允许进入 fallback 链（签名拒绝=false） */
  fallbackAllowed: boolean;
}

export interface ChatErrorEventPayload {
  type: 'error';
  threadId: string;
  messageId?: string;
  errorCode: string;
  failureKind: ProviderFailureKind;
  flags: ProviderErrorFlags;
  provider?: string;
  api?: string;
  status?: number;
}
```

- 错误码：内部 `signed-content-rejection` / `retries-exhausted`；不新增 HTTP 码。
- 超时：无（事件）。
- 节流：错误事件按轮次去重（同一 messageId 只推一次）。
- 落点：`llmErrorClassifyCore.ts`、`autoRetryGateCore.ts`、`fallbackChainCore.ts`、`ideChatService.ts`。
- 测试：`__tests__/llmErrorClassifyFlags.test.ts`（新增）+ `llmErrorClassifyCore.test.ts`（扩展）。

#### CT-03 工具循环升级（P0-05）

- 用途：识别「未解析工具连击」与「参数漂移指纹」，不再只匹配完全相同 args。
- 上游：`packages/ai/src/utils/tool-call-loop-guard.ts`（`unresolvedToolCallIds`、`normalizeToolCallValue`、`kind`）。
- 通道：**服务层**；可选事件 `ide-chat:event` 的 `tool_loop_redirect`。
- 下游现状：`ideToolCallLoopGuard.ts:11/127`。
- 入参 / 出参：

```ts
export interface IdeTurnToolCall {
  name: string;
  args: unknown;
  toolCallId?: string;
  result?: unknown;
  /** 该调用未解析到任何工具（对应上游 unresolvedToolCallIds） */
  unresolved?: boolean;
}

export interface IdeToolCallLoopGuardOptions {
  threshold: number;
  exemptTools?: readonly string[];
  /** 未解析连击阈值（缺省同 threshold） */
  unresolvedThreshold?: number;
}

export interface IdeToolCallLoopDetection {
  kind: 'repeated_tool_call' | 'unresolved_tool_call';
  toolName: string;
  count: number;
  argumentsSummary: string;
  resultSummary: string;
  /** 归一化参数指纹（路径/进度键保持原值，纯数字归 <n>） */
  driftFingerprint?: string;
}
```

- 错误：无。
- 超时：无。
- 幂等：`recordTurn` 每轮只累计一次；`reset` 清空。
- 落点：`ideToolCallLoopGuard.ts`、`ideChatService.ts`。
- 测试：`__tests__/ideToolCallLoopGuardDrift.test.ts`（新增）。

#### CT-04 LSP tsserver 退出识别（P0-13）

- 用途：把 LSP 子进程退出从「无诊断」中区分出来，触发 reload→restart。
- 上游：`packages/coding-agent/src/lsp/client.ts`（`98ce7d5384`，退出解析）。
- 通道：**nodeServer**（复用 `IdeServiceRpc` 新动作 `services:lspStatus`）。
- 下游现状：`serviceRpc.ts:194`（`services:status`）；`lspServerProcess.ts` 无退出解析。
- 入参 / 出参：

```ts
export interface LspStatusQuery {
  action: 'services:lspStatus';
  serverId?: string;
}

export interface LspServerExitStatus {
  serverId: string;
  pid?: number;
  state: 'running' | 'exited' | 'restarting';
  exitCode?: number;
  signal?: string;
  /** 是否曾产出真实诊断（false=退出前无诊断，不得当“无问题”交付） */
  diagnosticsSeen: boolean;
  lastError?: string;
}

export interface LspStatusResult {
  ok: boolean;
  servers: LspServerExitStatus[];
  error?: string;
}
```

- 错误码：`unknown-action`、`server-not-found`。
- 超时：30s（纯状态查询）。
- 节流：只读，可高频；建议渲染层以 2s 轮询或复用 `services:status` 推送。
- 落点：`aiRuntime/ide/lsp/lspServerProcess.ts`、`lspClient.ts`、`server/ideAsync/serviceRpc.ts`。
- 测试：`__tests__/lspServerExitDetection.test.ts`（新增）。

### 3.2 MCP

#### CT-05 MCP legacy GET SSE 保活 + 415/422 回退（P0-06）

- 用途：兼容 newer rmcp 服务器：415/422 视为 legacy 绑定；legacy GET SSE 建连并保活。
- 上游：`git diff v19.2.1..v19.4.1 -- packages/coding-agent/src/mcp/host/http-upstream.ts packages/coding-agent/src/mcp/host/peers.ts`（`LEGACY_HTTP_STATUS={400,404,405,415,422}`、`mode:"legacy"`）。
- 通道：**服务层**；状态经既有 SSE `McpStatusEvents`（`/mcp/status/events`）扩展字段。
- 下游现状：`router/index.ts:466`（SSE 仅 GET）、`mcp/types.ts:97`（`McpStatusEvent`）。
- 入参 / 出参（状态事件扩展）：

```ts
export interface McpTransportDiagnostics {
  serverId: string;
  mode: 'modern' | 'legacy';
  sseConnected: boolean;
  lastStatus?: number;
  fallbackTriggered?: 400 | 404 | 405 | 415 | 422;
  keepaliveAt?: number;
  reconnects: number;
}

export interface McpStatusEvent {
  serverId: string;
  state: 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'crashed' | 'error' | 'pending-trust';
  toolCount: number;
  error?: string;
  /** 新增：传输诊断（仅 connected/reconnecting 携带） */
  transport?: McpTransportDiagnostics;
}
```

- 错误码：内部 `transport-unsupported`、`sse-handshake-failed`；不新增 HTTP 路由。
- 超时：SSE 建连 10s；保活心跳沿用服务器 `retry` / 实现侧 15s。
- 节流：状态事件 500ms 合帧（沿用 `ideAsync/sseEventBatcher.ts`）。
- 落点：`aiRuntime/mcp/host/http-upstream.ts`、`peers.ts`、`mcp/types.ts`、`mcpStatusEvents.ts`。
- 测试：`__tests__/mcpRemoteSseKeepalive.test.ts`（新增）。

#### CT-06 MCP 运行时 mount / unmount / list / describe（P1-03）

- 用途：按名挂载临时 MCP（不写用户配置），激活已配置但禁用的 server，列出/描述。
- 上游：`packages/coding-agent/src/mcp/manager.ts:338/375/1785/1829`（`mountServer`/`unmountServer`/`MCPServerOrigin`）。
- 通道：**nodeServer POST**（新增 4 条 URL）。
- 下游现状：`ideMcpRpc.ts:58/75` 仅 `ide.` 临时 server；`McpClientRuntime.registerEphemeralServer` 为现成底座（证据见 deep-06 §4.2）。
- 新增 URL：

```ts
McpMount      = '/mcp/mount',
McpUnmount    = '/mcp/unmount',
McpMountList  = '/mcp/mount-list',
McpDescribe   = '/mcp/describe',
```

- 入参 / 出参：

```ts
export type McpServerOrigin = 'config' | 'ephemeral' | 'mounted';

export interface McpMountOptions {
  replace?: boolean;
  /** 显式 OAuth scope，优先于发现值 */
  oauthScope?: string;
  headers?: Record<string, string>;
  /** 连接超时（毫秒），缺省 60000 */
  timeoutMs?: number;
}

export interface MountMcpServerInput {
  serverId: string;
  name: string;
  /** 省略=激活已配置但禁用的 server */
  config?: import('../../aiRuntime/mcp/types').CreateMcpServerParams;
  options?: McpMountOptions;
}

export interface McpServerSummary {
  serverId: string;
  name: string;
  origin: McpServerOrigin;
  transport: 'stdio' | 'sse' | 'streamableHttp' | 'inMemory';
  status: 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'crashed' | 'error' | 'pending-trust';
  tools: string[];
  error?: string;
}

export interface McpMountResult { ok: boolean; server?: McpServerSummary; error?: string }
export interface McpMountListResult { ok: boolean; servers: McpServerSummary[]; error?: string }
export interface McpDescribeResult { ok: boolean; server?: McpServerSummary; error?: string }
```

- 错误码：`config-conflict`（同名 config 且未 replace）、`mount-conflict`、`not-mounted`、`server-not-found`、`connect-failed`、`invalid-params`。
- 超时：60s（可按 `options.timeoutMs` 放大，上限 300s）。
- 幂等：`mount` 同 id 未 replace → `mount-conflict`；`unmount` 二次 → `not-mounted`（不抛 500）。
- 落点：`server/ai/mcp.ts`、`router/ai/mcp.ts`、`consts/router.ts`、`aiRuntime/mcp/McpService.ts`、`McpClientRuntime.ts`。
- 测试：`__tests__/mcpMountService.test.ts`（新增）+ `server/ai/__tests__/mcpMountHandlers.test.ts`（新增）。

#### CT-07 MCP MRTR / elicitation 表单闭环（P1-03）

- 用途：工具/资源/提示返回 `input_required` 时，主进程向 UI 弹表单，回填后重试，最多 8 轮。
- 上游：`packages/coding-agent/src/mcp/data-plane/*`（MRTR）；`packages/coding-agent/src/mcp/tool-bridge.ts`。
- 通道：**主进程→渲染层 IPC 推送**（表单）+ **nodeServer POST**（回执）；与 ACP elicitation 共用队列。
- 下游现状：ACP 范式 `codeCliAcp.ts:1058`、`shared/types/codeCliAcp.ts:229`、`service.ts:68`（5min 超时）。
- 新增 URL：`McpElicitation = '/mcp/elicitation'`（回执）；推送复用 `ide-chat:event`，事件 `type:'mcp:elicitation'`。
- 入参 / 出参：

```ts
import type {
  AcpElicitationField,
  AcpElicitationValue,
} from '../../../shared/types/codeCliAcp';

export interface McpElicitationFormRequest {
  requestId: string;
  sessionId: string;
  serverId: string;
  serverName: string;
  message: string;
  /** 已拍平字段，渲染层无需理解 JSON Schema */
  fields: AcpElicitationField[];
  required: string[];
  /** 截止时间（epoch ms） */
  deadline: number;
}

export interface McpElicitationFormReply {
  requestId: string;
  action: 'accept' | 'decline' | 'cancel';
  content?: Record<string, AcpElicitationValue>;
}

export interface McpElicitationResult {
  ok: boolean;
  error?: string;
}
```

- 错误码：`not-found`、`expired`、`invalid-content`、`session-closed`、`invalid-params`。
- 超时：默认 300_000ms（对齐 ACP）；`deadline` 到期自动 cancel。
- 幂等：同一 `requestId` 只允许一次 settle；重复回执返回 `already-settled`。
- 落点：`aiRuntime/mcp/mcpElicitationBroker.ts`（新增）、`server/ai/mcpElicitation.ts`（新增）、`router/ai/mcp.ts`、`consts/router.ts`。
- 测试：`__tests__/mcpElicitationBroker.test.ts`（新增）+ `server/ai/__tests__/mcpElicitationHandler.test.ts`（新增）。

#### CT-08 MCP OAuth 会话所有权 + 显式 scope（P1-03）

- 用途：mount/ACP 产生的授权标记 `sessionOwned`，永不回写用户配置；显式 `oauth.scope` 优先于发现值。
- 上游：`packages/coding-agent/src/mcp/oauth-reauth.ts:182/220/902`。
- 通道：**nodeServer POST**（扩展既有 `McpReauthorize` / `McpUnauthorize`）。
- 下游现状：`McpService.ts:308`（reauthorize）、`:332`（unauthorize）；`mcpOAuthSessionCore.ts` 的 scope 合并。
- 入参 / 出参：

```ts
export interface McpReauthorizeRequest {
  serverId: string;
  /** 显式 scope；缺省走发现值合并 */
  scope?: string;
  /** mount/ACP 会话所有权；只写 url-keyed 凭据，不写配置 */
  sessionOwned?: boolean;
}

export interface McpAuthorizationResult {
  ok: boolean;
  serverId: string;
  scope?: string;
  sessionOwned: boolean;
  /** 需要用户在浏览器完成授权时返回 */
  authorizationUrl?: string;
  error?: string;
}

export interface McpUnauthorizeRequest { serverId: string }
export interface McpUnauthorizeResult { ok: boolean; serverId: string; error?: string }
```

- 错误码：`server-not-found`、`oauth-not-configured`、`authorization-timeout`、`invalid-scope`。
- 超时：授权 180s；回调等待 300s。
- 幂等：重复 reauthorize 先清旧 token 再重连；unauthorize 二次返回 `ok:true`（no-op）。
- 落点：`server/ai/mcp.ts`、`mcp/types.ts`、`McpService.ts`、`mcp/oauth-reauth.ts`、`mcp/mcpOAuthSessionCore.ts`。
- 测试：`__tests__/mcpOAuthOwnership.test.ts`（新增）。

#### CT-09 MCP 媒体 blob / resource_link + scoped 授权 entry/issuer（P1-03）

- 用途：audio/其他 image/resource.blob 落会话 artifacts；resource_link 保留 uri/name/title/description/mimeType；授权带 `entry`/`issuer` 防跨 manager 复活。
- 上游：`packages/coding-agent/src/mcp/tool-bridge.ts:235/304/316/321`（`saveMediaBlob`、`resource_link`）；`manager.ts:137/155/1371/1384`（`MCPToolGrant`、`ScopedToolEntry`）。
- 通道：**服务层**（无新 URL）；媒体文件按需经既有 `IdeWorkspaceFile` / `IdeMediaFile` 读取。
- 下游现状：`mcp/types.ts` 的 `McpContentPart` 无 audio/resource_link；`hostDataPlane.ts:146-174` 丢弃 audio/resource_link；`mcpSessionToolViewState.ts` 无 entry/issuer。
- 入参 / 出参：

```ts
export type McpContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }
  | { type: 'audio'; data: string; mimeType: string }
  | { type: 'resource'; resource: { uri: string; mimeType?: string; text?: string; blob?: string } }
  | { type: 'resource_link'; uri: string; name?: string; title?: string; description?: string; mimeType?: string };

export interface McpMediaSaveResult {
  savedPath?: string;
  bytes: number;
}

export interface McpMediaSink {
  /** 写失败只 warn，不失败工具调用 */
  saveMedia(input: { data: string; mimeType?: string; uri?: string }): Promise<McpMediaSaveResult>;
}

export interface McpToolGrant {
  serverName: string;
  toolName: string;
  entry: number;
  issuer: string;
}

export interface McpScopedToolEntry {
  readonly id: number;
  readonly scopes: Set<string>;
}
```

- 错误码：无路由；写失败 `WARN` 降级。
- 超时：写盘沿用工具执行超时。
- 幂等：媒体按 `sha256(data+uri)` 前 16 位命名，重复写命中同一路径。
- 落点：`aiRuntime/mcp/types.ts`、`dataPlane/hostDataPlane.ts`、`mcpResultSummaryCore.ts`、`McpToolAdapter.ts`、`mcpSessionToolView{Types,State,CatalogCore}.ts`、`ideChatService.ts:8121/8187/16828/16914`。
- 测试：`__tests__/mcpMediaBlobAndGrants.test.ts`（新增）。

### 3.3 Provider / 压缩 / 目录

#### CT-10 OAuth 安全与生命周期（P0-08）

- 用途：恒定时间 state、`access_denied=取消`、回调超时、signOut 失败仍移除、device-bound 不入共享。
- 上游：`packages/ai/src/registry/oauth/callback-server.ts`（`stateMatches`、`canceled`、`AbortSignal.timeout`）；`packages/ai/src/auth/oauth.ts`（`signOut`）。
- 通道：**nodeServer POST**（扩展既有 `IdeProviderOauthRpc` 新动作 `settings:signOutProviderOAuth`）；回调服务器为主进程内部 `127.0.0.1` HTTP。
- 下游现状：`providerOauthRpc.ts:75/248/255/261`；`omp/{oauthFlow,oauthPkce,deviceCode}.ts` 为纯函数库、未接线。
- 入参 / 出参：

```ts
export interface ProviderOAuthLoginRequest {
  action: 'settings:runProviderOAuthLogin';
  payload: {
    provider: string;
    providers?: unknown[];
    entries?: unknown[];
    /** browser | device | paste；缺省按 definition.authModes 推断 */
    flow?: 'browser' | 'device' | 'paste';
    timeoutMs?: number;
    loginWarningConfirmed?: boolean;
  };
}

export interface ProviderOAuthLoginResult {
  ok: boolean;
  error?: string;
  message?: string;
  /** 用户取消（access_denied / 关闭窗口），不计失败 */
  canceled?: boolean;
  /** 登录后采纳的默认模型 */
  defaultModelId?: string;
  signOutError?: string;
}

export interface ProviderOAuthSignOutRequest {
  action: 'settings:signOutProviderOAuth';
  payload: { provider: string; credentialId?: string };
}

export interface ProviderOAuthSignOutResult {
  ok: boolean;
  removed: boolean;
  signOutError?: string;
  error?: string;
}
```

- 错误码：`cancelled`、`timeout`、`access-denied`、`state-mismatch`、`sign-out-failed`（仍 `removed:true`）、`unknown-provider`。
- 超时：browser 180s；device 480s；回调 300s；signOut 30s。
- 幂等：重复 signOut 返回 `removed:false`（已不存在）；登录进行中重复发起由 `activeLoginSeq` 取消旧流程。
- 落点：`server/ideAsync/providerOauthRpc.ts`、`aiHelper/ai/provider/omp/{callbackServer,secureCompare,oauthFlow,types}.ts`（新增 `callbackServer.ts`/`secureCompare.ts`）。
- 测试：`__tests__/ompOAuthCallbackServer.test.ts`（新增）+ `__tests__/ompSecureCompare.test.ts`（新增）。

#### CT-11 压缩封顶 + summaryMaxTokens / handoffTimeoutSeconds（P0-07 / P0-09 / P1-04 / P1-07）

- 用途：默认阈值 690K 封顶；摘要分窗折叠；可配摘要输出上限与 handoff 超时；retainedPrompts 保留用户原文。
- 上游：`packages/agent/src/compaction/compaction.ts:216/246/462/740`；`coding-agent/src/session/context-settings.ts:252/308`；`session-handoff.ts:39`。
- 通道：**nodeServer POST**（复用 `IdeSettingsRpc` 的 `set`，无需新 URL）；消费在主进程服务层。
- 下游现状：`compactionSettings.ts:23/67`、`modelCompactionThresholdCore.ts:34/41/108`。
- 入参 / 出参（设置 schema 扩展）：

```ts
export interface CompactionSettings {
  enabled: boolean;
  strategy?: 'context-full' | 'handoff' | 'shake' | 'snapcompact' | 'off';
  thresholdPercent?: number;
  thresholdTokens?: number;
  baseWindowTokens?: number;
  midTurnEnabled?: boolean;
  reserveTokens?: number;
  keepRecentTokens: number;
  autoContinue?: boolean;
  /** 新增：摘要输出上限（token） */
  summaryMaxTokens?: number;
  /** 新增：handoff 超时（秒） */
  handoffTimeoutSeconds?: number;
  /** 新增：默认阈值绝对封顶（token），缺省 690000 */
  thresholdCeilingTokens?: number;
  /** 新增：文本回退时保留用户原文的轮数/条数 */
  retainedPrompts?: number;
}

export interface ModelCompactionThreshold {
  thresholdTokens: number;
  source: 'tier' | 'fallback' | 'config';
  tierKey: string | null;
  configKey?: string;
  /** 新增：是否触发绝对封顶 */
  ceilingApplied: boolean;
}
```

- 错误码：`invalid-settings`（非法数值由 `set` 归一/拒绝）。
- 超时：30s（设置写入）。
- 幂等：`set` 整包写入幂等；数值 `<=0` 视为未配置。
- 落点：`aiRuntime/prompt/compactionSettings.ts`、`aiRuntime/ide/chat/modelCompactionThresholdCore.ts`、`ideChatService.generateHistorySummary`、新增 `summaryWindowBudgetCore.ts`。
- 测试：`__tests__/compactionSettingsCeiling.test.ts`（新增）+ `__tests__/compactionSummaryWindow.test.ts`（新增）。

#### CT-12 reasoning 梯度发现 + 登录后默认模型采纳（P1-04 / P1-06）

- 用途：解析 `reasoning.supported_efforts` / `default_effort` / `reasoning_required`；登录成功后采纳默认模型。
- 上游：`packages/ai/src/utils/tool-call-loop-guard.ts` 同批 catalog discovery；`412e55c17f`（默认模型采纳）。
- 通道：**nodeServer POST**（扩展 `IdeSettingsActionsRpc` 的 `settings:discoverProviderModels` 响应）。
- 下游现状：`discoveredModelMetadataCore.ts:17/205/328`；`settingsActionsRpc.ts:210`。
- 入参 / 出参：

```ts
export interface DiscoveredReasoningLadder {
  /** 归一化 effort（小写、去重保序） */
  efforts: string[];
  /** 默认 effort */
  defaultEffort?: string;
  /** 是否强制选择 effort */
  requiresEffort: boolean;
  /** 来源：flat 方言优先于对象形态 */
  source: 'flat' | 'object' | 'native' | 'none';
}

export interface DiscoveredModelMetadata {
  // ...既有字段
  reasoningLadder?: DiscoveredReasoningLadder;
  /** provider 身份键（providerId/modelId） */
  identityKey?: string;
}

export interface DiscoverProviderModelsResult {
  ok: boolean;
  models: DiscoveredModelMetadata[];
  /** 登录后建议采纳的默认模型 */
  defaultModelId?: string;
  error?: string;
}
```

- 错误码：`provider-not-found`、`discovery-failed`、`invalid-params`。
- 超时：30s（发现为网络调用时放大到 60s）。
- 幂等：只读发现；写默认模型为幂等 set。
- 落点：`aiHelper/ai/provider/discoveredModelMetadataCore.ts`、`listModelsParse.ts`、`omp/discovery.ts`、`server/ideAsync/settingsActionsRpc.ts`、`server/ideAsync/providerOauthRpc.ts`。
- 测试：`__tests__/reasoningLadderDiscovery.test.ts`（新增）+ `__tests__/providerDefaultModelAdoption.test.ts`（新增）。

#### CT-13 provider 身份键 + thinking 阶梯（P0-10）

- 用途：以开放身份键（provider/model）替代封闭枚举，thinking 阶梯对象化；与既有枚举映射并存。
- 上游：`packages/catalog`、`omptype`（`a6334dcd1a` 等）。
- 通道：**服务层 + 目录发现响应**（复用 CT-12 的 `DiscoveredModelMetadata`）。
- 下游现状：`discoveredModelMetadataCore.ts`、`thinkingProviderOptionsCore.ts`、`ideProviderIdentityStore.ts`。
- 入参 / 出参：

```ts
export interface ProviderIdentityKey {
  providerId: string;
  modelId: string;
  /** 可选 vendor/endpoint 归一 */
  vendorId?: string;
}

export interface ThinkingLadder {
  levels: Array<{ id: string; label: string; budgetTokens?: number }>;
  defaultLevelId?: string;
  /** 是否必须选择 */
  required: boolean;
}

export interface ModelThinkingMetadata {
  identity: ProviderIdentityKey;
  ladder?: ThinkingLadder;
}
```

- 错误码：无（内部）。
- 超时：无。
- 幂等：只读。
- 落点：`aiHelper/ai/provider/discoveredModelMetadataCore.ts`、`aiRuntime/ide/chat/thinkingProviderOptionsCore.ts`、`aiRuntime/ide/chat/ideProviderIdentityStore.ts`。
- 测试：`__tests__/providerIdentityThinkingLadder.test.ts`（新增）。

### 3.4 工具 / 外设 / Rust

#### CT-14 Rust R1-R4 nodeServer 路由（P1 11 / D2）

- 用途：diff / token / grep / glob 原生能力经 nodeServer 暴露给渲染侧；主进程同步调用点直连适配层。
- 上游：`crates/diff`、`crates/xfs`、`packages/natives/native/index.d.ts`（签名见 R3-08 §2）。
- 通道：**nodeServer POST**（新增 8 条业务 + 1 条可选状态）。
- 下游现状：`consts/router.ts` 无 `PiNatives*`；`lazyGroups.ts` 无组；`piNativesVcs.ts` 仅 vcs。
- 新增 URL / 入参 / 出参：

```ts
PiNativesDiffLines          = '/ai/pi-natives/diff/lines',
PiNativesDiffWords          = '/ai/pi-natives/diff/words',
PiNativesDiffLineRuns       = '/ai/pi-natives/diff/line-runs',
PiNativesDiffLineRunsWithin = '/ai/pi-natives/diff/line-runs-within',
PiNativesStructuredPatch    = '/ai/pi-natives/diff/structured-patch',
PiNativesCountTokens        = '/ai/pi-natives/count-tokens',
PiNativesGrep               = '/ai/pi-natives/grep',
PiNativesGlob               = '/ai/pi-natives/glob',
PiNativesStatus             = '/ai/pi-natives/status',
```

```ts
export interface DiffTextRequest { oldText: string; newText: string }
export interface DiffWithinRequest extends DiffTextRequest { maxEdits: number }
export interface StructuredPatchRequest extends DiffTextRequest { context?: number }
export interface CountTokensRequest { input: string | string[]; encoding?: string }
export interface PiNativesGrepRequest {
  pattern: string; path: string; glob?: string; exclude?: string[];
  recursive?: boolean; type?: string; ignoreCase?: boolean; multiline?: boolean;
  hidden?: boolean; gitignore?: boolean; followLinks?: boolean;
  maxCount?: number; offset?: number; contextBefore?: number; contextAfter?: number;
  maxColumns?: number; mode?: string; maxCountPerFile?: number; timeoutMs?: number;
}
export interface PiNativesGlobRequest {
  pattern: string; path: string; fileType?: number; recursive?: boolean;
  followLinks?: boolean; hidden?: boolean; maxResults?: number; gitignore?: boolean;
  sortByMtime?: boolean; includeNodeModules?: boolean; timeoutMs?: number;
}
export interface PiNativesStatusResult {
  ok: boolean;
  available: boolean;
  version: string | null;
  source: 'esm' | 'require' | 'none';
  missing: string[];
}
```

- 错误码：`BadRequest`、`Unavailable`、`EncodingUnavailable`、`AbortError`、`TimeoutError`、`InvalidPattern`、`PathNotFound`、`NativeError`（详见 R3-08 §7.4）。
- 超时：grep 30000ms、glob 5000ms、diff/token 30s（nodeServer）；主进程直调保留 `AbortSignal`。
- 幂等：纯函数只读；小文本阈值（<2KB / <50 行）走 JS 回退，避免往返倒挂。
- 落点：新增 `src/main/utils/aiRuntime/native/{nativeAddonLoader,nativeDiffCore,nativeTokenCore,nativeFsCore,nativeFeatureFlags,nativeTypes}.ts`；`server/ai/piNatives.ts`；`router/ai/piNatives.ts`；`router/lazyGroups.ts`（新增 piNatives 组）。
- 测试：`__tests__/piNativesRoutes.test.ts`（新增）+ `__tests__/nativeAddonLoader.test.ts`（新增）。

#### CT-15 新 native 能力接入（P1-09）

- 用途：把 `analyzeBashApproval` / `ShellDeadline` / `ShellAccess` / `TouchSession` / `MessageCounter` / `ThinkingReplay` 登记为可选能力，缺失 fail-loud/回退。
- 上游：`packages/agent/src/tokenizer.ts:17/225/591`；`packages/natives/native/index.d.ts`。
- 通道：**服务层 + `PiNativesStatus` 响应扩展**。
- 下游现状：无对应调用点；`piNativesVcs.ts:45` 版本提示写死。
- 入参 / 出参：

```ts
export interface NativeCapabilityMatrix {
  analyzeBashApproval: boolean;
  shellDeadline: boolean;
  shellAccess: boolean;
  touchSession: boolean;
  messageCounter: boolean;
  thinkingReplay: boolean;
}

export interface PiNativesStatusResult {
  ok: boolean;
  available: boolean;
  version: string | null;
  source: 'esm' | 'require' | 'none';
  missing: string[];
  /** 新增：能力矩阵 */
  capabilities: NativeCapabilityMatrix;
}
```

- 错误码：`Unavailable`（必需能力缺失）；可选能力缺失仅告警。
- 超时：5s（探测）。
- 幂等：探测结果进程内缓存。
- 落点：`aiRuntime/native/nativeAddonLoader.ts`、`nativeFeatureFlags.ts`、`server/ai/piNatives.ts`。
- 测试：`__tests__/nativeCapabilitiesStatus.test.ts`（新增）。

#### CT-16 异步 job id 分类兼容（P0-11）

- 用途：宽进识别 worker slug、旧 `bg_N`、本地 `job_*`，不改写 id 本身。
- 上游：`1122fba3af`（slug；**19.4.0/19.4.1 均未发版**，本轮只做兼容预留）。
- 通道：**服务层**（`proc://` 解析与 registry）；无新 URL。
- 下游现状：`workerAsyncJobRegistry.ts`、`ideProcUrlCore.ts`（见 deep-09 §2.2）。
- 入参 / 出参：

```ts
export type AsyncJobIdOrigin = 'worker-slug' | 'worker-legacy' | 'local';

export interface AsyncJobIdClass {
  /** 原样 id，所有查表/终止的键 */
  id: string;
  origin: AsyncJobIdOrigin;
}

export function isValidAsyncJobId(rawId: string): boolean;
export function classifyAsyncJobId(rawId: string): AsyncJobIdClass;
```

- 错误码：`invalid-job-id`（含 `/`、`.`、`..`、空串）。
- 超时：无。
- 幂等：只读分类；不得把 `bg_N` 改写成 slug。
- 落点：`aiRuntime/ide/chat/workerAsyncJobRegistry.ts`、`aiRuntime/ide/chat/ideProcUrlCore.ts`、`ideAsyncJobs.ts`。
- 测试：`__tests__/asyncJobIdCompat.test.ts`（新增）。

#### CT-17 browser relay `pastSessions` / `resume`（P1-09）

- 用途：历史浏览器会话切换 / 续开。
- 上游：`packages/browser-relay` 的 `PanelCall.pastSessions`、`ToNativeHostMessage.open.resume`（deep-09 §4）。
- 通道：**无 nodeServer 契约**（协议在扩展↔relay 之间）。推荐 **方案 A（不移植）**：基于 Yuna thread store 自研历史切换；仅当产品确认需要 omp RPC 会话模型才走方案 B。
- 下游现状：`aiRuntime/ide/browser/v2/protocol.ts:85`（`PanelCall`）、`:162`（`ToNativeHostMessage`），无 `pastSessions`/`resume`。
- 若走方案 B 的接口：

```ts
export interface PanelPastSession {
  path: string;
  id: string;
  cwd: string;
  title: string | null;
  prompt: string;
  modified: number;
}

export type PanelCall =
  | { op: 'collabHosts' }
  | { op: 'collabLink'; instanceId: string }
  | { op: 'installs' }
  | { op: 'pastSessions'; cwds: string[] };

export type ToNativeHostMessage =
  | { t: 'open'; cwd: string; extensionId: string; resume?: string }
  | { t: 'link'; extensionId: string }
  | { t: 'rpc'; line: string }
  | { t: 'relay'; line: string };
```

- 错误码：`unknown-op`、`session-not-found`（方案 B）。
- 超时：无（协议消息）。
- 幂等：`open` 同一 `resume` 多次以 relay 侧会话锁为准。
- 落点：`aiRuntime/ide/browser/v2/protocol.ts`、`resources/browser-relay/extension/worker/panel-handlers.js`（仅方案 B）。
- 测试：`__tests__/browserRelayPastSessions.test.ts`（条件新增；方案 A 则不计）。

### 3.5 基础设施 / 交付

#### CT-18 stats 审批 + AI credits（aiu）数据面（P1-08）

- 用途：审批记录回放与用量账本增加 AI credits（`aiu_nano`，`NULL≠0`）。
- 上游：`packages/agent`/`packages/coding-agent` 的 `Usage.aiu`、`SessionAiu { nano, unknownCalls }`（deep-09 §6）。
- 通道：**nodeServer POST**（扩展 `IdeObservabilityRpc` 新动作）。
- 下游现状：`observabilityRpcCore.ts:283/286`；`usageJournalCore.ts` 无 aiu。
- 入参 / 出参：

```ts
export interface UsageAiu {
  /** AI credits，nano 单位；undefined=缺失，不等于 0 */
  nano?: number;
  unknownCalls: number;
}

export interface ApprovalRecordView {
  id: string;
  threadId: string;
  toolName: string;
  decision: 'allow' | 'deny' | 'session';
  at: number;
}

export interface ObservabilityRpcRequest {
  action: 'approvalReplay' | 'usageJournalRange' | 'usageAiu';
  threadId?: string;
  from?: number;
  to?: number;
}

export interface ObservabilityRpcResult {
  ok: boolean;
  approvals?: ApprovalRecordView[];
  aiu?: UsageAiu;
  error?: string;
}
```

- 错误码：`unknown-action`、`thread-not-found`、`invalid-range`。
- 超时：30s。
- 幂等：只读；范围查询可缓存。
- 落点：`server/ideAsync/observabilityRpc{Core}.ts`、`aiRuntime/ide/stats/{usageJournalCore,usageJournalAggregate,statsQueryCore}.ts`。
- 测试：`__tests__/statsApprovalAiu.test.ts`（新增）。

#### CT-19 市场插件依赖安装（P1-03）

- 用途：市场插件安装时按 `--production --ignore-scripts` 安装依赖，scope 消歧。
- 上游：`packages/coding-agent/src/extensibility/*`（市场依赖安装）。
- 通道：**nodeServer POST**（扩展既有 `IdePluginRpc` 动作 `plugins:install` / 新增 `plugins:installDependencies`）。
- 下游现状：`pluginRpc.ts:240`（`plugins:install`）。
- 入参 / 出参：

```ts
export interface PluginDependencyInstallRequest {
  action: 'plugins:installDependencies';
  pluginId: string;
  /** 仅生产依赖，忽略生命周期脚本 */
  productionOnly: true;
  ignoreScripts: true;
  /** 依赖 scope 消歧（可选） */
  scopes?: string[];
}

export interface PluginDependencyInstallResult {
  ok: boolean;
  installed: string[];
  skipped: string[];
  error?: string;
}
```

- 错误码：`plugin-not-found`、`dependency-install-failed`、`scope-conflict`。
- 超时：300s（依赖安装）。
- 幂等：已安装依赖跳过；并发安装同一 plugin 由服务层单飞。
- 落点：`server/ideAsync/pluginRpc.ts`、`aiRuntime/ide/plugins/*`（安装服务）。
- 测试：`__tests__/pluginDependencyInstall.test.ts`（新增）。

#### CT-20 SQLite 幂等 schema + stats 并发 init（P0-12）

- 用途：多进程/并发下 schema 初始化幂等、BUSY 有界重试、stats 并发 init 防护。
- 上游：`packages/coding-agent/src/utils/*`、`stats/*`。
- 通道：**服务层**（无 URL）。
- 下游现状：`aiRuntime/ide/stats/{statsStoreLock,usageJournalStore,usageRollupStore}.ts`；knex 无 `query_only`。
- 入参 / 出参：

```ts
export interface SchemaEnsureOptions {
  /** BUSY 重试上限 */
  maxBusyRetries: number;
  /** 基础退避（毫秒） */
  baseBackoffMs: number;
}

export interface SchemaEnsureResult {
  /** 本次是否实际创建/迁移 */
  changed: boolean;
  version: number;
}

export function ensureSchemaIdempotent(db: unknown, options: SchemaEnsureOptions): Promise<SchemaEnsureResult>;
```

- 错误码：`schema-locked`、`schema-version-mismatch`。
- 超时：单次最多 5 次重试，总上限 10s。
- 幂等：`CREATE TABLE IF NOT EXISTS` + 版本表；并发 init 用单飞 Promise。
- 落点：`aiRuntime/ide/stats/*`、新增 `aiRuntime/core/storage/sqliteSchemaCore.ts`。
- 测试：`__tests__/sqliteIdempotentSchema.test.ts`（新增）+ `__tests__/statsConcurrentInit.test.ts`（新增）。

#### CT-21 版本单一来源治理（P1-10）

- 用途：`build/ide-tool-poc/package.json` 的 engine pin 作为唯一真源；arm64 回退显式化、fail-loud。
- 上游：交付重构（deep-09 §5）。
- 通道：**服务层 / 构建脚本**；`PiNativesStatus.version` 回显。
- 下游现状：`scripts/lib/worker-staging-core.ts:5`、`scripts/natives-matrix.mjs:26/28`、`piNativesVcs.ts:45`、`build/ide-tool-poc/package.json:6`。
- 入参 / 出参：

```ts
export interface EngineVersionSource {
  version: string;
  source: string;
}

export interface NativesArm64Fallback {
  leafVersion: string;
  jsVersion: string;
}

export function readCanonicalEngineVersion(): EngineVersionSource;
export function resolveArm64Fallback(canonical: string): NativesArm64Fallback | null;
```

- 错误码：`engine-version-missing`、`engine-version-invalid`、`arm64-fallback-unavailable`。
- 超时：无。
- 幂等：函数内读取，不顶层求值。
- 落点：新增 `scripts/lib/engine-version.mjs`、`scripts/{bundle-ide-tool,natives-matrix}.mjs`、`scripts/lib/worker-staging-core.ts`、`piNativesVcs.ts`。
- 测试：`scripts/__tests__/engineVersionSource.test.ts`（新增）。

#### CT-22 relay 重连退避 + Retry-After HTTP-date（P1-08）

- 用途：中继重连指数退避；解析 HTTP-date 形式的 `Retry-After`。
- 上游：`packages/coding-agent` relay/retry 增量。
- 通道：**服务层**（无 URL）。
- 下游现状：`aiRuntime/ide/browser/v2/{runtime,daemon}.ts`、`aiRuntime/core/retryAfterCore.ts`（仅数字秒）。
- 入参 / 出参：

```ts
export interface ReconnectBackoffPlan {
  attempt: number;
  delayMs: number;
  jitterMs: number;
  exhausted: boolean;
}

export function computeReconnectDelay(attempt: number, baseMs: number, maxMs: number): ReconnectBackoffPlan;
export function parseRetryAfterMs(headerValue: string | undefined, nowMs: number): number | undefined;
```

- 错误码：无。
- 超时：单次重连上限 30s。
- 幂等：纯函数。
- 落点：`aiRuntime/ide/browser/v2/runtime.ts`、`aiRuntime/core/retryAfterCore.ts`。
- 测试：`__tests__/relayReconnectBackoff.test.ts`（新增）。

#### CT-23 空闲投递 1s 窗口 + takeIdle（P1-01）

- 用途：队列投递在 1s 空闲窗口内合并，`takeIdle` 取出可立即派发的队首。
- 上游：`packages/coding-agent/src/session/*`（`takeIdle`、1s 窗口）。
- 通道：**nodeServer POST**（扩展 `IdeChatRpc` 的 `queue:take` args）。
- 下游现状：`chatRpc.ts:11434`（`queue:take`）、`ideChatQueue.ts`。
- 入参 / 出参：

```ts
export interface QueueTakeRequest {
  threadId: string;
  /** 空闲窗口（毫秒），缺省 1000；0=立即 */
  idleWindowMs?: number;
  /** 仅取 idle 队首 */
  idleOnly?: boolean;
}

export interface QueueTakeResult {
  ok: boolean;
  item?: { id: string; threadId: string; text: string };
  /** 未到空闲窗口 */
  waiting?: boolean;
  error?: string;
}
```

- 错误码：`thread-not-found`、`queue-empty`、`invalid-params`。
- 超时：30s。
- 幂等：同一 item 只被取出一次；重复 take 返回 `queue-empty`。
- 落点：`server/ideAsync/chatRpc.ts`、`aiRuntime/ide/chat/ideChatQueue.ts`。
- 测试：`__tests__/chatIdleDelivery.test.ts`（新增）。

#### CT-24 AI usage / thinking duration / overflow / discarded attempt 事件字段（P1-05）

- 用途：把 usage 归属、thinking 时长、overflow 分类、丢弃重试计费送到渲染层。
- 上游：`packages/ai`（Responses/Codex 缓存 usage、`onDiscardedAttempt`、overflow-by-code）。
- 通道：**Electron IPC**（`ide-chat:event` 扩展字段）。
- 下游现状：`ideChatService.ts:20440`；`usageStatsService.ts`。
- 入参 / 出参：

```ts
export interface ChatUsageDelta {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  totalTokens?: number;
  /** 成本（可选） */
  cost?: { amount: number; currency: string };
}

export interface ChatTurnMetaEvent {
  type: 'turn_meta';
  threadId: string;
  messageId: string;
  usage?: ChatUsageDelta;
  thinkingDurationMs?: number;
  overflow?: { kind: 'context-length' | 'code' | 'message'; matchedCode?: string };
  discardedAttempt?: { attempt: number; reason: string; billable: boolean };
}
```

- 错误码：无（事件）。
- 超时：无。
- 幂等：同一 `messageId` 的 usage 以最后一次为准（覆盖而非累加）。
- 落点：`ideChatService.ts`、`aiRuntime/ide/chat/usageStatsService.ts`、`aiRuntime/ide/stats/usageJournalCore.ts`。
- 测试：`__tests__/chatEventUsageFields.test.ts`（新增）。

#### CT-25 工具结果渲染围栏（P1-02）

- 用途：主进程把 edit `notice`/`checkoutNotice`、bash `access`/`changes`、write 截断、glob `limit` 编码进文本围栏，渲染层解析成分段卡片。
- 上游：`packages/coding-agent/src/tools/details/{edit,bash}.ts`、write 截断、glob limit（deep-09 §3）。
- 通道：**服务层文本围栏**（随 `ide-chat:event` 的 assistant 文本下发）；无新 URL。
- 下游现状：`ideNativeTools.ts`（`appendEditResultDiff` 附近）、`renderer/.../agentChatSegments.ts`。
- 入参 / 出参（围栏载荷）：

```ts
export interface EditNoticeFencePayload {
  notice?: string;
  perFile?: Array<{ path: string; notice: string }>;
}

export interface BashChangePreview {
  tool: 'edit' | 'write';
  path: string;
  diff?: string;
  content?: string;
  isNew?: boolean;
  exitCode?: number;
}

export interface BashChangesFencePayload {
  access?: 'read' | 'write' | 'execute';
  changes: BashChangePreview[];
}

export interface WriteTruncationFencePayload {
  path: string;
  requestedBytes: number;
  writtenBytes: number;
  truncated: boolean;
}

export interface GlobLimitFencePayload {
  requested: number;
  returned: number;
  limit: number;
  truncated: boolean;
}
```

- 错误码：围栏解析失败时降级为纯文本，不影响主消息。
- 超时：无。
- 节流：围栏内容设字符上限（单段 64KB / 总 256KB），超出截断并带 `truncated:true`。
- 落点：`aiRuntime/ide/chat/ideNativeTools.ts`、`aiRuntime/ide/chat/ideToolResultDetails.ts`、`renderer/packages/ide/src/features/yuna/utils/agentChatSegments.ts`。
- 测试：`__tests__/toolResultFences.test.ts`（新增）。

---

## 4. 通道选型理由

| 通道 | 适用契约 | 理由 |
|---|---|---|
| **nodeServer POST** | CT-04/06/07/08/10/12/14/15/18/19/23 | 请求/响应、可幂等、渲染侧统一 `useRequest`；主进程已有 `LogicStrategyPattern` 与懒加载，无需新框架。 |
| **Electron IPC 推送**（`ide-chat:event` / `broadcastToYunaWindows`） | CT-02/07（表单）/24/25 | 现有聊天流已是 IPC 广播（`ideChatService.ts:2437/20440`）；流式增量与交互表单需要「主进程主动推」，nodeServer 是请求驱动，不适合。 |
| **SSE（仅 GET）** | CT-05（MCP 状态） | 已有 `/mcp/status/events`（`router/index.ts:466`）与 `sseEventBatcher`，状态多播天然适配；避免每窗口轮询。 |
| **纯服务层（无路由）** | CT-01/03/05/09/13/16/17/20/21/22 | 逻辑在主进程内闭环，渲染层不直接消费；新增路由只会扩大攻击面与维护面。 |
| **原生对话框 IPC** | 无新增 | 现有 `YunaWindowPick`/`FileSelect` 已覆盖；按 AGENTS「原生对话框可走 IPC」，本轮不新增。 |

补充：
- **禁止 `localhost`**：所有回调服务器、SSE、axios 基址写 `127.0.0.1`（AGENTS + `scripts/check-localhost-banned.mjs`）。
- **禁止 `any`**：所有路由 handler 入参用 `unknown` + 类型守卫收窄；返回用显式 interface。
- **Modal 挂载**：新增表单（CT-07）必须挂到当前窗口容器（`document.getElementById(containerId)`），不得挂 `document.body`。

---

## 5. TDD 测试文件规划

### 5.1 新增测试文件（30 个）

| 契约 | 新增测试文件 | 层 |
|---|---|---|
| CT-01 | `src/main/utils/aiRuntime/ide/chat/__tests__/restoreInterruptedTurnNoReplay.test.ts` | 服务层 |
| CT-02 | `src/main/utils/aiRuntime/ide/chat/__tests__/llmErrorClassifyFlags.test.ts` | 服务层 |
| CT-03 | `src/main/utils/aiRuntime/ide/chat/__tests__/ideToolCallLoopGuardDrift.test.ts` | 服务层 |
| CT-04 | `src/main/utils/aiRuntime/ide/lsp/__tests__/lspServerExitDetection.test.ts` | 服务层 |
| CT-05 | `src/main/utils/aiRuntime/mcp/host/__tests__/mcpRemoteSseKeepalive.test.ts` | 服务层 |
| CT-06 | `src/main/utils/aiRuntime/mcp/__tests__/mcpMountService.test.ts` + `src/main/utils/nodeServer/server/ai/__tests__/mcpMountHandlers.test.ts` | 服务 + 路由 |
| CT-07 | `src/main/utils/aiRuntime/mcp/__tests__/mcpElicitationBroker.test.ts` + `src/main/utils/nodeServer/server/ai/__tests__/mcpElicitationHandler.test.ts` | 服务 + 路由 |
| CT-08 | `src/main/utils/aiRuntime/mcp/__tests__/mcpOAuthOwnership.test.ts` | 服务层 |
| CT-09 | `src/main/utils/aiRuntime/mcp/__tests__/mcpMediaBlobAndGrants.test.ts` | 服务层 |
| CT-10 | `src/main/utils/aiHelper/ai/provider/omp/__tests__/ompOAuthCallbackServer.test.ts` + `.../ompSecureCompare.test.ts` | 服务层 |
| CT-11 | `src/main/utils/aiRuntime/prompt/__tests__/compactionSettingsCeiling.test.ts` + `src/main/utils/aiRuntime/ide/chat/__tests__/compactionSummaryWindow.test.ts` | 服务层 |
| CT-12 | `src/main/utils/aiHelper/ai/provider/__tests__/reasoningLadderDiscovery.test.ts` + `.../providerDefaultModelAdoption.test.ts` | 服务层 |
| CT-13 | `src/main/utils/aiHelper/ai/provider/__tests__/providerIdentityThinkingLadder.test.ts` | 服务层 |
| CT-14 | `src/main/utils/aiRuntime/native/__tests__/piNativesRoutes.test.ts` + `.../nativeAddonLoader.test.ts` | 服务 + 路由 |
| CT-15 | `src/main/utils/aiRuntime/native/__tests__/nativeCapabilitiesStatus.test.ts` | 服务层 |
| CT-16 | `src/main/utils/aiRuntime/ide/chat/__tests__/asyncJobIdCompat.test.ts` | 服务层 |
| CT-17 | `src/main/utils/aiRuntime/ide/browser/v2/__tests__/browserRelayPastSessions.test.ts`（条件） | 服务层 |
| CT-18 | `src/main/utils/nodeServer/server/ideAsync/__tests__/statsApprovalAiu.test.ts` | 路由 |
| CT-19 | `src/main/utils/nodeServer/server/ideAsync/__tests__/pluginDependencyInstall.test.ts` | 路由 |
| CT-20 | `src/main/utils/aiRuntime/core/storage/__tests__/sqliteIdempotentSchema.test.ts` + `src/main/utils/aiRuntime/ide/stats/__tests__/statsConcurrentInit.test.ts` | 服务层 |
| CT-21 | `scripts/__tests__/engineVersionSource.test.ts` | 脚本 |
| CT-22 | `src/main/utils/aiRuntime/ide/browser/v2/__tests__/relayReconnectBackoff.test.ts` | 服务层 |
| CT-23 | `src/main/utils/nodeServer/server/ideAsync/__tests__/chatIdleDelivery.test.ts` | 路由 |
| CT-24 | `src/main/utils/aiRuntime/ide/chat/__tests__/chatEventUsageFields.test.ts` | 服务层 |
| CT-25 | `src/main/utils/aiRuntime/ide/chat/__tests__/toolResultFences.test.ts` | 服务层 |

> 计数：25 条契约对应 30 个新增文件（CT-06/07/10/11/12/14/20 各 2 个）；CT-17 为条件项，方案 A 时为 29 个。

### 5.2 需扩展的既有测试（约 20 个）

- `src/main/utils/aiRuntime/core/__tests__/llmErrorClassifyCore.test.ts`（CT-02）
- `src/main/utils/aiRuntime/ide/chat/__tests__/` 下：`chatRpcResumeWiring.test.ts`、`chatGateResumeThinking.test.ts`、`chatRpcQueueLiveSteered.test.ts`（CT-01/23）
- `src/main/utils/aiRuntime/ide/chat/__tests__/ideProcUrlCore.test.ts`、`workerAsyncJobRegistry.test.ts`（CT-16）
- `src/main/utils/aiRuntime/mcp/store`/`router` 既有 MCP 测试（CT-05/06/07/08）
- `src/main/utils/nodeServer/server/ideAsync/__tests__/settingsRpc.test.ts`、`settingsActionsRpc.*.test.ts`（CT-11/12）
- `src/main/utils/nodeServer/server/ideAsync/__tests__/providerOauth.test.ts`、`providerOauthDefaultModel.test.ts`（CT-10/12）
- `src/main/utils/nodeServer/server/ideAsync/__tests__/observabilityRpc.test.ts`（CT-18）
- `src/main/utils/aiRuntime/ide/stats/__tests__/usageJournal*.test.ts`（CT-18/20/24）
- `src/main/utils/aiRuntime/ide/browser/v2/__tests__/*`（CT-17/22）
- `src/renderer/packages/ide/src/features/yuna/utils/__tests__/agentChatSegments*.test.ts`（CT-25）

---

## 6. 冲突与复用

| 新增/扩展 | 既有对象 | 复用/冲突结论 |
|---|---|---|
| `McpMount`/`McpUnmount`/`McpMountList`/`McpDescribe` | `IdeMcpRpc`（`ide.` 临时 server，`ideMcpRpc.ts:58`） | **分层复用**：`IdeMcpRpc` 继续服务 IDE 临时 server；新路由只服务 config/activate mount，禁止改 `ide.` 前缀语义。 |
| `McpElicitation` | ACP `CodeCliAcpElicitation`（`codeCliAcp.ts:1058`） | **共用队列**：`mcpElicitationBroker` 与 ACP 表单统一主进程队列；同一 `sessionId` 同时只允许一个活动表单。 |
| `McpReauthorize`/`McpUnauthorize` 扩参 | `McpService.ts:308/332` | 向后兼容：新增字段可选；旧渲染侧调用不受影响。 |
| `IdeProviderOauthRpc` 新动作 | 既有 `settings:runProviderOAuthLogin` / `cancel` | 同 URL 扩动作；`action` 分发表新增分支，旧分支不动。 |
| `IdeSettingsRpc.set` 新字段 | `settingsRpc.ts:667` 整包写入 | 新字段进入 `CompactionSettings`/`DiscoveredModelMetadata`，旧字段缺省不破坏。 |
| `IdeSettingsActionsRpc` 响应扩展 | `settings:discoverProviderModels` | 新增可选字段 `reasoningLadder`/`defaultModelId`，旧消费方忽略。 |
| `IdeServiceRpc` 新动作 | `services:status` | 新动作 `services:lspStatus`，与既有 `services:list/status/logs/stop/restart` 并列。 |
| `IdeObservabilityRpc` 新动作 | `approvalReplay`/`usageJournalRange` | 新动作 `usageAiu`；旧动作返回字段加可选 `aiu`。 |
| `IdePluginRpc` 新动作 | `plugins:install` | 新动作 `plugins:installDependencies`，不改变既有安装流程；若合并需产品确认（见 §7）。 |
| `PiNatives*` 路由 | 既有 `fileTool`/`contentSearch` | 纯新增，懒加载组独立，避免启动期加载 addon。 |
| `McpStatusEvents` 字段扩展 | `mcp/types.ts:97` | 新增可选 `transport`，SSE 兼容旧客户端。 |

---

## 7. 风险与待决

### 7.1 风险

1. **MCP mount 与 IDE 临时 server 语义重叠**（高）：必须明确 `origin` 三态（config/ephemeral/mounted），否则 `listServers` 会双计或误卸载。缓解：CT-06 显式 `origin`，`IdeMcpRpc` 保持不变。
2. **Elicitation 双弹窗**（高）：MCP 与 ACP 若各建队列，同一会话可能叠两个表单。缓解：CT-07 统一 broker + `sessionId` 单活动表单。
3. **OAuth 回调安全**（高）：`access_denied` 必须与 `stateMatches` 同时成立；恒定时间比较不得退化为 `===`。缓解：CT-10 独立 `secureCompare` + 单测覆盖等长/不等长/超长。
4. **压缩阈值变更影响成本/延迟**（中）：690K 封顶会改变 1M 窗口模型行为。缓解：灰度开关 + shadow 对拍（沿用 R4-06）。
5. **Rust 原生加载 Electron 兼容**（中）：`import.meta.dir` 在 Electron/Node v24 可能 undefined。缓解：`createRequire(.node)` 兜底 + 缺失导出 fail-loud（CT-14）。
6. **文本围栏体积膨胀**（中）：bash changes/diff 可能很大。缓解：CT-25 限长 + 截断标记，围栏只服务展示。
7. **stats aiu `NULL≠0`**（中）：旧数据缺失字段不能被当作 0。缓解：CT-18 用 `undefined` 表达缺失，写库显式 NULL。

### 7.2 待决（未确认，禁止臆测）

1. **CT-17 浏览器中继**：是否移植 `pastSessions`/`resume` 取决于产品是否需要 omp RPC 会话模型；推荐方案 A（基于 Yuna thread store 自研），需 Sir/产品确认。
2. **CT-19 插件依赖安装**：是新增独立动作还是并入 `plugins:install` 事务，需与插件市场负责人确认；`--ignore-scripts` 是否对所有市场源强制。
3. **CT-06 MCP mount 的连接超时**：现有 `McpServerConfig.timeout` 语义与 mount `options.timeoutMs` 的优先级需确认。
4. **CT-10 OAuth device-bound**：下游以 Electron `safeStorage`/本地存储为主，是否还需要「不进入共享/代理存储」的显式标记需安全负责人确认。
5. **CT-11 `thresholdCeilingTokens` 是否暴露到 UI**：上游为内置常量；下游是否允许用户覆盖未定。
6. **CT-13 thinking 阶梯的 UI 消费时机**：本轮只要求发现层解析保存，是否立即接入 thinking 选择器需产品确认。
7. **CT-24 `discardedAttempt.billable`**：丢弃重试是否计费的判定归属（provider 返回 vs 本地估算）需与 05-ai 轨确认。

---

## 8. 结论

1. R5-09 的核心不是「再造一套 RPC」，而是**在既有 `NodeIPCServerUrl` + `LogicStrategyPattern` + `ide-chat:event` 三条主通道上做增量契约**：新增 4 条 MCP 管理路由、1 条 MCP 表单回执路由、9 条 Rust 原生路由；其余通过既有 URL 扩动作/扩字段。
2. 所有新增接口均以 `interface` 表达，**无 `any`**；错误码沿用 kebab 字符串；超时/幂等/节流逐条给出。
3. 最大冲突面是 MCP（mount vs IDE 临时、MCP vs ACP 表单），已给出分层与共用队列方案；最大安全面是 OAuth 回调，已给出恒定时间比较与取消语义。
4. 实施顺序建议：先 CT-14（Rust 路由，独立低耦合）→ CT-06/07/08/09（MCP 组）→ CT-10/11/12（Provider/设置）→ CT-01/02/03（Agent 核心）→ CT-18/19/20/21/22（基础设施）→ CT-23/24/25（展示与事件）。每步先落 TDD 测试文件，再接线。
5. 本文件仅为契约设计；未修改任何业务代码，未提交，未触碰上游。
