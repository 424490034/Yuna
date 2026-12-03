# 第十一期第三轮 R3-01：agent 核心 P0 上游测试参照

> 上游：`D:\code\oh-my-pi`（HEAD `2c974c4c29`，19.4.1；基线 `0ba99d7b35`，19.2.1）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，HEAD `91a163e00`）。
> 性质：**只读**。未运行 pnpm/jest/tsc，未改除本文件外的任何仓库文件。
> 前置：`phase11-01-agent-core.md`、`phase11-deep-04-agent-core-design.md`。
> 约束：上游测试全部为 Bun（`bun:test` + `vi`/`mock`），下游为 Jest；本文件只做**用例语义与夹具提取**，不直接搬运代码。

---

## 1. 背景

本文件为 P0-03/04/05 提取上游真实测试与夹具，并映射为下游 Jest TDD 用例。

上游 P0 相关测试分布呈三个层次：

| 层 | 上游目录 | 特点 |
|---|---|---|
| 纯函数/单元 | `packages/ai/test`、`packages/agent/test` | 可直接改写为下游纯函数测试（`ToolCallLoopGuard`、`isSignedContentRejection`） |
| 会话集成 | `packages/coding-agent/test`（`agent-session-*.test.ts`、`task/*`） | 依赖 `AgentSession`/`SessionManager`/`Agent`/`AsyncJobManager`/MockModel，下游无同等设施 |
| 错误重放矩阵 | `turn-recovery-replay-unsafe.test.ts`、`retry-fallback-harness.ts` | 表驱动、`AssistantMessage` 级细粒度夹具，适合拆成下游 core 表驱动用例 |

关键事实：**上游 P0-03/P0-04 的核心断言都在会话集成层**，不是纯函数单测。因此下游不能只补纯函数，否则接线（`chatRpc` 恢复、`ideChatService` 重试/回退、逐 step guard）无测试覆盖。反之下游 pure-core 文件已较完整（见 §5 现有用例数），应先扩充纯函数矩阵，再补最小接线测试。

---

## 2. P0-03 上游测试（恢复/重放/子代理）

### 2.1 文件与规模

| 文件 | 测试块 | 说明 |
|---|---|---|
| `packages/coding-agent/test/agent-session-restore.test.ts` | 13 块（含 4 组 `it.each` 表，展开约 30 例） | **核心**：`restoreInterruptedTurn` 的“已启动工具不重放”与 `restored-subagents` 隐藏通知 |
| `packages/coding-agent/test/task/restore.test.ts` | 7 块 | `restoreSession`：中断子代理复活、continuing 映射（父调用 id → 子代理 id） |
| `packages/coding-agent/test/agent-session-manual-retry.test.ts` | 10 块（含 2 组表，约 16 例） | `retry({replayTools})`、失败尾与合成 tool result 组合裁剪（B-12 同源） |
| `packages/coding-agent/test/turn-recovery-replay-unsafe.test.ts` | 22 块（大量表驱动，约 70 例） | `isRetryableError`/`classifyResolvedInterruptedToolTurn` 的重放安全矩阵，为“已启动”判定提供邻近证据 |

### 2.2 `agent-session-restore.test.ts` 关键用例

**A. 未启动批次 → 可重放**
- 名称：`goes on with a turn a crash cut off before its tool call started, running the call`
- 构造：`transcript(user("run the probe"), call("call_1","probe",{value:"again"}))`，无 start marker、无结果、无 exit 记录；`probeTool` 记录 `executed`；Mock 响应 `reply("done after restore")`。
- 断言：`restoreInterruptedTurn()` 为 true；`executed === ["again"]`；仅 1 次模型调用；尾消息为模型回答。
- 夹具：`transcript()`、`call()`、`probeTool()`、`SessionManager.inMemory()`、MockModel。

**B. 已启动批次 → 绝不重放**
- 名称：`never runs a call that started again after $label: the model answers from its outcome`
- 表：`crash cut off`（无结果）；`its own process exit cut off`（`exit` + 错误 toolResult + `abort()`）。
- 构造：在 toolCall 后插入 `startMarker("call_1","probe")`，即 `TOOL_EXECUTION_START_CUSTOM_TYPE` 自定义 entry。
- 断言：`executed === []`；1 次模型调用；模型回答来自已记录结果。
- **这是 P0-03 的最强契约**：`tool_execution_start` 存在 ⇒ `replayTools:false`。

**C. 子代理不重复 spawn + 只声明仍存活的**
- 名称：`names subagents going on as background jobs instead of running their cut-off spawning call again`
- 构造：`restoreInterruptedTurn({ call_1: ["Cut"], call_old: ["Stale"] })`；probeTool 记录执行。
- 断言：`executed === []`；仅 1 次模型调用；发送给模型的 context 字符串包含 `` `Cut` ``，**不包含** `Stale`（不在最后一批调用映射里的 id 被丢弃）。
- 说明：下游动作名可为 `restored-subagents`，但判定必须是“**最后一批 toolCall 的 id 交集**”，不能全量通知。

