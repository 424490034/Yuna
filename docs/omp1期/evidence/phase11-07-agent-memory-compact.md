# 第十一期 轨道 07：packages/agent + packages/mnemopi + packages/snapcompact 只读分析

> 上游：`D:\code\oh-my-pi` @ `2c974c4c29`（19.4.1），基线 `0ba99d7b35`（19.2.1），3560 commits。
> 下游：`D:\code\me\yuan-platform`，落点 `src/main/utils/aiRuntime/`（子代理/任务编排、记忆、压缩）、`src/main/utils/aiRuntime/ide/chat/`。
> 性质：只读分析，不运行 pnpm/build/test。仅写入本文件。

---

## 1. 范围与方法

- 范围：`packages/agent`、`packages/mnemopi`、`packages/snapcompact` 的 `src`、`test`、`CHANGELOG`。
- 方法：
  - `git log 0ba99d7b35..HEAD -- packages/{agent,mnemopi,snapcompact}` 取提交清单；
  - `git log --numstat` 定位热点文件（snapcompact.ts、tokenizer.ts、compaction.ts、beam/store.ts、beam/consolidate.ts、embeddings.ts 等）；
  - 逐条 `git show` 关键 commit 读真实 diff，区分「行为/算法」与「纯重构/native 绑定」；
  - 用 grep 对下游落点核对「已有 / 部分 / 缺失」，避免与 coding-agent 轨道重复。
- 判定口径：
  - **已有**：下游存在等价实现且行为一致；
  - **部分**：下游有相近实现但缺少该修正/边界；
  - **缺失**：下游无对应实现或属于不同架构。

---

## 2. 改动概览

### 2.1 packages/agent（核心：压缩、token 预算、agent loop）
热点：`compaction/compaction.ts`、`tokenizer.ts`、`compaction/openai.ts`、`compaction/transcript-tokens.ts`、`agent-loop.ts`、`speculative-execution.ts`、`append-only-context.ts`、`inherited-tool-descriptions.ts`。

