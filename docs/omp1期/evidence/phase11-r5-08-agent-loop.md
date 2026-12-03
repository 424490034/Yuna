# R5-08：Agent 循环 / 重试 / 取消 / 中止语义差异（v19.2.1 → v19.4.0）

> 探索范围：上游 `packages/agent`、`packages/coding-agent`（session/task）、`packages/ai`（error/retry）；下游 `src/main/utils/aiRuntime/**`。
> 基线 `v19.2.1`，目标 `v19.4.0`（`v19.4.1` 未发布，未使用）。
> 所有结论均附命令与行号；未确认项在 §8 单列。摘录均 ≤80 行。

---

## 1. 结论摘要

- **主循环状态机本体几乎稳定**：`packages/agent/src/agent-loop.ts` 的 `runLoopBody` 双层 `while`、暂停门、deadline 检查、steer 注入边界在 19.2.1→19.4.0 无结构性变化；改动集中在 tool 描述继承、`unresolvedToolCallIds` 回传、approval 的 `prompts` 查询位。**通用 agent 循环没有“最大步数/最大轮数”上限**（`stepCounter` 仅用于遥测）。唯一真实“步数上限”在下游任务层（子代理预算）。
- **重试语义有三处实质变化**：
  1. 新增 `Flag.RetriesExhausted`（传输层已耗尽重试预算后，上层禁止同模型再重放，但仍允许走 fallback 链）。
  2. 新增 `isSignedContentRejection`：Anthropic 400 的“签名字内容被改”拒绝被明确判为「不重试/不轮换/不 fallback/不压缩」。
  3. 失败尾部清理从“只删最后一条 assistant”改为“连其未执行工具调用的合成结果一起删”（`failedTurnStart`），避免恢复后重放错误结果。
- **错误分类再细分**：新增 `DAILY_QUOTA_CAP_PATTERN`（按日配额归 `QUOTA_EXHAUSTED`）、`isModelScopedLimitText`（“limit for this model”只封模型不封账号）、`PLAN_REQUIRED_PATTERN`、`isOpenCodeFreeTierGateMessage`、`isClientAccessDisabledMessage`；传输瞬时词表大幅扩充（`UND_ERR_*`、`EAI_AGAIN`、`ECONNREFUSED` 等）。旧 Antigravity “exhausted your capacity / quota will reset” 分支被移除。
- **循环守卫升级**：`ToolCallLoopGuard` 新增「归一化指纹」与「未解析工具调用（unresolved_tool_call）」两类检测；对应 `AgentTurnEndContext.unresolvedToolCallIds`。
- **子代理递归默认值收紧**：`task.maxRecursionDepth` 默认值 **2 → 1**（`0`=完全禁用子代理，`1`=本会话可派生但子代理不可再派生）；`task.maxRuntimeMs` 默认仍 `0`（关闭）。
- **中止语义微调**：task executor 对 `INTERRUPTED_TURN_ERROR` 的入站信号现在归为 `shutdown`（走可恢复路径），此前只认 `ASYNC_JOB_MANAGER_SHUTDOWN_REASON`。
- **下游与上游是两套独立实现**：下游用 `autoRetryGateCore`（同模型自动重试上限 3）+ `decideTransportRetry`（传输退避）+ `providerRefusalCore` + 自有子代理预算（wall clock 30 min、step 120、request 60/30、depth 3、并发 4），语义与上游 `TurnRecovery`（`retry.maxRetries=10` 默认、fallback 链、usage-aware）**不对齐**，必须人工映射而非照搬。

---

## 2. 证据与命令

### 2.1 版本/范围确认

```
$ cd D:\code\oh-my-pi
$ git tag --list | Select-String "19\."
v19.2.1  v19.3.0  v19.4.0  v19.4.1
```

> 注：`v19.4.1` tag 存在但任务声明“未发布，不要用”，故全程使用 `v19.4.0`。

### 2.2 核心文件变更量（节选）

```
$ git diff --stat v19.2.1 v19.4.0 -- packages/agent/src packages/coding-agent/src/task packages/coding-agent/src/session packages/ai/src/error packages/ai/src/utils
 packages/agent/src/agent-loop.ts                   |  40 +-
 packages/agent/src/agent.ts                        | 111 ++--
 packages/agent/src/types.ts                        | 143 +++---
 packages/coding-agent/src/session/turn-recovery.ts | 223 +-
 packages/coding-agent/src/task/executor.ts         | 564 ++++++++++++++++------
 packages/coding-agent/src/task/settings.ts         |  13 +-
 packages/ai/src/error/flags.ts                     | 112 +++++++++--
 packages/ai/src/error/rate-limit.ts                |  92 +++++-----
```