**D. 二次 shutdown 仍不重放**
- 名称：`goes on again with a restored turn a second shutdown cut off, never running its started call again`
- 构造：第一次运行 probe 挂起 → `dispose({reason: EXIT})`；重开恢复 → 恢复请求再次被 shutdown 切断；第三次重开。
- 断言：`runs === 1`（probe 仅首轮执行一次）；`executed === []`；1 次模型调用。
- 对下游含义：`startedToolCallIds` 必须**跨检查点持久化**，第二次恢复仍判 `replayToolsAllowed=false`。

**E. 拒绝恢复的负例表**
- 名称：`leaves %s as it is`，表键：
  - `a turn the user interrupted`（err toolResult + `userAbort()`）
  - `a finished turn`
  - `a finished turn followed by an idle compaction's eval snapshot`
  - `a finished turn whose idle snapshot an older release closed`
- 断言：`restoreInterruptedTurn()` 为 false；0 次模型调用。
- 相关表：`hasRestorableTurn: %s` / `hasRestorableTurn rejects: %s`（12+2 例），覆盖“仅展示用 custom message 不算未完成轮”“旧版 abort 后 snapshot”“shutdown abort / 二次 shutdown abort / /retry 后 abort / 溢出压缩后被 kill”等。

**F. shutdown 原因表**
- 名称：`restores a request only a shutdown cut off: $label`
- 表：EXIT/SIGTERM/SIGHUP（restored=true）、SIGINT（false）、shutdown abort+EXIT（true）、normal quit（false）。
- 对下游：下游无进程退出原因等价物，应改为“checkpoint + interruptedBootThreads”判定，而不是复制此表。

### 2.3 `task/restore.test.ts` 关键用例

**A. 中断子代理作为 job 恢复，不恢复 finished/killed**
- 名称：`goes on with each subagent cut off mid-turn as a job its parent receives, not with finished or killed ones`
- 构造：主会话 JSONL + 每个子代理独立 JSONL（`appendSessionInit({systemPrompt, task, tools, agent, parentToolCallId})` + messages）；`Killed` 写 tombstone（`getAgentTombstonePath`）；`restoreSession(session)`。
- 断言：`outcome === { turn: true, subagents: ["Cut"] }`；`runSubagentFollowUpTurn` 调用 1 次且 `restore:true`；job 完成后 delivery sink 收到 `Cut`。
- 夹具：`SessionManager`、`AsyncJobManager`、`AgentRegistry`、`recordSessionActivation`、`writeSubagent`、`taskResult`。

**B. 迟到进程不得重启过期子代理**
- 名称：`does not restart an abandoned subagent after the parent ran a replacement in a later process`
- 断言：`outcome.subagents === ["Fresh"]`，只 follow-up `Fresh` 一次。

**C. continuing 映射（P0-03 最关键夹具）**
- 名称：`tells each parent which of its spawning calls continue as restored children, so it does not spawn them again`
- 构造：`Cut`（parentToolCallId=`call_cut`）内含 `Kid`（parentToolCallId=`call_kid`）。
- 断言：
  - `restoreTurn` 被调用为 `{ call_cut: ["Cut"] }`；
  - 每个子代理的 `options.continuing` 为 `{ Cut: { call_kid: ["Kid"] }, Kid: {} }`。
- 对下游含义：`collectContinuingSubagents(raw, threadId, callIds)` 必须按线程分组，且只收 `running`/`waiting_input`。

**D. 其它**
- `recovers a revived subagent when another process exits before its turn is written`（崩溃窗口二次恢复）；
- `restores a cut-off subagent from a session created with /new in this process`；
- `restores only work started after switching back to a previously abandoned session`；
- `does not guess which legacy subagents were running without a recorded process boundary`。

### 2.4 `agent-session-manual-retry.test.ts`（replayTools / 失败尾）

- `replaces the turn failed by $failure with a fresh attempt`（表：thrown request → assistant 尾；mid-tool-call stall → toolResult 尾，aborted=true）。
- `re-executes the aborted tool call instead of re-issuing it via the model`：默认 `replayTools=true` 时直接重跑 probe，只花 1 次模型调用；`messages` 角色序列 `user, assistant, toolResult, assistant`。
- `retries an aborted tool-call turn past a background-job result folded in after the interrupt (#17266)`：abort 边界后折叠了 `async-result`，此时**禁止工具重放**，改为带 job 结果重新请求模型；断言 `executed === []` 且 job custom message 仍在 context。
- `retries a persisted failed turn after rebuilding provider context`：失败 tool-call 轮 + 合成 toolResult 同时离开 provider context；展示 transcript 仍保留二者；重试成功。
- `prunes a refused turn together with the synthetic results of its unrun tool calls`：拒绝轮 + 未执行调用的合成结果整体删除。
- `hasAbortedToolCallTail` 表：errored toolResult→true；completed toolResult→false；纯 abort→false。
- `does not replay a call the soft tool requirement refused...`：soft requirement 拒绝的调用不得重放（两行表）。