- **压缩摘要「按实际携带摘要预算的分窗折叠」**（`21d6b30d93`）：`generateSummary` 不再预先把所有窗口按 `max(maxTokens, MAX_SUMMARY_TOKENS)` 的假设装填，而是每个窗口按「上一窗真实产出的摘要 + 显式输出预算」现算 `budgetTokens`；上下文溢出时把「已发送 token」减半（`Math.max(min,...)`）后继续，而不是按假设的窗口预算折半。新增 `CompactionSettings.summaryMaxTokens`（19.3.0）。**算法级改动**。
- **默认触发阈值 690K 上限**（`2c324a70c6`）：`resolveThresholdTokens()` 对「未配置百分比/固定值/baseWindow」的 reserve 默认档加 `DEFAULT_THRESHOLD_CEILING_TOKENS=690_000`，1M 级窗口在 690K 触发而非 85%。显式配置与 base 不受限。**行为级**。
- **pre-/clear kept tail 纳入下次压缩**（`586294f160` 与合并修复）：上一轮本地/Anthropic 压缩保留的 tail 起点若早于最新 `reset_boundary`，`prepareCompactionUnlabeled` 应找全路径（`for i < prevCompactionIndex`）而不是从 reset 之后找；否则下次压缩漏掉模型仍可见的轮次。**边界修正**。
- **压缩请求的在途取消**（`8c97fd081e`、`0ccd515e55`）：split-turn 并行生成 history + turnPrefix 摘要时，任一失败先用 `splitAbort.abort(error)` 取消兄弟请求，`Promise.allSettled` 等两者都停后再抛；避免摘要请求比压缩本身活得更久。
- **会话/子代理 Tokenizer 泄漏**（`b70c59d587`，回归于 native MessageCounter）：把 counter 的 hooks 改为模块级 `messageCounterOptions()`，只闭包 `frameBilling`/`model`，不再闭包 `this`，否则 napi 把 Tokenizer 作为 GC root 永久持有。
- **更多原生 tokenizer 族**（`b086cbe7e3`，19.4.0）：Gemini/Gemini 4 系列、MiMo、MiniMax、Muse、Llama 4 用模型专属 tokenizer，未知族仍走 o200k 兜底（18.16.0 已建立）。
- **未解析工具调用连击的循环护栏**（`27ef250111`，跨 packages/ai + agent）：agent loop 通过 `AgentTurnEndContext.unresolvedToolCallIds` 上报「解析不到工具」的 call id；`ToolCallLoopGuard` 新增 `unresolved_tool_call` 检测，连续多轮「全部 call 都无法解析」即触发，即使工具名/参数每轮都变；平局时优先于 `repeated_tool_call`。
- **Copilot/Codex reasoning 重放口径**（`0667b1afd8` + 19.4.1 `78bcabada8`）：`buildOpenAiNativeHistory` 只压入 `type === "reasoning"` 的签名项（跳过 Chat Completions reasoning envelope）；重放 Copilot reasoning summary 时计费但不把加密 opaque 字节重复计。Codex 远程压缩保留 GPT-6.2 早期 reasoning 与 prompt cache。
- **Cursor usage 锚后不再重计**（`5c0c59ec16` / `d59ab9dba4`）：`usageTailStart()` 让 `estimateTranscriptTokens`/`countPromptTokens` 从锚点后的「未被 usage 覆盖的尾部」起算，避免把 Cursor 服务端已计入的 in-turn tool result 再算一遍导致输出预算被压到最小值；`shake` 跳过「体积不大于占位符」的 tool result（该修正下游已有等价 `saved <= 0` 保护）。
- **fork 复用父 prompt cache**（`f0af2b8d69`，19.3.0）：`InheritedToolDescriptions` + `Agent.inheritToolDescriptions()`/`normalizedTools()`，wire schema 相同仅措辞不同的工具沿用父描述，保住前缀缓存与 Claude/GPT-6.2 的前缀推理。
- **压缩摘要签名/保留上下文**：`CompactionSummaryMessage` 新增 `retainedPrompts?: TextContent[]` 与 `liveVoiceOpen?`；`convertMessageToLlm` 按 `summary → retainedPrompts → blocks` 顺序投影；配套 `374ac685a4`（coding-agent）在 snapcompact 归档溢出、文本读者替代帧图时仍保留最近用户指令。

### 2.2 packages/mnemopi（记忆：巩固、回溯预览、嵌入健壮性）
热点：`beam/store.ts`、`beam/consolidate.ts`、`beam/recall.ts`、`embeddings.ts`、`shmr.ts`、`text-window.ts`。

- **睡眠巩固保留原始证据**（`4c1dfac2dd`）：只对显式 `memory_type='fact'` 且无换行的内容做 AAAK 编码，其余（transcript/自由文本）原样保留；截断走 `clipHead`（不切断代理对）；`method` 从固定 `aaak` 改为 `verbatim/aaak/mixed`。
- **回溯预览按查询居中**（`ba091d29f1`）：`clipRecallContent(content, limit, query)` 选取覆盖最多 query 词组的紧致窗口并居中，两端加 `…`；无更优则保留头部；CJK 支持无空格分词；避免「因中段命中被召回却只显示头部」。
- **嵌入失败隔离/超长裁剪**（`a4bcc6a6db`、`e0707b4901`、`3d534abbd9`、`c4fe2d4cd8`、`5fd413fba9`、`d01e0dff61`、`30183aa0f7`、`4696dd90eb`）：托管 provider 拒单条输入时只把该条转关键词回溯、不重发、不再阻塞整批与模型切换；超长输入再次裁剪后继续；本地批量分块；`embedding_refusals` 记录拒绝文本摘要。
- **SQLite 加固**（`8581aa9bd1`、`30183aa0f7`、`4696dd90eb`）：working memory 剪裁按 `rowid`（`id TEXT PRIMARY KEY` 可为 NULL，`NOT IN` 遇到 NULL 全失效）；重建用 `NOT EXISTS` 反连接代替 `NOT IN`；非文本内容/NULL id 行跳过并限量记录日志，不阻塞开库。
- **首轮回溯等待有界**（`a5ab49a80e`）：自动回溯对 query embedding 最多等 `AUTOMATIC_RECALL_TIMEOUT_MS=10s` 或调用方 abort，然后退关键词回溯；新增 `Mnemopi.embedQuery()`。
- **SHMR 拒绝项不当哈希**（`5fd413fba9` 等）：provider 拒绝的输入返回 `undefined`，不再单条哈希混入不同向量空间，也不因一条拒绝丢弃整批。