> 关键：`agent-loop.ts` 仅 40 行增删，说明主循环状态机稳定；重试/恢复主体在 `turn-recovery.ts`、`flags.ts`、`rate-limit.ts`。

### 2.3 重试/错误分类相关稳定模块（未变更，作为基线语义）

```
$ git diff --stat v19.2.1 v19.4.0 -- packages/ai/src/error/retryable.ts packages/ai/src/error/abort.ts packages/ai/src/oneshot-retry.ts packages/ai/src/utils/retry-wait.ts packages/agent/src/pause.ts
（无输出 = 未变更）
```

---

## 3. 主循环状态机差异

### 3.1 循环结构（19.4.0，未结构性改动）

`packages/agent/src/agent-loop.ts` 的 `runLoopBody`：

```ts
// L1417 附近：外层循环
while (true) {
    let hasMoreToolCalls = true;
    // L1420 附近：内层循环（工具调用 + steering）
    while (hasMoreToolCalls || pendingMessages.length > 0) {
        if (isDeadlineExceeded(config.deadline)) { ...; return; }          // L1443 附近
        // 进程级暂停门：在两个动作边界轮询
        if (agentPauseGate.paused) {                                      // L1448 附近
            await waitForProcessPause(config, signal);
        }
        ...
    }
}
```

- **无最大步数**：`stepCounter` 只在 `StepCounter` 中自增并上报遥测（`buildAgentEndEvent(..., stepCounter.count)`），没有 `maxSteps` 判定。循环终止仅由 `isDeadlineExceeded`、`abort`、工具调用耗尽、终态工具结果、暂停保护等驱动。
- `isDeadlineExceeded`：`deadline !== undefined && Date.now() >= deadline`（`agent-loop.ts:1224`）。

### 3.2 deadline/超时实现（19.4.0，稳定）

```ts
// agent-loop.ts L1308 附近
if (config.deadline !== undefined) {
    const deadline = config.deadline;
    const deadlineAbortController = new AbortController();
    const deadlineReason = new DOMException("Deadline exceeded", "TimeoutError");
    // setTimeout 溢出 2^31-1ms 会立刻触发，故分片等待并复查
    const armDeadline = () => {
        const delay = deadline - Date.now();
        if (delay <= 0) deadlineAbortController.abort(deadlineReason);
        else deadlineTimer = setTimeout(armDeadline, Math.min(delay, MAX_TIMER_MS));
    };
    signal = signal ? AbortSignal.any([signal, deadlineAbortController.signal]) : deadlineAbortController.signal;
}
```

> 该段 19.2.1→19.4.0 无改动；超时通过 deadline→AbortSignal 合成实现，而非独立计时器路径。

### 3.3 19.4.0 新增：`unresolvedToolCallIds` 回传

`agent-loop.ts` 在 `executeToolCalls` 返回结构里新增字段（diff hunk `@@ -3425,7 +3456,7`、`@@ -4116,6 +4147,7`）：

```ts
): Promise<{ toolResults: ToolResultMessage[]; additionalContext?: string; unresolvedToolCallIds: string[] }> {
...
return {
    toolResults: emittedToolResults,
    ...(additionalContext !== undefined ? { additionalContext } : {}),
    unresolvedToolCallIds: records.filter(record => record.tool === undefined).map(record => record.toolCall.id),
};
```

并在两处 `emitTurnEnd(...)` 中透传（diff `@@ -1396,6 +1421,7`、`@@ -1895,6 +1923,7`）。`AgentTurnEndContext` 新增字段（`packages/agent/src/types.ts`，diff `@@ -101,6 +102,8`）：

```ts
export interface AgentTurnEndContext {
    ...
    willContinue: boolean;
    /** Tool calls in `message` that resolved to no tool (unknown name), so nothing ran. */
    unresolvedToolCallIds?: string[];
}
```

**语义**：模型调用了不存在的工具时，本轮“未运行”的调用 id 会随 turn_end 上抛，供宿主循环守卫识别“无效调用死循环”。

### 3.4 19.4.0 新增：tool 描述继承 / approval `prompts` 位

- `normalizeTools` 新增 `inheritedDescriptions`，并把 tool 规格收敛为纯 `Tool` 字段（`toolSpec`），避免把宿主的 tool 实例状态（session/renderer/cache）序列化进请求（diff `@@ -1091,6 +1093,8`、`@@ -1112,...`）。
- 动态 `ToolApproval` 现在收到第三参 `query?: { prompts?: boolean }`，且循环内调用改为 `approval(record.args, undefined, { prompts: false })`（diff `@@ -4068,7 +4099,7`）。语义：不产生交互提示的场景可跳过只为构造 prompt 的工作。

### 3.5 `agent.ts` 错误终态发布重构（无行为反转）