> 上游**没有** `retry({replayTools:false})` 的独立单测；`replayTools:false` 仅由 `restoreInterruptedTurn` 路径间接覆盖。下游若新增该参数，应自建直接用例（见 §5）。

---

## 3. P0-04 上游测试（签名拒绝 / RetriesExhausted）

### 3.1 文件与规模

| 文件 | 测试块 | 说明 |
|---|---|---|
| `packages/ai/test/error-aierr.test.ts` | 13 块 | `describe("AIError.isSignedContentRejection (#15377)")` 4 行表；另有 classify/finalize 回归 |
| `packages/coding-agent/test/agent-session-retry-fallback.test.ts` | 101 块（大量表） | 会话级“不重试/不回退/不压缩”+ `RetriesExhausted` 走 fallback |
| `packages/coding-agent/test/helpers/retry-fallback-harness.ts` | 夹具 | `retriesExhaustedErrorStream()`、`errorStream()`、`finalizedErrorStream()`、`SIGNED_SEED` 等 |

### 3.2 纯函数矩阵（error-aierr）

- 名称：`AIError.isSignedContentRejection (#15377)`，`it.each` 4 行：
  | 输入 api / status / message | 期望 |
  |---|---|---|
  | `anthropic-messages` / 400 / `400 invalid_request_error: compaction_content_mismatch: unexpected EOF; quota exceeded` | true |
  | `anthropic-messages` / 400 / `messages.1.content.5: \`thinking\` or \`redacted_thinking\` blocks in the latest assistant message cannot be modified` | true |
  | `anthropic-messages` / 429 / `compaction_content_mismatch` | false |
  | `openai-responses` / 400 / 同上 | false |
- 断言方式：直接调用 `AIError.isSignedContentRejection(api, { errorStatus, errorMessage })`。
- 上游实现细节（`packages/ai/src/error/flags.ts`）：
  - `IMMUTABLE_LATEST_THINKING_PATTERN = /messages\.\d+\.content\.\d+.*\b(?:thinking|redacted_thinking)\b.*\blatest assistant message cannot be modified\b/is`
  - `COMPACTION_CONTENT_MISMATCH_PATTERN = /\bcompaction_content_mismatch\b/i`
  - `api !== "anthropic-messages"` 直接 false；status 判定为 `errorStatus===400 || errorId===400 || text.startsWith("400 ")`。

### 3.3 会话级“签名拒绝不重试/不回退/不压缩”

- 名称：`surfaces a signed-content rejection without retry, fallback or compaction: %s`（4 行表）：
  1. 不可变 thinking 文本；
  2. `compaction_content_mismatch: signed compaction content was modified`；
  3. `compaction_content_mismatch: prompt is too long`（**夹带溢出措辞**）；
  4. `compaction_content_mismatch: ...; quota exceeded`（**夹带额度措辞**）。
- 构造：
  ```ts
  h.fallback({
    chains: { "anthropic/*": [OPUS] },
    roles: {},
    settings: { "retry.baseDelayMs": 1, "compaction.enabled": true },
    respond: (_model, { attempt }) =>
      attempt === 0 ? SIGNED_SEED : { throw: immutableThinkingError },
  });
  await turnAfterSignedSeed(run);
  ```
  `SIGNED_SEED` 产生带 `thinkingSignature:"sonnet-signature"` 的 assistant 轮；`turnAfterSignedSeed` 再把最后 assistant 重新打上 SONNET 模型身份（制造“请求确实携带签名 thinking”的前置条件）。
- 断言：
  - `requested === [SONNET, SONNET]`（seed + 失败一次，**无同模型重试、无 OPUS fallback**）；
  - `retry_fallback_applied === []`；
  - `auto_retry_start === []`；
  - `session.model` 仍为 SONNET；
  - 最后 assistant `{stopReason:"error", errorMessage: 原始错误}`。
- 相邻正例：`keeps signed Anthropic thinking on its source model during transient retry`（普通 503 仍同模型重试，`auto_retry_start` 1 次）；`reaches the Anthropic fallback after $attempts attempt(s)...`（非签名类错误在携带签名 thinking 时应回退到 OPUS）。

### 3.4 `RetriesExhausted` 仍走 fallback

- 夹具：`retriesExhaustedErrorStream(model)` = `errorStream` + `errorStatus:503` + `errorMessage:"Gemini API error (503): The model is overloaded."` + `errorId: AIError.create(Transient, RetriesExhausted)`。
- `describe("a 503 the transport already retried to its budget")`：
  - `walks the fallback chain at once, without another request to the primary`
    - 构造：`chains:[MINI]`，primary 返回 exhausted stream，fallback 返回 `ok:...`。
    - 断言：`requested === [SONNET, MINI]`；`session.model === MINI`。
  - `ends the turn with the provider's message when no fallback is configured`
    - 断言：`requested === [SONNET]`；最后 assistant `errorMessage === "Gemini API error (503): The model is overloaded."`（**不得改写为 `Retry budget exhausted after N retries:`**）。