### 2.3 packages/snapcompact（快照压缩：字形/字体/线程）
热点：`src/snapcompact.ts`。

- **单字体适配 + `?` 回退**（`17ee1b060e`）：不再因「无单一已装字体覆盖全部字符」整段回退文本；按频次从高到低接纳字符（ASCII 优先），无法覆盖的打印为 `?`；回退比例 >5% 才整体保留文本；丢弃渲染器不能画的 mark/非字符。
- **已装字体 + worker 解析**（`9dd4882ad6`、`2fafa60967`）：改用系统已装字体；`scanRenderability()/resolveShapeAndScan()/frames()` 改为 Promise，字体查找跑在 native worker，避免阻塞事件循环（**破坏性签名变更**）。
- 其他：CJK 行距增大、Opus 5.5/Terra 网格、Nerd Font 图标剥离、索引 PNG 恢复。

---

## 3. 分级表（P0 / P1 / P2）

| 级别 | 事项 | 上游依据 | 下游状态 | 落点 |
|---|---|---|---|---|
| **P0** | 压缩摘要分窗折叠 + 按实际携带摘要/显式输出预算装填，溢出减半重试 | `21d6b30d93`、19.3.0 `summaryMaxTokens` | **缺失**（下游 200k 字符硬截断 + 固定 4000 输出，不折叠） | `ideChatService.ts` `generateHistorySummary`/`extendHistorySummary` + 新增预算 Core |
| **P0** | 连续「全部无法解析工具」连击的循环护栏 | `27ef250111`（ai+agent） | **缺失**（下游仅检测完全相同的重复调用） | `ideToolCallLoopGuard.ts` + loop/`ideChatService` 接线 |
| **P1** | reserve 默认档 690K 触发上限 | `2c324a70c6` | **部分**（下游 standard 档 0.85 无上限，1M 窗口约 850K） | `modelCompactionThresholdCore.ts` |
| **P1** | split-turn 摘要兄弟请求取消 / 在途压缩取消 | `8c97fd081e`、`0ccd515e55` | **部分**（有 `compactionAbortCore`，未见 split 兄弟取消语义） | `ideChatService`/`nativeCompaction` 摘要扇出 |
| **P1** | snapcompact 归档溢出/文本读者保留最近用户指令（retainedPrompts） | `374ac685a4`、`a5faa71cf7`、`messages.ts` | **缺失**（下游压缩条目仅 `summary`，文本视图无 retainedPrompts 字段） | `contextEntries/types.ts`、`snapcompactReaderViewCore.ts` |
| **P2** | 回溯预览按查询居中 + 睡眠巩固保留原文/码点安全截断 | `ba091d29f1`、`4c1dfac2dd` | **缺失**（下游为 JSON 本地记忆 + FTS5，架构不同） | `ide/memory/*`、`core/memory/*` |
| **P2** | Cursor usage 锚后尾算、Copilot reasoning 计费/重放过滤 | `5c0c59ec16`、`0667b1afd8` | **部分/不适用**（下游无 Cursor exec 通道；Responses 重放需与 ai 轨道核对） | `tokenCounterCore.ts`、`nativeCompaction/responsesCompactionClientCore.ts` |
| **P2** | 嵌入失败隔离/超长裁剪/拒绝去重；Tokenizer 族扩展与 GC 修复 | mnemopi 组、`b086cbe7e3`、`b70c59d587` | **部分/不适用**（下游本地 transformers.js、无 native addon） | `inference/*`、`core/tokenCounterCore.ts` |

> 说明：`shake` 跳过小结果（`d59ab9dba4`）下游 `chatContextCore.shakeHistoryForModelSend` 已有 `saved <= 0` 等价保护，判定**已有**，不计卡。