`agent.ts` 把三处重复的“发布 terminal error message”逻辑抽成 `#publishRunErrorMessage(...)`（diff 新增函数，约 L2416），并把 `(event.message as any).errorMessage` 的 `any` 断言改为直接字段访问（`turn_end` 分支，diff `@@ -2246,8 +2243,8`）。**语义等价**，仅结构性重构。

---

## 4. 重试/错误分类差异

### 4.1 `Flag.RetriesExhausted`（新增，最关键）

`packages/ai/src/error/flags.ts`：

```ts
// L62
RetriesExhausted: 0x0000_0400,   // 传输层已花光本状态重试预算
...
// L553 附近
export function retriable(id: number | undefined, opts?: { replayUnsafe?: boolean }): boolean {
    if (is(id, Flag.ContentBlocked)) return false;
    if (is(id, Flag.PayloadRejected)) return false;
    if (is(id, Flag.RetriesExhausted)) return false;   // 新增：任何上层都不得再重放
    if (opts?.replayUnsafe) return false;
    if (is(id, Flag.MalformedFunctionCall)) return true;
    return ((id ?? 0) & RETRIABLE_KINDS) !== 0;
}
```

`turn-recovery.ts` 消费该标记（diff `@@ -2856,9 +2922,15`）：

```ts
// L2920
const maxRetries = this.#isBoundedThinkingStreamClose(message) ? Math.min(retrySettings.maxRetries, 1) : retrySettings.maxRetries;
const transportRetriesExhausted = AIError.is(id, AIError.Flag.RetriesExhausted);      // L2927
const retryBudgetExhausted =
    transportRetriesExhausted ||
    this.#retryAttempt > maxRetries ||
    this.#genericAbortStreak > GENERIC_ABORT_MAX_RETRIES;
```

并在预算耗尽文案处（diff `@@ -3297,7 +3367,11`，L3372）区分：传输已耗尽的失败“从未在此层重试”，保留原错误文案，不再追加 “Retry budget exhausted after 0 retries”。

**语义**：以前传输层内部重试耗尽后，上层 `TurnRecovery` 可能再重放一次（重复计费/重复副作用）；19.4.0 用低标志位 `0x400` 明确“此层勿重试”，但 `isRetryableAssistantTurn`（diff `@@ -1708,6 +1775,9`）对该标记返回 true，好让 fallback 链仍有机会接手。

### 4.2 `isSignedContentRejection`（新增，Anthropic 签名内容拒绝）

`flags.ts:293`：

```ts
const COMPACTION_CONTENT_MISMATCH_PATTERN = /\bcompaction_content_mismatch\b/i;
export function isSignedContentRejection(api, message): boolean {
    if (api !== "anthropic-messages") return false;
    const text = message.errorMessage ?? "";
    if (message.errorStatus !== 400 && message.errorId !== 400 && !text.startsWith("400 ")) return false;
    return IMMUTABLE_LATEST_THINKING_PATTERN.test(text) || COMPACTION_CONTENT_MISMATCH_PATTERN.test(text);
}
```

`turn-recovery.ts` 三处（L936、L1755、L2703）以它统一替换旧的“immutable latest thinking”内联判断，覆盖了新增的 `compaction_content_mismatch`。

**语义**：同一请求在任何凭证/模型/长度下都会同样失败，故不重试、不轮换凭证、不 fallback、不压缩。

### 4.3 按日配额 / 模型级限流 / 订阅门 / 客户端门（rate-limit + flags）

`packages/ai/src/error/rate-limit.ts`：

```ts
// L65 新增
const DAILY_QUOTA_CAP_PATTERN = /\b(?:tokens|requests) per day\b|\breached today's\b[^\n]{0,80}\blimit\b/i;
// L68
export function isDailyQuotaCapText(errorMessage: string): boolean { return DAILY_QUOTA_CAP_PATTERN.test(errorMessage); }
...
// L425 改写（移除 exhausted your capacity / quota will reset，加入 daily/weekly usage quota has been exhausted）
const USAGE_LIMIT_PATTERN =
  /usage.?limit|usage_limit_reached|usage_not_included|limit_reached|quota.?(?:exceeded|reached|insufficient)|额度不足|额度耗尽|resource.?exhausted|(?:daily|weekly) usage quota has been exhausted|insufficient.?(?:balance|quota)|.../i;
// L444 新增 positive credit balance required（Vercel AI Gateway 402）
const STATUS_402_QUOTA_PATTERN =
  /\b(?:payment(?:\s+is)?...|positive\s+credit\s+balance\s+(?:is\s+)?required)\b/i;
// L635 新增
const MODEL_SCOPED_LIMIT_PATTERN = /\blimit for this model\b/i;
// L642
export function isModelScopedLimitText(message: string): boolean { return MODEL_SCOPED_LIMIT_PATTERN.test(message); }
```