- 相邻证据：`falls back to the chain when credential rotation exhausts the retry budget` 断言 `[SONNET, SONNET, SONNET, MINI]`；`surfaces a non-retryable error without same-model retries when no fallback candidate has a credential` 断言不造 fallback。

> 上游 `RetriesExhausted` 的置位点是 provider 层（如 `packages/ai/src/providers/google-interactions.ts` 在 transport retried status 上 `addFlag`），测试**只测消费端**。下游对应置位点是 `fetchWithTransportRetry`/`buildModelHttpError`，必须补“置位 + 消费”两段测试。

---

## 4. P0-05 上游测试（工具循环 / unresolved / 参数漂移）

### 4.1 文件与规模

| 文件 | 测试块 | 说明 |
|---|---|---|
| `packages/ai/test/tool-call-loop-guard.test.ts` | 19 块（`it.each` 展开约 25 例） | **纯函数核心矩阵**：重复、漂移、unresolved、豁免、多调用批次 |
| `packages/coding-agent/test/agent-session-tool-call-loop-guard.test.ts` | 4 块（含 2 组表，约 8 例） | 会话集成：隐藏 redirect 注入、settings 豁免、`vibe_wait` noop、unknown tool 连击 |
| `packages/agent/test/agent-loop.test.ts` | 128 块 | 仅 2 处相关：unknown tool 的 `Tool <name> not found` 文案与建议 |
| `packages/coding-agent/src/session/settings-tool-call-loop-guard.ts` | — | `AgentTurnEndContext` → guard 输入映射（unresolved/injectedContext） |

### 4.2 纯函数矩阵（`tool-call-loop-guard.test.ts`）

夹具：
- `turn(calls, text?)` 生成一条 assistantMessage（含可选 text + toolCalls）和对应 toolResults；
- `CallSpec { name,args,result,isError,useless }`；
- `bash(command,result)`；`guardOf(threshold, exemptTools)`；
- `INTENT_FIELD`（来自 `@oh-my-pi/pi-wire`）。

关键用例：

| 用例 | 构造 | 断言 |
|---|---|---|
| `detects the fifth consecutive identical tool call` | threshold 5，`bash` args `{command:"pytest -q",timeout:120}`，result `"1263 passed, 4 skipped"` | 前 4 次 null；第 5 次精确等于 `{kind:"repeated_tool_call",toolName:"bash",count:5,resultSummary:"1263 passed, 4 skipped",argumentsSummary:'{"command":"pytest -q","timeout":120}'}` |
| `detects incrementing echo suffixes when assistant text repeats` | `bash("echo merge-live-${i}")` + 固定 assistant text `"Merging the next live revision."` | 第 5 次命中，count=5 |
| `does not flag %s` 4 行表 | ① 不同文件路径 `src/file-${i}.ts` + `"Reading."`；② `grep` `skip:i*100` + `"Next page."`；③ 不同测试文件 `bun test test/case-${i}.test.ts` + `"Next file."`；④ 值漂移但 assistant text 为 `Iteration ${i}.` | 循环 8 次均 null |
| `resets value-drift counts after a turn without tool calls` | 漂移轮之间插入 `turn([], text)` | 断连击后重新从 1 计数 |
| `canonicalizes argument key order and ignores harness intent fields` | 同 args 不同 key 顺序 + `INTENT_FIELD` 变化 | 判为同一调用 |
| `re-detects continued identical calls past the threshold` | threshold 2，连续 4 次 `todo` | counts `[null,2,3,4]`（达阈值后继续报告） |
| `ignores exempt polling tools` | threshold 2，`exemptTools:["job"]`，`job` poll | 均 null |
| 多调用表 | 相同 batch 累计、无 tool 调用重置、exempt idle 轮不重置/非 idle 重置、混合批报第一个非豁免调用、`exemptionAlias`、乱序并行调用视为同批、交替不同批不累计 | 见源文件 |

**unresolved 表（issue #10876）**：
- 夹具 `missTurn(name,args)`：`result = "Tool ${name} not found"`、`isError:true`、`unresolvedToolCallIds = toolResults.map(r=>r.toolCallId)`；`hitTurn` 为成功轮。
- `trips on a streak of unresolved calls that vary in name and arguments`：threshold 3，`wri` a.txt → `wri` b.txt → `ed` c.txt；第 3 次精确断言 `{kind:"unresolved_tool_call",toolName:"ed",count:3,resultSummary:"Tool ed not found",argumentsSummary:'{"path":"c.txt"}'}`；第 4 次 `ba` 仍 `count:4`。
- `reports identical unresolved calls as unresolved, not as an argument repeat`：threshold 2，两次 `wri` → `kind:"unresolved_tool_call"`。
- `a resolved call breaks the streak, so a typo then a recovery never trips`：`wri`→`write`→`ed`→`edit` 全 null。
- `a turn mixing an unresolved call with a resolved one breaks the streak`：混合轮中断连击。