---

## 4. 破坏性与协议变更

- **snapcompact 19.3.0**：`silver16-bw` → `cjk16-bw`；单字体渲染，无覆盖则纯文本。**19.4 未发布**：`scanRenderability()/resolveShapeAndScan()/frames()` 由同步变 Promise。下游 `src/typings/oh-my-pi-snapcompact.d.ts` 仅声明同步 `compact/getPreservedArchive/historyBlocks/viewWithoutFrames`，若升级外部 snapcompact 包需同步类型与调用点。
- **packages/agent 18.14.1**：`SentToolDefinitions.inactiveFor` → `withInactiveTools(context)`；`transformProviderContext` 接收 `inactiveTools`（基线前，仅作版本边界提示）。
- **packages/agent 19.3.0**：新增 `Agent.inheritToolDescriptions()`/`normalizedTools()`、`CompactionSettings.summaryMaxTokens`、`AgentTurnEndContext.unresolvedToolCallIds`；`CompactionSummaryMessage` 新增 `retainedPrompts`/`liveVoiceOpen`（可选字段，向后兼容）。
- **mnemopi 19.3.0**：移除 `config` 未用公开导出。
- **mnemopi `embedBatch` 返回值**：`Vector[]` → `(Vector | undefined)[]`；`ShmrItem.embedding?: Vector | null`。
- 协议层无 wire 字段破坏；以上为包内 API/类型变更。

---

## 5. 下游映射与冲突（与 coding-agent 轨道边界）

| 上游 | 下游落点 | 判定 | 边界 |
|---|---|---|---|
| `agent/compaction/compaction.ts` `generateSummary` 折叠 | `ideChatService.ts:generateHistorySummary/extendHistorySummary` + `chatContextCore.buildHistorySummaryInstruction` | 缺失 | 压缩算法归本轨道；prompt 文本归 chat 组装 |
| `agent/compaction/compaction.ts` `resolveThresholdTokens` | `modelCompactionThresholdCore.ts` | 部分 | 本轨道（阈值策略）；`computeCompactTokenLimit` 在 shared |
| `ai ToolCallLoopGuard` + `agent-loop.unresolvedToolCallIds` | `ideToolCallLoopGuard.ts` | 缺失 | 本轨道；工具解析/执行在 tools 轨道 |
| `agent/compaction/messages.ts` `retainedPrompts` | `contextEntries/types.ts` + `snapcompactReaderViewCore.ts` | 缺失 | agent 消息 schema 归本轨道；会话持久化/session-context 归 coding-agent 会话轨道 |
| `agent/inherited-tool-descriptions.ts` | `agents/subagents/*`、`toolDefinitionStabilityCore.ts` | 部分 | `/tan` fork 缓存归 coding-agent；subagent 工具注入归本轨道 |
| `agent/tokenizer.ts` 族扩展/GC | `core/tokenCounterCore.ts` | 部分 | 计数口径归本轨道；native 族清单/目录归 catalog 轨道 |
| `agent/compaction/openai.ts` reasoning 过滤 | `nativeCompaction/responsesCompactionClientCore.ts` | 部分 | Responses/AI 客户端重放归 ai 轨道，压缩输入构造归本轨道 |
| `mnemopi/*` | `ide/memory/*`、`core/memory/*` | 架构不同（缺失） | 记忆策略归本轨道；SQLite/FTS 引擎在 `core/memory/MemoryService.ts` |
| `snapcompact/src/snapcompact.ts` | 外部 `@oh-my-pi/snapcompact` + `ideToolWorkerFrames.ts` | 外部依赖 | 渲染/字形二进制归 writing/ide 轨道；读者视图文本回退归本轨道 |
| task/subagent 编排 | `ide/subagents/*`、`taskSteps*` | 主要在下游自有实现 | task 工具/异步 job 归 coding-agent 轨道，本轨道只涉 loop 原语 |