同时 `parseRateLimitReason` 移除 Antigravity 专用 `ANTIGRAVITY_MODEL_QUOTA_PATTERN`（diff 显示“exhausted your capacity / quota will reset”短路分支被删），并把日配额文本新增进 `QUOTA_EXHAUSTED` 分支。

`flags.ts` 还新增：
- `PLAN_REQUIRED_PATTERN`（L261，Google AI 订阅缺失 → `AccountPolicy`，凭证“停放”而非失效）；
- `isOpenCodeFreeTierGateMessage`（L1166，OpenCode Zen 免费层仅限其 App，403，仅封模型不封 key）；
- `isClientAccessDisabledMessage`（L1184，供应商关闭客户端 → 刷新/轮换徒劳）；
- `modelEntitlementDenialKinds` 增加 Gemini “per-user quota model refusal”的模型级拒绝识别。

**`TRANSIENT_TRANSPORT_PATTERN` 扩充**（`flags.ts:243`）：加入 `EAI_AGAIN|CONNABORTED|CONNREFUSED|CONNRESET|PIPE|UND_ERR_(BODY_TIMEOUT|CLOSED|CONNECT_TIMEOUT|HEADERS_TIMEOUT|SOCKET)` 等，直接对齐 Node undici/网络层错误，减少“瞬时失败被误判为终态”。

### 4.4 认证重试门（auth-classify）

`packages/ai/src/error/auth-classify.ts` `isAuthRetryableError` 新增两条**直接返回 false** 的短路：

```ts
// 供应商关闭客户端：所有账号/新 token 都同样失败
if (isClientAccessDisabledMessage(message)) return false;
...
// Cline surface gate 403 → 已有；新增 Zen 免费层
if (isOpenCodeFreeTierGateMessage(message)) return false;
```

`format.ts` 新增 `rewriteOpenCodeFreeTierError`，把 Zen 免费层拒绝改写成可操作文案。

### 4.5 重试默认参数（基线，未变）

- 会话级 `retry.maxRetries` 默认 **10**（`settings.ts:829`），`retry.baseDelayMs=500`、`retry.maxDelayMs=5*60*1000`、`retry.modelFallback=true`、`retry.fallbackOn="any"`、`retry.waitForUsageReset=false`（两版本一致）。
- oneshot 重试（`oneshot-retry.ts`）：`DEFAULT_MAX_ATTEMPTS=3`、`DEFAULT_BASE_DELAY_MS=500`、`DEFAULT_MAX_DELAY_MS=30_000`、`BACKOFF_CEILING_MS=8_000`，75–100% jitter。
- 传输层：`isProviderRetryableError`（`retryable.ts`）保持“账号级 usage limit 不重试，交由凭证轮换”的策略。

---

## 5. 取消 / 中止 / 超时语义

### 5.1 暂停/继续（pause gate，19.4.0 未变）

`packages/agent/src/pause.ts`（未在 diff 中出现）：进程级 `AgentPauseGate`，所有 agent（主会话/子代理/advisor）共用。在 `agent-loop.ts` 的两个动作边界轮询（模型调用前、工具调用前）。关键语义：

```ts
// pause.ts
async waitUntilResumed(signal?: AbortSignal): Promise<void> {
    while (this.#gate) {
        if (signal?.aborted) return;   // 单个 run 的 abort 只释放本次等待，不解除全局门
        ...
        await Promise.race([gate, abort.promise]);
    }
}
```

**语义**：`pause` 冻结全部 agent，但在途的 provider 流与已开始的工具执行会跑完；`resume` 释放全部等待。`/pause` 由宿主（TUI）驱动，库代码只读。**单 run 取消不发 resume 即能自行退出**。

### 5.2 agent 循环 abort

- 外部 `signal.aborted` 时，`runLoopBody` 在 steering 获取、模型调用、工具批次等边界提前收尾，`emitAbortedAssistantMessage` 产生 aborted assistant 消息并 `emitTurnEnd(willContinue:false)`。
- deadline 触发的 abort 用 `DOMException("Deadline exceeded","TimeoutError")` 作为 reason，与用户取消（默认 `AbortError`）区分。
- `AbortError`（`packages/ai/src/error/abort.ts`，未变）结构化携带 `Flag.Abort`，`callerAbortReason` 提取用户给出的 reason 文本。

### 5.3 子代理中止/超时（task/executor，19.4.0 有微调）

`AbortReason = "signal" | "shutdown" | "terminate" | "timeout" | "budget"`（`executor.ts:1459`，两版本一致）。`requestAbort` 的优先级（shutdown 覆盖可恢复的中止，terminate 保持）在 19.2.1→19.4.0 未变（diff `@@ -1735,...` 与 19.2.1 的 `@@ -1600,...` 对照一致）。