### 4.3 会话集成（`agent-session-tool-call-loop-guard.test.ts`）

- `injects a hidden redirect before the next model call`：`model.toolCallLoopGuard.threshold=2`，bash pytest 两次；断言 3 次模型调用、最后一次 context 含 `tool_call_loop_detected` 与结果摘要、`tool-call-loop-redirect` 消息 1 条且 `display:false`。
- `applies loop exemptions to $scenario` 4 行表：exempt tool command / other tool command / reserved shell command / transport exemption，通过 `exemptTools` + bash `command` 验证。
- `exempts repeated vibe_wait calls by default unless the poll is noop` 2 行表：`toolCallResponse` 产生 `vibe_wait`；`{sessions,timeout}`；`execute` 返回 `useless:true, noop`；`Still running`/`noop:false` → 0 redirect；空 poll/noop:true → 2 redirect。**说明默认豁免 `vibe_wait`，但 noop 轮不豁免**。
- `redirects a streak of varied calls to tools that do not exist`：工具仅 `write`，模型调 `wri`、`ed`；断言 1 条 redirect，`details` 匹配 `{kind:"unresolved_tool_call",toolName:"ed",count:2}`，content 含 `tools that do not exist`。

### 4.4 unresolved 信号来源

- `packages/agent/src/agent-loop.ts:4157`：`unresolvedToolCallIds: records.filter(record => record.tool === undefined).map(record => record.toolCall.id)`。
- `AgentTurnEndContext.unresolvedToolCallIds` 由 agent loop 在轮末提供给 `onTurnEnd`；`settings-tool-call-loop-guard.ts` 把它原样传入 `ToolCallLoopGuard.recordTurn`。
- `agent-loop.test.ts:887-942` 仅断言 unknown tool 文案 `Tool nonexistent not found` 与建议，不直接断言 unresolved 数组。

---

## 5. 下游 TDD 映射

> 去重原则：以下用例号 `D4-x` 指 `phase11-deep-04-agent-core-design.md` §6 已列用例；`R3-x` 为本轮从上游新增/细化的用例。两者合并后不重复计数。

### 5.1 P0-03（目标文件均存在）

| 下游文件 | 现有 | 合并后新增/细化用例 | 上游来源 |
|---|---|---|---|
| `src/main/utils/aiRuntime/ide/chat/__tests__/restoreInterruptedTurnCore.test.ts` | 18 例 | D4-1..10 全部；**R3-1** 无 start marker ⇒ `replayToolsAllowed=true`；**R3-2** 有 `startedToolCallIds`（等价 start marker）⇒ false，即使 result 非空；**R3-3** 二次恢复仍 false（检查点跨轮持久化）；**R3-4** `restoredSubagentIds` 只取最后一批 id 交集，旧调用 id（如 `call_old`）不得进入通知；**R3-5** 通知不含“仍在运行/they go on”措辞，只声明已中断/勿重派 | agent-session-restore A/B/C/D；design §2 |
| `src/main/utils/aiRuntime/ide/chat/__tests__/subAgentCore.test.ts` | 16 例 | D4-11..12；**R3-6** 只收 `running`/`waiting_input`，`failed/completed/stopped` 排除；**R3-7** 按 `parentToolCallId` 分组且顺序稳定；**R3-8** 传入的 `callIds` 之外不返回 | task/restore C |
| `src/main/utils/aiRuntime/ide/chat/__tests__/retryRecoveryCore.test.ts` | 11 例 | **R3-9** 失败 assistant 尾 + 合成 toolResult 整体删除（含 `stopReason:"aborted"`）；**R3-10** 健康 toolResult 尾不删；**R3-11** 重建 provider context 后两者都不可见、transcript 仍可见；**R3-12** abort 后折叠 `async-result` 时禁止工具重放，改为携带 job 结果请求模型；**R3-13** `replayTools=false` 直接用例（上游缺失，自建） | manual-retry A/E；turn-recovery-replay-unsafe |
| `src/main/utils/nodeServer/server/ideAsync/__tests__/chatRpcResumeWiring.test.ts` | 21 例 | D4-14（`interruptedBootThreads` 下 `chat:continue` 返回 `interrupted-restored`） | design §2 |
| **新增** `.../ideAsync/__tests__/chatRpcInterruptedSubagentRestore.test.ts` | 0 | D4-13：启动 hydrate 追加隐藏 `<system-notice>`、不自动 dispatch；**R3-14** 通知只含 continuing ids，不重复 spawn；**R3-15** 旧 checkpoint 无新字段零漂移 | agent-session-restore C、task/restore C |