主要冲突点：
1. 下游压缩是「HTML/条目化上下文 + 本地/native 压缩」双线，上游 `generateSummary` 折叠需适配下游的 `CompactHistoryItem` 渲染与 `escapeSummaryBoundaryTags`，不能直接搬。
2. `unresolvedToolCallIds` 依赖 loop 能区分「解析失败」的 call；下游 `ideToolCallLoopGuard` 的入参是已执行 call，需要在调用侧补标记（或从 tool result 的 `not found` 文本判定），改造面比纯算法大。
3. retainedPrompts 涉及 `CompactionContextEntry`/snapcompact payload 两处 schema，改动跨 chat 组装与会话持久化，须避免与 coding-agent 会话轨道重复改同一文件。
4. mnemopi 与下游记忆后端架构不同，只能借鉴「预览居中」「原文保全」「拒绝隔离」策略，不能直搬 SQLite 代码。

---

## 6. 建议任务卡（3-6 条）

### 卡 1（P0）压缩摘要分窗折叠与预算对齐
- 上游依据：`21d6b30d93`、19.3.0 `summaryMaxTokens`（`summaryInputBudgetTokens`/`MIN_SUMMARY_INPUT_TOKENS`/单窗快路径/溢出减半）。
- 下游目标：`src/main/utils/aiRuntime/ide/chat/ideChatService.ts`（`generateHistorySummary`、`extendHistorySummary`）；新增 `ide/chat/summaryWindowBudgetCore.ts`（纯函数：按 `config.modelContextWindow - 输出预算 - carriedSummaryTokens` 计算每窗预算、按消息边界切窗、单窗快路径）。
- 验收：
  - 历史超过单窗时，所有窗口都被折叠摘要而非截尾丢弃；每窗输入 = 上一窗真实输出 + 本窗对话，且不超过模型窗口的 0.8 减去输出预留；
  - 显式 `summaryMaxTokens`（或等价配置）生效，摘要输出预算可配；
  - 模拟 ContextOverflow 时按「已发送 token 的一半」重试，低于最小窗则抛出原错误；
  - 单窗常见路径只序列化一次（有测试断言无逐条 sizing）。
- 测试：新增 jest 单测，覆盖大历史折叠、carried summary 计入、溢出减半、单窗快路径。

### 卡 2（P0）未解析工具调用连击的循环护栏
- 上游依据：`27ef250111`。
- 下游目标：`src/main/utils/aiRuntime/ide/chat/ideToolCallLoopGuard.ts`；在 `ideChatService`/loop 记录每轮「解析失败」的 call id，向 guard 传 `unresolvedToolCallIds`。
- 验收：
  - 连续 N 轮「所有 call 都解析不到工具」即使工具名/参数每轮变化，在第 N 轮返回 `unresolved_tool_call` 检测；
  - 该检测优先于完全相同的 `repeated_tool_call`；
  - 豁免工具（轮询类）在「有真实解析」时仍豁免；混合轮（部分解析成功）重置连击；
  - 注入 `not found` 提示后不会重复触发。
- 测试：jest 表驱动覆盖变名变参、混合轮、豁免工具、平局优先级。

### 卡 3（P1）reserve 默认档 690K 触发上限
- 上游依据：`2c324a70c6`（`DEFAULT_THRESHOLD_CEILING_TOKENS=690_000`）。
- 下游目标：`src/main/utils/aiRuntime/ide/chat/modelCompactionThresholdCore.ts`。
- 验收：
  - 1M 窗口下 reserve 默认档触发值 = 690_000（而非 0.85×有效窗口）；
  - 显式 `thresholdPercent`/`fixedTokens`/`baseWindowTokens` 不受上限影响；
  - 800K 窗口仍为 680K；`threshold <= 0` 的 fallback 分支不变；
  - 阈值预览/诊断文案与计算一致。
- 测试：jest 覆盖 1M/800K/显式百分比/固定值四种。

### 卡 4（P1）压缩扇出/在途请求取消语义
- 上游依据：`8c97fd081e`、`0ccd515e55`。
- 下游目标：`ideChatService` 的 split-turn/并行摘要路径与 `nativeCompaction/*`；`compactionAbortCore.ts` 复用。
- 验收：
  - split-turn 任一摘要失败时，另一路先 abort 并以同一 error 为 reason，二者都 settle 后才向上抛；
  - abort/失败后不再发起新的摘要请求（含分批窗口）；
  - 用户取消与失败分类不混（保持 `aborted` vs `failed`）；
  - 无悬挂 Promise / 无未归还的 AbortListener。