**唯一实质变化**：入站 `signal` 的监听把 `INTERRUPTED_TURN_ERROR` 也视为“切割”：

```ts
// 19.4.0 executor.ts L1788 附近
signal.addEventListener("abort", () => {
    if (!resolved) {
        // A process ending cuts the run off: shutdown 或前台的 interrupted-turn abort
        const cutOff =
            signal.reason === ASYNC_JOB_MANAGER_SHUTDOWN_REASON || signal.reason === INTERRUPTED_TURN_ERROR;
        requestAbort(cutOff ? "shutdown" : "signal");
    }
}, { once: true, signal: listenerSignal });
```

而 19.2.1（L1719 附近）只判断 `signal.reason === ASYNC_JOB_MANAGER_SHUTDOWN_REASON`。

**语义**：进程重启/`--restore` 场景下，前台的 “interrupted turn” 中止现在走 `shutdown` 可恢复路径（`abortActiveSession` 用 `INTERRUPTED_TURN_ERROR` 标记并被 `--restore`/`/restart` 继续），而非被当作普通 `signal` 中止。配合 `exit-diagnostics.ts` 新增 `ContinuingSubagents` / `continuingFromLastBatch`（避免恢复时重复派发仍在运行的子代理），`restoreInterruptedTurn(continuing)` 会跳过已继续的子代理。

### 5.4 wall-clock 超时（子代理）

`task.maxRuntimeMs` 默认 `0`（关闭，两版本一致）。开启后 `setTimeout` → `requestAbort("timeout")` → `resolveAbortReasonText()` 返回 `Subagent runtime limit exceeded (task.maxRuntimeMs=...)`（`executor.ts:1861/1886` 附近，两版本语义一致）。

### 5.5 软请求预算（budget，基线语义）

`requestBudgetStop` 以 `session.abort()` 中止自由运行的 turn（不动监控信号），保留 `driveSessionToResult` 强制收尾；`requestAbort("budget")` 为硬停。19.4.0 新增 `cleanupDeferred` 语义（“Settles once every cleanup the run deferred past its deadline has settled”），属收尾严谨性增强。

---

## 6. 子代理递归

### 6.1 默认递归深度 2 → 1（核心变化）

`packages/coding-agent/src/task/settings.ts`（diff `@@ -525,15 +525,16`）：

```
- default: 2,
+ default: 1,
  ...
- description: "How many levels deep subagents can spawn their own subagents",
+ description: "Subagent generations allowed, counting from this session: 0 disables subagents entirely, 1 lets this session spawn but not its subagents",
  options: [
    { value: "-1", label: "Unlimited" },
-   { value: "0", label: "None" },
+   { value: "0", label: "Disabled" },
```

**语义**：`0` 从“不允许子代理”更明确为“完全禁用子代理”；默认从允许“三层生成”收紧为只允许“本会话派发一次”（子代理不能再派子代理）。

`spawn-policy.ts`（未变）仍以 `canSpawnAtDepth(maxRecursionDepth, depth)` 判定，`maxRecursionDepth < 0` 表示无限：

```ts
// task/types.ts:282
export function canSpawnAtDepth(maxRecursionDepth: number, taskDepth: number): boolean {
    return maxRecursionDepth < 0 || taskDepth < maxRecursionDepth;
}
```

### 6.2 递归深度在 executor 的消费点（未变）

`executor.ts` `atMaxDepth = maxRecursionDepth >= 0 && childDepth >= maxRecursionDepth`（19.4.0 L5038 / 19.2.1 L4808）；到达上限时从子代理工具集中剔除 `task`、注入 spawns 环境。该段两版本一致，仅行号平移。

### 6.3 子代理恢复与存活（19.4.0 增强）

- `task/persisted-revive.ts`、`task/restore.ts`、`root-session.ts` 在 19.4.0 有较大改动（restore.ts +197、executor 内 restore 路径改造），核心是 `/restart`、崩溃后恢复子代理（提交 `f793019693 fix(coding-agent): restored subagents after /restart as after a crash`、`09697b6277 ... revived pre-rewind subagents in the Agent Hub`）。
- 下游若实现子代理“恢复”，需注意上游 19.4.0 的 `ContinuingSubagents` 机制：恢复被切断的批次时，不再重放已产生继续子代理的 `task` 调用。

### 6.4 下游子代理预算（对比参照）

下游 `src/main/utils/aiRuntime/ide/subagents/*`：