缺口：
- 下游无 `SessionManager.buildSessionContext({transcript:true})` / `getBranch` / `appendCustomEntry`，上述 `R3-11` 需改为“snapshot JSONL + `readSnapshot()`”夹具，而不是直接移植上游 transcript 表。
- 下游无“进程退出原因（EXIT/SIGTERM/SIGHUP/SIGINT）”记录，**不要**移植上游 shutdown 原因表；以下游 `interruptedBootThreads` + checkpoint 为准。
- 下游 `restoreInterruptedTurnCore` 当前只产出 `restore-record`/`salvage`，新 action `restored-subagents` 与 notice 必须先加纯函数，再在 `chatRpc` 接线测试。

### 5.2 P0-04

| 下游文件 | 现有 | 合并后新增/细化用例 | 上游来源 |
|---|---|---|---|
| `src/main/utils/aiRuntime/core/__tests__/llmErrorClassifyCore.test.ts` | 52 例 | D4-1..6；**R3-16** 签名拒绝夹带 `quota exceeded` 仍判 signed（不得落额度）；**R3-17** `compaction_content_mismatch: prompt is too long` 不得被 overflow 分支截走；**R3-18** 429 / 非 anthropic / 普通 400 全为 false（表驱动 4 行，对齐上游） | error-aierr |
| `src/main/utils/aiRuntime/ide/session/__tests__/providerRefusalCore.test.ts` | 25 例 | D4-7..9；**R3-19** 签名拒绝优先级高于 `insufficient_balance`；**R3-20** 签名拒绝同时阻止同模型与回退 | retry-fallback signed 表 |
| `src/main/utils/aiRuntime/ide/chat/__tests__/autoRetryGateCore.test.ts` | 15 例 | D4-10..12；**R3-21** `transportRetriesExhausted=true` 时即使 `retryable=true` 也 false | retries-exhausted 表 |
| `src/main/utils/aiRuntime/ide/chat/__tests__/fallbackChainCore.test.ts` | 21 例 | D4-13..15；**R3-22** 签名拒绝 + `usageLimit=true` 仍 false；**R3-23** `retriesExhausted=true` + `retryable=false` 仍 true | retries-exhausted 表 |
| `src/main/utils/aiRuntime/core/__tests__/streamErrorFlags.test.ts` | 6 例 | D4-17；**R3-24** `detail` token `transport_retry_exhausted` → `transportRetriesExhausted=true`；**R3-25** signed 文本 → `signedContentRejection=true` | design §3.4 |
| `src/main/utils/aiRuntime/core/__tests__/streamErrorHandler.test.ts` | 55 例 | D4-16；**R3-26** `describeStreamError(err, api)` 对 anthropic 400 signed 先于 4xx 通用分支 | design §3.4 |
| `src/main/utils/aiRuntime/core/__tests__/fetchWithTransportRetry.test.ts` | 9 例 | D4-18..19；**R3-27** 最后一次可重试状态（429/5xx）返回的 Response 带 exhausted 标记，`buildModelHttpError.detail` 含 token 且 retryable=true；**R3-28** 4xx 非重试/流式 body 单次尝试不受影响 | retries-exhausted 夹具；design §3.4 |
| **新增** `core/__tests__/signedContentRejection.test.ts` | 0 | 跨模块组合矩阵（isSignedContentRejection + decideTransportRetry + shouldAutoRetryTurn + shouldTriggerFallback）：任一签名拒绝 → 无重试/无回退/无压缩；普通 400 行为不变 | retry-fallback signed 表 |

缺口 / 当前实现盘点（HEAD `91a163e00`）：
- 全仓库 `signedContent`/`compaction_content_mismatch`/`RetriesExhausted` **零命中**；P0-04 完全未实现。
- `nativeLanguageModel.ts:270` 已存在 `transport_retry_exhausted` 字符串，但只在循环外不可达分支抛出，**没有**给“最后一次可重试 Response/error”打标；`streamErrorFlags` 也不解析该 token。`R3-27` 会按预期失败，可作为首个 TDD 红灯。
- 下游 `fetchWithTransportRetry` 当前在 `isLast` 时直接 `return response`（`nativeLanguageModel.ts` 重试循环），因此必须在返回前记录 WeakSet/标记，否则错误对象重建后标记丢失（design 风险 5）。

### 5.3 P0-05