- 测试：jest 模拟挂起的兄弟请求，断言返回时兄弟已停止。

### 卡 5（P1）snapcompact 文本回退保留最近用户指令
- 上游依据：`374ac685a4`、`a5faa71cf7`、`messages.ts` `retainedPrompts`。
- 下游目标：`ide/chat/contextEntries/types.ts`（`CompactionContextEntry` 增可选 `retainedPrompts`）、`snapcompactReaderViewCore.ts`（文本视图拼接 retained prompts）、`chatContextCore.buildSnapcompactPersistPayload` 持久化。
- 验收：
  - 图像模型切文本读者、且归档帧溢出回退文本时，最近用户指令仍随摘要发送；
  - 摘要 token 计量包含 retained prompts（不得少算）；
  - 旧数据无该字段时行为不变（向后兼容）；
  - 明暗主题与文本间距实机核对（UI 如涉及）。
- 测试：jest 覆盖有/无字段、帧溢出、token 计量差异。

### 卡 6（P2）记忆回溯预览居中 + 原文保全
- 上游依据：`ba091d29f1`、`4c1dfac2dd`。
- 下游目标：`src/main/utils/aiRuntime/ide/memory/*`（预览/巩固路径）；如沿用 FTS 结果，落 `findRelevantMemories`/`memoryConsolidationCore`。
- 验收：
  - 长记忆因中段命中被召回时，预览显示命中窗口并两端 `…`；无更优则显示头部；CJK 无空格也可命中；
  - 睡眠/定期巩固不对 transcript/自由文本做有损编码，截断不切断 UTF-16 代理对；
  - 预览长度上限与全文长度统计正确。
- 测试：jest 覆盖中段命中、头部保持、CJK、代理对边界。

---

## 7. 未纳入与风险

- **未纳入（架构/边界原因）**
  - `packages/snapcompact` 的字体渲染、native worker、PNG 编码（`9dd4882ad6`/`2fafa60967`/`38c6616e59`）：属外部包与 IDE writing 轨道，下游仅消费类型声明，升级需整体替换外部包，不在本轨道代码级移植范围。
  - `packages/agent` 的 standby tools、detachTools、steeringSignal、async Cursor handler（19.2.x）：属 agent loop 大改，归 loop/agent 轨道。
  - **Idea/task 编排、异步 job、子代理生命周期**（coding-agent `task` 工具、`async-jobs`）：归 coding-agent 轨道；本轨道只输出 loop 原语（卡 2）。
  - Copilot/Codex reasoning 重放的 provider 侧序列化：归 ai/provider 轨道；本轨道只改压缩输入构造。
- **风险**
  - 卡 1 改动直接触碰 `generateHistorySummary` 主链路，若下游刻意用「截尾 + 固定 4000 输出」控制成本/延迟，需先确认产品取向（会提升长会话成功率但增加摘要调用次数）。
  - 卡 2 依赖 loop 侧提供「解析失败」信号；若无法区分「工具不存在」与「工具执行失败」，可能误伤正常失败轮，必须先与 loop 轨道对齐数据契约。
  - 卡 3 会降低 1M 模型的自动压缩点（更早压缩），改变用户可感知的上下文长度，需要设置项/文档同步。
  - 卡 5 跨 `contextEntries` 与会话持久化，可能与 coding-agent 会话轨道同文件冲突，需先行认领文件。
  - mnemopi 卡 6 与下游记忆后端架构不同，属「策略借鉴」，需单独评估是否值得在 JSON/FTS 后端引入查询窗口居中，避免为低频场景增加复杂度。
  - 下游 `core/tokenCounterCore.ts` 仅有编码族映射与 o200k 兜底；缺少 19.4 新增族（Gemini/MiMo/MiniMax/Muse/Llama4）的精确计数，若下游接入这些模型需单独评估（本轨道不建卡，避免与 catalog 轨道重复）。