```
subagentBudgetCore.ts:11  SUBAGENT_WALL_CLOCK_LIMIT_MS = 30 * 60 * 1000
subagentBudgetCore.ts:14  SUBAGENT_TOTAL_STEP_LIMIT = 120
subagentRequestBudgetCore.ts:17  SUBAGENT_REQUEST_BUDGET_DEFAULT = 60（focused=30，stop=1.5x，grace=5）
spawnPolicyCore.ts:60  DEFAULT_MAX_DEPTH = 3
spawnPolicyCore.ts:63  DEFAULT_MAX_CONCURRENCY = 4（保留槽位 1）
```

> **与上游不同**：上游通用 `agent-loop` 无 step 上限；下游在子代理层硬编码 120 步/30 分钟/60 请求/深度 3/并发 4。这是下游自研的“步数上限”实现，不能与上游 `task.maxRecursionDepth` 直接等同。

---

## 7. 下游对应与冲突

### 7.1 对应关系总表

| 能力 | 上游 19.4.0 | 下游现状 | 关系 |
|---|---|---|---|
| 主循环 | `agent-loop.ts runLoopBody`（无步数上限，deadline+pause 驱动） | `ideChatService.ts` 驱动 + 自研预算/超时 | 实现无关，语义相近 |
| 暂停/继续 | `pause.ts` 进程级 pause gate（模型前/工具前两边界） | `core/pause/pauseBoundary.ts` + `agentPauseGate.ts`（同两边界，abort 只释放本次等待） | **已对齐** |
| 会话级重试 | `TurnRecovery`：`retry.maxRetries=10`、fallback 链、credential/model 切换、usage-aware | `autoRetryGateCore`（同模型自动重试上限 **3**）+ `fallbackChainCore`（`RETRY_FALLBACK_MAX_ATTEMPTS=3`） | **未对齐（次数/分层不同）** |
| 传输重试 | `retryable.ts` + `oneshot-retry.ts`（3 次、500ms 起、30s 上限、8s 封顶、jitter） | `llmTransportCore.withLlmTransportRetry` + `decideTransportRetry`（退避 400*2^n + 随机，封顶 8s；429 分原因） | **语义相近但参数/分支不同** |
| 错误分类 | `error/rate-limit.ts` + `flags.ts`（19.4.0 新增日配额/模型级/签名拒绝/RetriesExhausted） | `llmErrorClassifyCore.ts`（自研中文注释镜像，缺 19.4.0 新增分支） | **必须升级** |
| 错误拒绝分类 | `provider-refusal.ts` + `flags.ts`（reasoning_extraction/AccountPolicy） | `providerRefusalCore.ts`（content_refusal/auth/insufficient_balance/rate_limit，中英双轨） | 结构相近，规则集不同 |
| 循环守卫 | `ToolCallLoopGuard`（重复 + 归一化 + unresolved，threshold 默认 5） | `ideToolCallLoopGuard.ts`（仅重复，threshold 默认 5，env `YUAN_TOOL_LOOP_GUARD_THRESHOLD`） | **缺 unresolved/归一化** |
| 子代理递归 | `task.maxRecursionDepth` 默认 **1**（0=禁用） | `spawnPolicyCore` 默认 depth **3**、并发 4 | **数值/语义冲突** |
| 子代理超时 | `task.maxRuntimeMs` 默认 0（关闭） | `SUBAGENT_WALL_CLOCK_LIMIT_MS=30min` 默认开 | **默认策略冲突** |
| 取消/中止 | `AbortReason` 5 值；`shutdown` 覆盖；`INTERRUPTED_TURN_ERROR`→shutdown | `abortReconcileCore` + 自有 abort 处理，无 `shutdown/timeout/budget` 分类 | **需补语义** |
| 失败尾部清理 | `failedTurnStart`（含合成结果一起删） | 需核查（见 §8） | 待确认 |

### 7.2 下游 `ideChatService.ts` 关键锚点

```
131:  import { classifyUsageLimitKind } from '../../core/usageLimitKindCore';
716:  import { CompactionAbortError, isCompactionAbort } from './compactionAbortCore';
785:  // retry fallback...
818:  IDE_TURN_AUTO_RETRY_MAX / computeTurnAutoRetryDelayMs / shouldAutoRetryTurn
951:  withLlmTransportRetry (core/llmTransportCore)
15478/24560: maxRetries: 2 / maxRetries: 0（局部调用位）
21227/27605: shouldAutoRetryTurn(...) 自动重试判定
21282/27613: computeTurnAutoRetryDelayMs(...) 退避
```

### 7.3 下游 `llmErrorClassifyCore.ts` 缺失/落后点