| 下游文件 | 现有 | 合并后新增/细化用例 | 上游来源 |
|---|---|---|---|
| `src/main/utils/aiRuntime/ide/chat/__tests__/ideToolCallLoopGuard.test.ts` | 18 例 | D4-1..14；**R3-29** 多调用相同批次累计、乱序并行视为同批、交替批次不累计；**R3-30** `INTENT_FIELD`/`__intent` 不参与 hash（上游 `canonicalizes...intent fields`）；**R3-31** exempt idle 轮不重置连击、非 idle exempt 轮重置；**R3-32** `noop` 轮即便工具豁免也计入（需 `IdeTurnToolCall` 增加 `noop?` 或 result 元数据）；**R3-33** 达阈值后继续报告（`[null,2,3,4]`）；**R3-34** unresolved 与 repeated 同轮优先 unresolved | ai/tool-call-loop-guard |
| `src/main/utils/aiRuntime/ide/chat/__tests__/ideToolCallLoopGuardUnresolved.test.ts`（新增，或并入上文件） | 0 | 若拆分：unresolved 4 行表（变名变参连击/相同 unresolved/成功轮打断/混合轮打断）+ 漂移 4 行表（数字漂移+文本重复、路径变化、分页变化、文本变化） | 同上游 unresolve 表 |
| `src/main/utils/nodeServer/server/ideAsync/__tests__/loopCleanseWiring.test.ts` | 15 例 | **注意：该文件实际覆盖 `/loop` 与 `/cleanse`，不是工具循环 guard**。P0-05 接线应新建 `ideToolCallLoopGuardWiring.test.ts`（或复用 `ideChatService` 现有接线测试），断言：逐 step 记录、`tool-error` 采集 unresolved、默认豁免 `wait`/`vibe_wait`、redirect 注入一次 | agent-session-tool-call-loop-guard |
| `src/main/utils/aiRuntime/core/__tests__/chatStreamAdapter.loopGuard.test.ts` | 2 例 | 仅 thinking/text 循环，与工具循环无关；不合并 | — |

缺口：
- 下游 `IdeToolCallLoopGuard` 目前无 `kind`、无 `unresolvedToolCallIds`、无 assistant 文本指纹、无路径/分页归一化、无 `INTENT_FIELD` 跳过、无 `noop`/`useless`/`injectedContext`。上游 25 例里约 12 例在下游会直接失败或无法表达，需先扩接口。
- 下游没有 `AgentTurnEndContext`；`recordTurn` 是整轮一次。`R3-32`/`R3-31` 需要 `IdeTurnToolCall.result` 携带 `useless/noop`，或新增 `toolResults` 形参。
- unresolved 信号来源未验证：下游 AI SDK 对未知工具可能先抛 `NoSuchToolError` 中断流（design 风险 7）。**第一个红灯应是“unknown tool 实际事件形态”探针测试**，确认是否还能形成连击；若不能，`R3-29` 只能覆盖“工具已注册但无解析”场景，并在交付说明标注。

---

## 6. 设施差异

| 上游设施 | 用途 | 下游现状 | 下游替代方案 |
|---|---|---|---|
| `AgentTurnEndContext`（`packages/agent/src/types.ts:92`） | 轮末携带 `message/toolResults/additionalMessages/willContinue/unresolvedToolCallIds` | **无**（全仓库 grep 0） | 扩 `IdeToolCallLoopTurnOptions`：`unresolvedToolCallIds`、`assistantText`、`injectedContext?`；逐 step 由 `ideChatService` 传 |
| `TOOL_EXECUTION_START_CUSTOM_TYPE` / `SESSION_EXIT_CUSTOM_TYPE` / `hasRestorableTurn` / `createInterruptedTurnAbortMessage` / `createInterruptedToolResults`（`session/exit-diagnostics.ts`） | 独立标记“工具已开始”和“进程退出”，驱动 `replayTools:false` | **无** `tool_execution_start`；下游 checkpoint 只有 `structured.parts[].result===''` | 在 `pushTool` 时维护 `startedToolCallIds` 写入 checkpoint；以 `result===''` 作缺省回退；新增纯函数 `lastToolBatchStarted` |
| `SessionManager` 分支/entry API（`getBranch`、`appendCustomEntry`、`buildSessionContext({transcript:true})`、`getLeafId`） | 构造恢复 transcript、幂等键、展示 transcript | 下游为 JSONL/snapshot + `contextEntries`，API 不同 | 用 `turnCheckpointStore` + `readSnapshot()` 夹具；transcript 断言改为 `buildInterruptedTurnTranscript`/snapshot 视图 |
| `AsyncJobManager` + `runSubagentFollowUpTurn` + `AgentRegistry` + 子代理 JSONL（`parentToolCallId`、tombstone、continuing map） | 子代理真正复活/继续跑 | 下游 `SubAgentTask` 已有 `parentToolCallId`、`snapshot.subAgentTasks`，但 `restore()` 把 running 收敛为 failed，无子代理 JSONL/复活 | P0 只做 `collectContinuingSubagents(raw, threadId, callIds)` + 隐藏通知 + 禁止重派；真正复活留 P1（design 风险 2） |
| `createMockModel` / `MockModel` / `AssistantMessageEventStream` / `retry-fallback-harness` | 脚本化模型响应、捕获 `context.messages`、构造 signed/RetriesExhausted 流 | 下游仅有 `testing/fakeProviderStream.ts`（原始 SSE + `createScriptedFetch`），无 AI SDK MockModel | 纯函数层用表驱动直接构造 decision 输入；会话级用 `createScriptedFetch` 或 nodeServer `chatRpc` 现有 fake；不要为测试引入新依赖 |
| Bun `bun:test`（`vi`/`mock`/`setSystemTime`） | 断言/时钟 | 下游 Jest | 改写为 `jest.fn`/`jest.useFakeTimers`；表驱动保留 `it.each` |
| `Settings.isolated` + model roles/fallback chains | 构造会话设置 | 下游为纯对象/设置层 | 用 `fallbackChainCore` 纯函数输入直接构造 |

---

## 7. 风险

1. **上游会话级测试不可直搬**：P0-03 的 13 个 `agent-session-restore` 块与 `task/restore` 的 7 块依赖 `AgentSession`/`SessionManager`/`AgentRegistry`/`AsyncJobManager`/MockModel；下游只能保留其**判定语义**，实现为 `restoreInterruptedTurnCore`/`subAgentCore`/`chatRpc` 的纯函数与接线测试。直接复制会引入大量不可用设施。
2. **“已启动”判定差异**：上游用独立 `tool_execution_start` custom entry；下游只有 `structured.parts[].result===''`。后者会把“未执行但因中断无结果”的调用误判为已启动（保守不重放），功能损失为零但通知文案必须写“可能已执行”，不得声称“仍在运行”（design 风险 1/2）。
3. **子代理不复活**：下游 `SubAgentTask.restore` 把 running 收敛为 failed；`task/restore` 的 “goes on with … as a job” 语义下游无法在 P0 兑现。P0 只承诺“不重复 spawn + 声明已中断”，测试不得断言 job 复活或结果回投。
4. **P0-04 未实现，且 `transport_retry_exhausted` 是假标记**：`nativeLanguageModel.ts:270` 的 token 位于不可达循环出口，最后一轮可重试响应并没有标记；`streamErrorFlags` 也不解析。若只测字符串存在会误判为已实现。首个红灯应是“429/503 耗尽后 `buildModelHttpError.detail` 含 token 且 retryable=true”。
5. **签名拒绝夹带措辞**：上游 4 行表刻意覆盖 `prompt is too long` 与 `quota exceeded`。下游 `classifyUsageLimitKind`/isContextOverflowError 优先级较高，若不把 signed 判定放到最前，会被额度/压缩分支抢走，导致“重试/压缩/回退”错误发生。测试必须包含这两条夹带文案。
6. **`RetriesExhausted` 终态文案**：上游明确要求无 fallback 时保留 provider 原始 `errorMessage`，不改写为 `Retry budget exhausted after N retries:`。下游若复用统一预算文案会与上游语义分化；测试需同时断言 `requested` 与最终 `errorMessage`。
7. **unresolved 信号可用性未证**：若下游 AI SDK 对未知工具先抛 `NoSuchToolError` 中断整条流，则下游无法形成上游的“多轮 unresolved 连击”。必须先写探针用例确认实际事件形态；否则 `R3-29` 只能覆盖“已注册工具解析失败”子集（design 风险 7）。
8. **上游 `replayTools=true` 语义不能照抄**：上游手动 `/retry` 默认直接重跑被中断的工具（`re-executes the aborted tool call...`），而下游 P0-03 设计是保守 `replayTools:false`。下游测试应断言“恢复路径不重放”，不要复制上游“重跑成功”的正例，否则会把错误行为写成期望。
9. **`noop`/`useless`/`injectedContext` 夹具缺失**：上游 `tool-call-loop-guard` 的豁免/重置语义依赖 toolResult 上的 `useless`/`noop` 与 turn 上 `injectedContext`。下游 `IdeTurnToolCall` 只有 `result: unknown`，需扩展接口，否则 `R3-31/32` 无法表达，容易退化成“所有 exempt 轮都重置”的旧行为。
10. **测试分层成本**：上游 P0-04 会话表有 101 个块（多数与本 P0 无关），P0-05 有 19+4 块。建议只抽取本文件列出的行，不要移植整文件；先做纯函数表驱动，再做 1 个接线测试，避免 Jest 用例膨胀和脆弱 mock。
11. **Jest/Bun 语义差**：`mock.restore()`、`setSystemTime`、`it.each` 类型标注、`Promise.withResolvers` 在上游 Bun 环境可用；下游 Jest 版本/TS lib 需逐项确认，尤其 `Promise.withResolvers` 与 `toStartWith` 自定义匹配器不可直接使用。
12. **未执行验证**：本文件只读，未运行 jest/tsc；所有“现有 N 例”来自静态计数，落地前需在目标分支先跑一次基线，确认无既有红灯干扰，再逐个添加本文件用例。