| 上游 19.4.0 能力 | 下游状态 | 冲突风险 |
|---|---|---|
| `DAILY_QUOTA_CAP_PATTERN` → `QUOTA_EXHAUSTED` | **缺失**；`LONG_QUOTA_WINDOW_PATTERN`（L98）仍只认 `quota will reset\|exhausted your capacity` | 高：按日配额可能落到 `RATE_LIMIT_EXCEEDED`（30s 重试）而非 30min 封禁，造成请求风暴 |
| 移除 Antigravity 专用短路 | 下游 L98/L131 仍保留，且无 `isDailyQuotaCapText` | 中：分类优先级与上游相反 |
| `isModelScopedLimitText`（“limit for this model”） | **缺失**（下游只有账号级判断） | 中：模型级限流被误判为账号级，整账号被封 |
| `STATUS_402_QUOTA_PATTERN` 新增 `positive credit balance is required` | 下游 `STATUS_402_BILLING_PATTERN`（L65）**缺该模式** | 中：Vercel 网关 402 可能被判 `MODEL_CAPACITY_EXHAUSTED` 而重试 |
| `USAGE_LIMIT_PATTERN` 含 `(daily|weekly) usage quota has been exhausted` | 下游（L92）**缺该短语**；仍含已废弃的 `exhausted your capacity\|quota will reset` | 高：Devin/周配额被漏判 |
| `Flag.RetriesExhausted` 低标志位 | **缺失**；下游 `decideTransportRetry` 无“传输耗尽”出口 | 高：传输重试耗尽后可能被上层再次重放 |
| `isSignedContentRejection`（400 签名/compaction_content_mismatch） | **缺失**；下游 `providerRefusalCore` 无对应 | 高：会被反复重试/轮换，浪费请求与计费 |
| `TRANSIENT_TRANSPORT_PATTERN` 的 `UND_ERR_*`/`EAI_AGAIN`/`ECONNREFUSED` | 下游 `decideTransportRetry` 用自有正则（ECONNRESET/ETIMEDOUT/… + `isChromiumTransientNetError`），**缺 UND_ERR_/CONNABORTED/EPIPE** | 中：部分 Node 网络错误漏判为不可重试 |
| `PLAN_REQUIRED_PATTERN` / `isOpenCodeFreeTierGateMessage` / `isClientAccessDisabledMessage` | **缺失**；下游 `providerRefusalCore` 无 | 中：凭证被频繁轮换/误判 auth_failure |

### 7.4 重试分层冲突（必须人工定夺）

- 上游：**传输层**（provider 内部，3–10 次）+ **oneshot 层**（3 次）+ **TurnRecovery 会话层**（`retry.maxRetries=10`，含 fallback 链）。三层通过 `RetriesExhausted` 协调，避免叠加重放。
- 下游：**传输层** `withLlmTransportRetry`（`YUNA_LLM_TRANSPORT_MAX_ATTEMPTS`，默认 8）+ **turn 层** `IDE_TURN_AUTO_RETRY_MAX=3` + **fallback 链** `RETRY_FALLBACK_MAX_ATTEMPTS=3`。缺少跨层“已耗尽”标记，理论上存在“传输 8 次 × turn 3 次”的叠加放大（需核实下游是否在 turn 层判定前已捕获传输终态）。

---

## 8. 风险与待决

### 8.1 必须同步的下游点（建议清单）

1. **`llmErrorClassifyCore.ts` 升级**：补 `DAILY_QUOTA_CAP_PATTERN`→`QUOTA_EXHAUSTED`、`isModelScopedLimitText`、`positive credit balance required`、`(daily|weekly) usage quota has been exhausted`；移除/降级 Antigravity `exhausted your capacity|quota will reset` 的短路优先级，与上游 `parseRateLimitReason` 对齐。
2. **新增“传输耗尽”语义**：在 `decideTransportRetry` / `withLlmTransportRetry` 出口标记 `retriesExhausted`，turn 层据此禁止同模型重放（但允许 fallback 链），对齐 `Flag.RetriesExhausted`。
3. **签名内容拒绝**：新增 `isSignedContentRejection`（Anthropic 400 + `immutable latest thinking` / `compaction_content_mismatch`），turn 层/重试层均短路。
4. **认证门**：`isClientAccessDisabledMessage`、`isOpenCodeFreeTierGateMessage` 直接禁止轮换凭证。
5. **循环守卫升级**：`ideToolCallLoopGuard` 增加“归一化指纹（数字/路径/分页键）”与“unresolved_tool_call（未解析调用）”两类检测，并让 `recordTurnToolLoop` 接收“未解析调用 id 集合”。
6. **子代理递归默认值**：若对齐上游，`DEFAULT_MAX_DEPTH` 应由 3 调整为 1（`0`=完全禁用），并厘清“generation counting from this session”的语义（与 `canSpawnAtDepth` 的 `taskDepth < maxRecursionDepth` 一致）。
7. **中止分类**：补 `shutdown/timeout/budget` 五值语义，`INTERRUPTED_TURN_ERROR` 归 `shutdown`（可恢复），避免重启后把可恢复 turn 当普通取消。
8. **失败尾部清理**：核查下游在删失败 assistant 时是否连带删“未执行工具调用的合成结果”，对齐 `failedTurnStart`（否则恢复后可能重放错误结果）。

### 8.2 未确认项（禁止臆测）

- **U1**：下游 turn 层（`autoRetryGateCore`）与传输层（`withLlmTransportRetry`）是否会叠加放大（传输 8 次 × turn 3 次）。需追踪 `ideChatService.ts` 中 `withLlmTransportRetry` 与 `shouldAutoRetryTurn` 的调用先后与错误终态判定，本次未逐行走通完整调用链。
- **U2**：下游 `providerRefusalCore` 是否在别处（如 `usageLimitKindCore`、`retryRecoveryCore`）已间接覆盖 `isSignedContentRejection` 等价逻辑；本次只读 `providerRefusalCore.ts` 与 `llmErrorClassifyCore.ts`，未穷举全部 classify 入口。
- **U3**：下游失败尾部清理是否有 `failedTurnStart` 等价实现（连带删除合成工具结果）。本次未定位到下游对应函数，标记待核。
- **U4**：上游 `v19.4.1` 存在但未使用；若后续发布需重新评估（任务要求锁定 19.4.0）。
- **U5**：上游 `executor.ts` 的软预算 `cleanupDeferred` 与下游 `subagentRequestBudgetCore` 的 `stop multiplier/grace` 是否行为等价，未逐值核对。

### 8.3 冲突风险分级

| 风险 | 等级 | 说明 |
|---|---|---|
| 日配额/周配额漏判致重试风暴 | **高** | 缺失 `DAILY_QUOTA_CAP_PATTERN` 与 daily/weekly 短语 |
| 签名内容拒绝反复重试/轮换 | **高** | 缺失 `isSignedContentRejection` |
| 传输耗尽后上层再重放 | **高** | 缺失 `RetriesExhausted` 跨层协调 |
| 子代理递归默认值不一致 | **高** | 上游 1 vs 下游 3，语义“0=禁用”需明确 |
| 模型级限流误封账号 | 中 | 缺失 `isModelScopedLimitText` |
| 客户端关闭/免费层门误轮换凭证 | 中 | 缺失对应判定 |
| 网络错误漏判可重试 | 中 | 下游正则缺 `UND_ERR_*`/`EPIPE` 等 |
| 子代理默认超时策略冲突 | 中 | 上游默认关 vs 下游默认 30min |

---

## 9. 结论

- **主循环状态机**：19.2.1→19.4.0 无结构性变动，无步数上限；改动为“未解析工具调用回传”“tool 描述继承”“approval prompts 位”等精细语义，风险低。
- **重试/错误分类**：真实差异集中在 `flags.ts`、`rate-limit.ts`、`turn-recovery.ts`。核心新增 `RetriesExhausted`（跨层防重复重放）、`isSignedContentRejection`（签名内容拒绝不重试）、日配额/模型级限流/订阅门/客户端门分类。下游 `llmErrorClassifyCore.ts` 系统性落后，是**最高优先级同步点**。
- **取消/中止/超时**：pause gate、deadline、`AbortReason` 结构稳定；唯一微调是 `INTERRUPTED_TURN_ERROR`→`shutdown`（可恢复）。下游需补 `shutdown/timeout/budget` 分类。
- **子代理递归**：默认值 **2→1**（`0`=完全禁用）是本次最有业务可见性的变化；下游 `DEFAULT_MAX_DEPTH=3` 与上游语义冲突。
- **下游定位**：下游是独立实现（自动重试 3 次、传输退避、自研子代理预算），不能照搬上游 `TurnRecovery`；应“按能力映射”，优先同步错误分类与重试协调语义（§8.1 第 1–4 项）。

---

## 附：关键提交（19.2.1..19.4.0）

```
b62ab10a16 fix(coding-agent): keep other models' reasoning out of a resumed session after a reasoning_extraction refusal
0feb36a40d fix(coding-agent): kept other models' reasoning out of a resumed session after a reasoning_extraction refusal
280bc39bda feat(coding-agent): keep compaction readable by the primary while a retry fallback stands in
1e11e9f1b8 fix(ai): scope per-model rate-limit blocks to the model, not the whole login
25f8f8121b fix(ai): classified relayed socket failures as transient
b49a75d27d fix(ai): classified relayed socket failures as transient
f793019693 fix(coding-agent): restored subagents after /restart as after a crash
09697b6277 fix(coding-agent): keep revived pre-rewind subagents in the Agent Hub
```
