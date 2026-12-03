# 第十一期第三轮深挖 R3-02：压缩链上游测试与夹具提取（只读）

> 上游：`D:\code\oh-my-pi`，基线提交 `0ba99d7b35`（19.2.1）确存在；比对 HEAD `2c974c4c29`（19.4.1，636 commits after v19.4.1）。
> 下游：`D:\code\me\yuan-platform`，落点 `src/main/utils/aiRuntime/ide/chat/**`、`ide/session/**`。
> 性质：只读；未运行 pnpm/build/test；仅写入本文件。测试框架：上游 bun:test（`vi` 为其 spy 兼容层），下游强制 jest（`jest.spyOn`），夹具需转写。
> 输入证据：`phase11-deep-05-compaction-design.md`（36 条用例基线）、`phase11-07-agent-memory-compact.md`。

---

## 1. 背景与方法

### 1.1 目标

为压缩链的三个行为面提取上游测试与夹具，并与 D05 的 36 条用例合并去重，形成下游可直接落地的 TDD 清单：

1. **690K 默认封顶**（`2c324a70c6`）；
2. **分窗折叠 + 按实际携带摘要的预算**（`21d6b30d93`，含 `summaryMaxTokens`）；
3. **retainedPrompts 保留用户原文**（`374ac685a4` / `a5faa71cf7`）与**折叠取消**（`8c97fd081e` / `0ccd515e55`）。

### 1.2 方法

- `git show --stat` 定位每个行为提交实际触碰的测试文件；
- 逐文件读取测试，记录用例名、输入构造、断言与夹具；
- `rg`/`Select-String` 交叉核对 `retainedPrompts`、`690_000`、`summaryMaxTokens`、`abort` 在测试中的覆盖；
- 用下游真实源码核对设施差异（`IdeChatHistoryItem`、`CompactionContextEntry`、`SnapcompactPersistPayload`、`modelCompactionThresholdCore`、`compactionAbortCore`）。

### 1.3 上游测试清单（命中目标行为的文件）

| 测试文件 | 用例数 | 归属提交 | 主题 |
|---|---|---|---|
| `packages/agent/test/compaction-base-window.test.ts` | 5 | `2c324a70c6` | 690K 封顶、baseWindow 缩放、keepRecentTokens 小窗 |
| `packages/coding-agent/test/config/compaction-threshold.test.ts` | 多组 | `2c324a70c6` 扩展 | 阈值解析/预览、690K 默认预览、显式 `f`/百分比 |
| `packages/coding-agent/test/advisor-context-maintenance.test.ts` | 1 用例内含 | `2c324a70c6` 调整断言 | 1M 窗口 690K 触发下 advisor 压缩 |
| `packages/agent/test/compaction-summary-cap.test.ts` | 6 | `21d6b30d93` | summaryMaxTokens 解析/转发/split 预算矩阵 |
| `packages/agent/test/compaction-oversized-input.test.ts` | 10 | `21d6b30d93` | 单窗/分窗折叠/溢出减半/小窗下限/非溢出失败 |
| `packages/agent/test/compaction-oneshot-retry.test.ts` | 3 | `8c97fd081e` 前后 | oneshot 重试策略、split prefix 恢复 |
| `packages/coding-agent/test/session-context-archive-overflow.test.ts` | 6 | `374ac685a4` | retainedPrompts 帧溢出/预算裁剪/来源排除/skill |
| `packages/agent/test/transcript-tokens.test.ts` | 1（sizing） | `374ac685a4` | retained 计入摘要 token |
| `packages/agent/test/compaction-error-status.test.ts` | 12 | `8c97fd081e`+`0ccd515e55` | 错误状态透传、未完摘要、split 兄弟取消/调用方取消 |
| `packages/coding-agent/test/agent-session-compaction-cancellation.test.ts` | 10（含 `each` 2 变体） | 会话级取消 | veto/清理门/轮询阻塞/回滚/恢复 |

### 1.4 上游夹具（迁移时必须重建）

- `packages/agent/test/helpers/tagent2.ts`：`makePreparation(prep, settings)` 造 `CompactionPreparation`；`SPLIT_TURN`（含 `HISTORY_TEXT`、`TURN_PREFIX_TEXT`、`short` 三路请求的 fixture）；`sonnet()` 造模型；`spyComplete(answer?)` 替换 `completeSimple`；`textReply(text, stopReason?)`、`userMessage(text, ts)`；`captureFetch` 捕获远端请求体。
- `packages/coding-agent/test/helpers/t-agent-session-7.ts`：`createTestSession({model, sessionManager})`、`harnessDir()`、`disposeTestSessions()`。
- `archiveSession` / `overflowingSession`（`session-context-archive-overflow.test.ts`）：造三帧 base64 `FRAME_DATA="A".repeat(1000)` 的 snapcompact 归档 + retained 用户指令 `INSTRUCTION` + kept tail，用 `maxFrameDataBytes=FRAME_DATA.length` 逼帧溢出。
- 下游替代：无 bun runner，需用 jest `jest.spyOn`/`jest.fn`；tokenizer 注入 mock（见 §7 风险）。

---

## 2. 690K 封顶测试

### 2.1 `packages/agent/test/compaction-base-window.test.ts`

输入基线：`base = { enabled:true, thresholdPercent:-1, thresholdTokens:-1, keepRecentTokens:20000 }`；`window=1_000_000`；`haiku(w)= {...getBundledModel("anthropic","claude-haiku-4-5"), contextWindow:w}`。

| 用例 | 输入构造 | 断言 |
|---|---|---|
| `rescales the reserve and percentage policies from the base` | `baseWindowTokens:400_000`；另加 `thresholdPercent:80` | `340_000`（400K−max(15%,16384)）；`320_000`（80%×400K） |
| `caps the bare default on wide windows, but not a configured trigger or base` | 1M 裸默认 / `baseWindowTokens:1M` / `thresholdPercent:90` / 800K 裸默认 | `690_000` / `850_000` / `900_000` / `680_000` |
| `leaves a fixed threshold clamped to the real window, not the base` | `thresholdTokens:500_000, baseWindowTokens:400_000` | `500_000`（固定值不被 base 缩放） |
| `keeps a low percentage trigger and shrinks the kept tail to land in its recovery band` | `thresholdPercent:40, reserveTokens:16384`，12×2000 词 user，100K 窗口 | `resolveThresholdTokens(100K, low)=40_000`；`capped.recentMessages.length < uncapped` 且 >0 |
| `scopes prepareCompaction usage ratio to post-compaction entries and caps keepRecentTokens on small windows` | 陈旧 pre-compaction usage input=180_000 + compaction + 3 条 5000 词 post；32K 窗口/maxTokens4096 | `tokensBefore===0`；`messagesToSummarize` 长 2；`recentMessages` 长 1 |

要点：上游口径是「1M 减 15% reserve = 850K，默认封 690K」；下游口径是 `floor((window - min(maxOutput,20000)) × tier.ratio)`，故下游 800K/16384 应为 `666_073`（非 680K），690K 只在 1M 命中。`capped` 只在裸默认档且被截断时出现，配置/base 分支不带。

### 2.2 `packages/coding-agent/test/config/compaction-threshold.test.ts`（690 相关）

- `shows a fixed trigger at or past the window as capped at the window less its reserve`：无任何配置、1M 宽窗时 `describePoint(Settings.isolated({}), wide)` 期望 `{ tokens:690_000, basis:"fixed", source:"default" }`；provider 把窗口压到 196_608 时显示 `167_117` 且 `basis` 含 `capped by window`。
- `scales the configured policy from a token entry instead of triggering at it`：`400_000→340_000`、`"50%"→525_000`、`"f400000"` 视为精确触发 `400_000`、全局 `thresholdTokens:40_000` 不是缩放基准（仍 340K）。
- 解析用例：`parseCompactionPointInput("90k")=90000`、`"2M"=2_000_000`、`" 12.5% "="12.5%"`、`"F2M"="f2000000"`；非法 `0/1.5m/101%/f0/ff1/f80%` 抛错。
- 下游对应：`modelCompactionThresholdCore.ts` 无 `capped`/`DEFAULT_THRESHOLD_CEILING_TOKENS`；`yunaCompactionTriggers` 无 `threshold-capped`。

### 2.3 `packages/coding-agent/test/advisor-context-maintenance.test.ts`（断言依赖 690K）

- 用例 `preserves native compaction state across advisor compactions`：注入两条 Cursor usage 锚 `cacheRead:950_000,totalTokens:950_350`，注释明确「Opus 4-6 1M 窗口阈值 690k，每条锚需单独越过 690k」——是 690K 与 usage 锚的联动回归，可作为下游「阈值+usage 锚」交叉验收参考。

---

## 3. 分窗折叠测试

### 3.1 `packages/agent/test/compaction-oversized-input.test.ts`（核心夹具）

输入：`turn(i,tokens)` 生成 `user("turn i "+"work ".repeat(tokens/2))` + `textReply("did i")`；`turns(n)` 平铺；`model(w)` 覆盖 `contextWindow`；`promptOf(context)` 取首条文本；`spyProviderCap(capChars, answer)` 超长 prompt 抛 `400 prompt is too long` 并记录 rejected/accepted。

| 用例 | 输入构造 | 断言 |
|---|---|---|
| `summarizes a fitting conversation in one call, carrying a caller-supplied previous summary` | `turn(1,200)`，200K，prev="earlier" | 1 次调用；prompt 含 `<previous-summary>\nearlier\n</previous-summary>` |
| `preserves a whole message that fits beside a large output allowance` | 单条 30_000 词大消息，128K/maxTokens64_000，`summaryMaxTokens:50_000` | 仍 1 窗，prompt 含全文 |
| `packs each window for the actual summary returned by the previous request` | 5 段各 ~2000 词，首窗 `mockResolvedValueOnce(textReply(text))` 返回大摘要；窗口 `ceil((output+size*2.5)/0.8)` | 三窗分段恰好 `[segment-0,segment-1] / [segment-2] / [segment-3,segment-4]`（下一窗预算按上一窗真实输出收缩） |
| `folds a conversation larger than the summarizer window across calls` | `turns(12)`，40K 窗口，mock 每次返回 `summary N` | 窗口 >1；`summary==="summary N"`；每窗 `prompt.length < 40_000*4`；首窗无 previous-summary，次窗含 `summary 1`；首窗 turn0、末窗 turn11 |
| `shrinks windows when the provider rejects a prompt the catalog said would fit` | `turns(60)`，400K 窗口，`spyProviderCap(160_000)` | rejected>0 且 <4；最终 `accepted[0]` 含 turn0、`accepted.at(-1)` 含 turn59 |
| `keeps the window floor inside a small model's context` | `turns(12)`，40K 窗口，`spyProviderCap(26_000)` | accepted>1；首窗 turn0、末窗 turn11（下限随窗口缩放，小窗仍折叠） |
| `propagates a non-overflow failure instead of shrinking` | `spyComplete` mockRejected `provider exploded` | `rejects.toThrow("provider exploded")` 且 `completeSimple` 仅 1 次 |

> 夹具关键：溢出判定必须只认 `prompt is too long`/`ContextOverflow` 分类；非溢出错误原样抛、不得减半重试。上游用字符长度 `capChars` 模拟 provider 拒绝，下游可等价用注入 `completeImpl` 判断 prompt 字符数超过阈值抛错。

### 3.2 `packages/agent/test/compaction-summary-cap.test.ts`（输出预算）

| 用例 | 输入/构造 | 断言 |
|---|---|---|
| `generateSummary budgets $expected output tokens for reserve $reserve`（`test.each` 3 组） | `{reserve:150_000→16384}`、`{reserve:10_000→8000}`、`{reserve:16384, model.maxTokens:24000, summaryMaxTokens:100000→24000}` | `spyComplete` 每调 `maxTokens` 等于 expected（`budgetsOf` 排序取 [0]） |
| `forwards the cap to remote compaction` | `{remoteEndpoint, fetch}` | `requests[0].body.maxTokens === MAX_SUMMARY_TOKENS` |
| `split turn resolves the regular budget from setting $setting and option $option`（4 组） | setting/option 组合 `undefined/32768`；reserve 150_000 | 三路预算排序 `[512, 16384, expected]`；option 覆盖 setting |
| `delivers extension context to every split-turn summary request` | `extraContext` 一条 | 3 次调用每条 messages 都含该文本 |

> 下游无 split-turn，`[512, ...]` 的第三路不适用；但 `resolveSummaryOutputBudget` 的 3 组解析与 remote `maxTokens` 转发可直接复用。

### 3.3 `packages/agent/test/compaction-oneshot-retry.test.ts`（重试策略，折叠相邻）

| 用例 | 输入 | 断言 |
|---|---|---|
| `retries a transient failure by default...` | 首调返回 `stopReason:"error",errorStatus:529`，后调成功 | `calls===2`，结果含 `recovered summary` |
| `makes exactly one attempt when the caller owns the retry loop` | `oneshotRetry:false` | outcome 为 Error，`calls===1` |
| `recovers a split prefix after 12 seconds without repeating its successful history sibling` | fake timers，prefix 前 12s 全 overloaded | 结果含 history+prefix；`started==={history:1,prefix:4,short:1}`；耗时 ≥12_000 |

> 下游可用「首次/增量摘要」的 transient 重试等价覆盖，但不复用 split 三路计数。

---

## 4. retained + abort 测试

### 4.1 `packages/coding-agent/test/session-context-archive-overflow.test.ts`

夹具：`archiveSession(appendPrompts)` 造 `SessionManager.inMemory()` + 3 帧 `FRAME_DATA`（1000 字符 base64）+ `appendCompaction("Archived history.", ..., 150_000, {preserveData:{[snapcompact.PRESERVE_KEY]:{frames,totalChars,truncatedChars,textHead:"HEAD",textTail:"TAIL"}}})`；`retainedContextText(sm, budget)` 调 `buildSessionContext({maxFrameDataBytes:FRAME_DATA.length, retainedMessageTokenBudget})` 后 `JSON.stringify(context.messages)`。

| 用例 | 输入 | 断言 |
|---|---|---|
| `keeps the latest user instruction in the rebuilt context when frames overflow the budget` | 预算只容 1 帧，含 `INSTRUCTION` | summary blocks 含 `image middle omitted`；context 文本含 `INSTRUCTION` |
| `keeps the latest user instruction for a reader without image input...` | `model input:["text"]` + `convertMessagesToLlm` | 转换结果含 `INSTRUCTION` |
| `drops the oldest retained prompts and cuts the one that overflows the budget` | 3 条 user（OLDEST 200 字/MIDDLE 100 字+TAIL-END/NEWEST），预算 30 | 含 NEWEST；含 `MIDDLE-`+97 个 `m`；不含 98 个 `m`；不含 `TAIL-END`/`OLDEST`；含 `The retained budget ran out` |
| `omits the budget-cut notice when every retained prompt fits` | 两条短 prompt，预算 100 | 两条都在；不含告警 |
| `leaves out prompts that the agent or a synthetic message wrote` | `attribution:"agent"`、`synthetic:true`、`appendCustomMessageEntry("agent-note",...,true)` | 只含 `TYPED-PROMPT`，排除 `AGENT-SENT-PROMPT`/`SYNTHETIC-PROMPT`/`AGENT-NOTE` |
| `keeps a /skill: prompt's arguments and leaves out the expanded SKILL.md` | `appendCustomMessageEntry(SKILL_PROMPT_MESSAGE_TYPE, body, true, {name:"review",args:"focus on retained prompts",...}, "user", 1)` | 含 `/skill:review focus on retained prompts`；不含 SKILL 正文 sentinel |

### 4.2 `packages/agent/test/transcript-tokens.test.ts`（retained 计量）

- `counts the retained prompts sent beside an archive`：`createCompactionSummaryMessage("Archived.", 1000, ts, {blocks:[text "HEAD"]})`，再构 `retainedPrompts:[{type:"text",text:prompts}]`；断言 `countMessage(retained)-countMessage(summary) >= countTokens(prompts)*0.9`。即 retained 必须计入摘要 token，不得少算。
- 同文件 usage 锚（`findTranscriptUsageAnchor`/`usageTailStart`）虽非 retained，但影响折叠预算口径，迁移时注意。

### 4.3 `packages/agent/test/compaction-error-status.test.ts`（取消/错误）

夹具：`runSplit(answer,{model,signal,preparation})` 用 `completeImpl` 按 `summaryRequestOf(ctx)`（含 `TURN_PREFIX_TEXT`→prefix、含 `HISTORY_TEXT`→history、否则 short）分流；`answerWhenAborted(signal,release)` 在被 abort 时返回 `stopReason:"aborted"`（不 reject）；`afterQueuedJobs()` 用 `setImmediate` 排序 promise job。

| 用例 | 输入 | 断言 |
|---|---|---|
| `waits for a split summary to stop before returning the first failure` | prefix 先抛 failure，history 挂起直到 `historyStops` | prefix 失败后 `observed.abortedWhile==="running"`、`reason===failure`、返回时 `returnedWhile==="stopped"`；started 仍 `{history:1,prefix:1}` |
| `starts no further history window once a turn-prefix failure aborts the fold` | 12 组 HISTORY 历史（40K 窗口，多窗） | 首窗含 `HISTORY 0` 不含 `HISTORY 11`；prefix 失败后 compaction 已 settle，`started` 不再增 |
| `aborts both split summaries with the caller's own reason` | `controller.abort(reason)` | 两路 `signal.reason===reason`；抛 `Error.name==="AbortError"`；started 不变 |
| `runs both split summaries concurrently when both succeed` | prefix/history 各自 gate | 都成功时 `historyAbortedAtAnswer===false`；summary 含两路；started 含 short |
| `generateSummary starts no window on an already-aborted signal` | 预 abort signal | 抛 `AIError.AbortError`，`completeImpl` 未被调用 |
| 错误状态组 | `errorReply(401/403/undefined)` | `e.status` 透传 401/403；缺失时不带 status；未完摘要（stopReason length）错误消息含 `model output ended incomplete` 且无 stale status |

### 4.4 `packages/coding-agent/test/agent-session-compaction-cancellation.test.ts`（会话级，参考）

`describe.each([false,true])("...experimental=%s")`，用例覆盖：扩展 veto 不标记为用户打断；手动压缩清理完成前不启动替换 prompt；压缩期间普通 prompt 阻塞；持久压缩上下文上投递 idle async result；entry 已 append 后 reject 仍恢复被打断轮次；实验模式下 branch/disable 变更拒绝 rollover；禁用实验前保留 notes。下游无同名 `CompactionCancelledError` 与 rollover 机制，仅参考「取消后不再发起、清理门、恢复」语义。

---

## 5. 下游 TDD 清单（与 D05 36 条合并去重）

> 去重原则：同一行为只保留一条；上游新增覆盖标注「新增」；D05 已有标注「D05-x」。下游文件均相对 `src/main/utils/aiRuntime/ide/chat/`。

### 5.1 阈值核心 `__tests__/modelCompactionThresholdCore.test.ts`（扩 9 条）

| ID | 用例名 | 断言要点 | 来源 |
|---|---|---|---|
| TC-01 | 1M 窗口默认封顶 690K | `1M/16384 → 690_000`，`source==='tier'`，`tierKey==='standard'`，`capped===true` | D05-1 |
| TC-02 | 1M 大输出仍封 690K | `1M/20000 → 690_000`，`capped===true` | D05-2 |
| TC-03 | 800K 按下游公式不封顶 | `800K/16384 → 666_073`，`capped` 缺省 | D05-3（上游 680K 口径改为下游 666073） |
| TC-04 | 200K 回归不变 | `200K/16384 → 156_073` | D05-4 |
| TC-05 | 显式 fixedTokens 不被封顶 | `fixedTokens:900_000/1M → 900_000`，`source==='config'` | D05-5 |
| TC-06 | 显式 base 阈值不被封顶 | `threshold:1_000_000/1M → 836_073`，`source==='config'` | D05-6 |
| TC-07 | 档位边界回归 | `32K→70%`、`128K→75%` 分界不变；`capped` 不出现 | 新增（上游 base-window 档位） |
| TC-08 | 窗口未知 fallback 不封顶 | `contextWindow<=0` 走 `computeCompactTokenLimit`，`source==='fallback'` | 新增（上游 fallback 分支） |
| TC-09 | capped 仅在截断时出现 | 1M 有 `capped`、800K 无 `capped`；诊断/预览同源 | D05（capped 语义） |

### 5.2 摘要预算纯核心 `__tests__/summaryWindowBudgetCore.test.ts`（新，16 条）

| ID | 用例名 | 断言要点 | 来源 |
|---|---|---|---|
| TC-10 | 默认输出预算 | `reserve=16384` → `13_107`（`min(floor(0.8*16384),16384)`） | D05-7 |
| TC-11 | 输出预算 MAX 封顶 | `reserve=30000` → `16_384` | D05-8 |
| TC-12 | 配置值受模型钳制 | `32768` + 模型 `maxTokens:20000` → `20000` | D05-9 |
| TC-13 | 配置值正常生效 | `8192 → 8192`，`source==='configured'` | D05-10 |
| TC-14 | 非法配置回落 | `0/NaN/负` → 默认 | D05-11 |
| TC-15 | 输入预算公式 | `resolveSummaryInputBudget(200000,16384)===143_616` | D05-12 |
| TC-16 | 窗口未知兜底 | 窗口 `0` → 按 `200_000` | D05-13 |
| TC-17 | 输出挤压下限 | 输出 ≥ `0.8*window` → 下限 `1` | D05-14 |
| TC-18 | 溢出新预算 | `carried=1000,sent=100000,min=16384 → 51_000` | D05-15 |
| TC-19 | sent 小于 min | 取 `min` | D05-16 |
| TC-20 | 单窗快路径 | 整段 fit 时 serialize 只调 1 次，`fits===true`，`end===items.length` | D05-17 |
| TC-21 | 单条超大不丢条 | `items.length===1` → `fits===false`，交由上层 clamp | D05-18 |
| TC-22 | 多消息边界切窗 | `end` 连续不重叠、不重不漏 | D05-19 |
| TC-23 | 分隔符膨胀回退 | 循环 `end--` 到真正 fit，不把尾部误推到下窗 | D05-20 |
| TC-24 | itemTokens 跨窗复用 | 第二次调用不重复计量同条 | D05-21 |
| TC-25 | 小窗下限随窗口缩放 | 40K 窗口 + 16K floor 仍能折叠（下限 `min(16384,max(1024,floor(window/8)))`） | 新增（上游 small-window floor） |

### 5.3 折叠集成 `__tests__/summaryFoldIntegration.test.ts`（新，8 条）

用注入 `completeImpl`/`countTokens` 模拟，不依赖真实 provider。

| ID | 用例名 | 断言要点 | 来源 |
|---|---|---|---|
| TC-26 | 12 轮大历史全量折叠 | 窗口 >1；首窗含 turn0、末窗含 turn11 | D05-22 |
| TC-27 | 每窗按上一窗真实摘要装填 | 次窗起含 `<previous-summary>` 且内容为上一窗真实输出；首窗无 | 新增（上游 oversized #3） |
| TC-28 | 分段精确装填 | 注入 tokenizer，断言分段 `[[0,1],[2],[3,4]]` | 新增（上游 oversized #3） |
| TC-29 | 大消息 + 大输出单窗 | 单条巨消息、大 `maxTokens` → 只序列化一次、单窗返回 | D05（快路径）+ 上游 #2 |
| TC-30 | 溢出减半重试并覆盖全程 | provider 拒绝后窗口减半，rejected 次数有界（<4），仍含首/末轮 | D05（溢出）+ 上游 #5 |
| TC-31 | 非溢出失败原样抛 | 只发 1 次请求，错误消息不变 | D05（取消 #3 的 generateSummary 版） |
| TC-32 | 调用方 prevSummary 携带 | prompt 含 `<previous-summary>` 包裹 | 新增（上游 oversized #1） |
| TC-33 | summaryMaxTokens 转发远端 | remote 请求体 `maxTokens` 等于解析值 | 新增（上游 summary-cap #2） |

### 5.4 oneshot 重试 `__tests__/summaryOneshotRetry.test.ts`（新，3 条）

| ID | 用例名 | 断言要点 | 来源 |
|---|---|---|---|
| TC-34 | 默认重试瞬时失败 | 首调 529 后成功，调用 2 次 | 新增（上游 oneshot #1） |
| TC-35 | 调用方自管重试只 1 次 | `oneshotRetry:false` → 抛错、调用 1 次 | 新增（上游 oneshot #2） |
| TC-36 | 大输出预算解析矩阵 | `reserve 150000/10000/配置值` 三组 `maxTokens` | D05（输出预算）+ 上游 summary-cap #1 |

### 5.5 retained 纯核心 `__tests__/retainedPromptsCore.test.ts`（新，8 条）

| ID | 用例名 | 断言要点 | 来源 |
|---|---|---|---|
| TC-37 | 默认预算 64K 与 clamp | 缺省 `64_000`；配置 `100_000` → `64_000` | D05-23 |
| TC-38 | 倒序取新、超预算丢弃 | 最新保留，最旧丢弃，`truncated===true` | D05-24 |
| TC-39 | 代理对安全截断 | 截断落在代理对中间回退 1 码元，无半代理 | D05-25 |
| TC-40 | 来源排除 | 排除 `attribution==='agent'`/`synthetic`/`isSummary`/assistant/tool/system | D05-26 |
| TC-41 | `/skill:` 只留参数 | 保留 `/skill:name args`，不保留展开正文 | D05-27 |
| TC-42 | 渲染声明与告警 | 含「用户早前指令」声明；truncated 时含预算告警 | D05-28 |
| TC-43 | usedTokens 与顺序 | 最旧在前；`usedTokens===cap-remaining` | 新增（上游倒序语义） |
| TC-44 | 空候选 | 无用户文本 → 返回空/undefined，不产生空块 | 新增（`retainedUserTextBlock` 返回 undefined） |

### 5.6 retained 集成 `session-context` / `chatContextCore` / `snapcompactReaderViewCore`（扩 10 条）

| ID | 用例名 | 断言要点 | 来源 |
|---|---|---|---|
| TC-45 | 帧溢出保留最新指令 | 归档溢出且 summary 含 `image middle omitted`；重建上下文含 `INSTRUCTION` | D05（帧溢出）+ 上游 #1 |
| TC-46 | 纯文本读者保留 | `input:["text"]` 转换后仍含指令 | 上游 #2 |
| TC-47 | 预算裁剪 | 预算 30：保留最新、中段截 97 字、丢最旧、含 `The retained budget ran out` | D05（预算）+ 上游 #3 |
| TC-48 | 全部 fit 不告警 | 两条短 prompt 都在，无告警 | 上游 #4 |
| TC-49 | 排除 agent/synthetic/custom | 仅保留用户手写，排除 agent/synthetic/agent-note | D05-29 + 上游 #5 |
| TC-50 | skill 场景集成 | `/skill:` 参数保留、正文排除 | 上游 #6 |
| TC-51 | retained 计入摘要 token | `countMessage(retained)-countMessage(summary) >= countTokens(prompts)*0.9` | D05-30 + 上游 sizing |
| TC-52 | Snapcompact 载荷往返 | 旧数据无字段零漂移；非法字段整体丢弃；>2MB 丢弃并标记 | D05-31 |
| TC-53 | 读者视图双线保留 | 视觉线/文本线都保留 retained，`injectedTokens` 计入，`readable` 成立 | D05-32 |
| TC-54 | 拼接顺序 | `summary → retained → archive 文本边缘`；文本读者换 archive 后 retained 仍在 | D05-33 |

### 5.7 取消 `__tests__/compactionAbortCore.test.ts` + 折叠取消（扩 6 条）

| ID | 用例名 | 断言要点 | 来源 |
|---|---|---|---|
| TC-55 | 预取消零请求 | 首窗前抛 `CompactionAbortError`，`completeImpl` 未调用 | D05-34 |
| TC-56 | 首窗中止不再开窗 | 调用方 `reason` 透传；仅 1 次请求；抛 abort | D05-35 |
| TC-57 | stopReason aborted 归一 | `stopReason==='aborted'` → `CompactionAbortError`，不开下一窗 | D05-36 |
| TC-58 | 非溢出失败停止后续 | 第 N 窗失败后无第 N+1 请求，首错原样上抛 | D05（取消 #3） |
| TC-59 | 兄弟取消（条件） | 若引入 split-turn：先 `abort(error)` 再 `allSettled`，返回时兄弟已 stopped，reason=首错 | 新增（上游 error-status，条件落） |
| TC-60 | 双路成功不取消（条件） | 双双成功后不 cancel，`started` 计数正确 | 新增（上游 error-status，条件落） |

> TC-59/60 仅在下游真正引入 split-turn fan-out 时落地；否则按「严禁孤儿功能」不写死代码（见 §6.2）。

**合计：60 条，其中 D05 原 36 条全部保留并细化，去重合并上游新增约 24 条。**

---

## 6. 设施差异与替代方案

### 6.1 `CompactHistoryItem` / `IdeChatHistoryItem` 缺 attribution（P1 retained 的前置阻塞）

- 上游：`MessageAttribution` + `synthetic` + `excludeFromContext` 是消息基础字段；`isUserWrittenPrompt`（`packages/coding-agent/src/session/messages.ts:1301`）判定 `user` 且非 `agent`/非 `synthetic`，`custom` 且非 `excludeFromContext` 且 `isUserTurnInitiator`；`userWrittenText` 再区分 `/skill:` 参数与正文。
- 下游：`src/main/utils/aiRuntime/ide/chat/ideChatService.ts:18563` 的 `IdeChatHistoryItem` 只有 `role:'user'|'assistant'`、`content`、`parts`、`blocks`、`modelContent`、`meta?{asyncJob,systemEvent}`、`usage`、`compaction`。**无 `attribution`、无 `synthetic`、无 `excludeFromContext`**；`SessionStoreMessage.meta` 类型为 `unknown`（`sessionStoreCore.ts:56`）。
- 后果：仅靠 `role==='user'` 会把 async 结果、系统回注、模板展开误判为用户原文；P1 不可直接上线。
- 替代方案（按推荐度）：
  1. **加法补显式来源位**：`IdeChatHistoryItem` 增可选 `attribution?: 'user'|'agent'|'synthetic'` 与 `synthetic?: boolean`（缺省视为 user，旧数据零漂移）；在历史构建/写入处打标，并随 `SessionStoreMessage.meta` 结构化持久化。与上游语义一一对应。
  2. **复用现有 meta 派生**：先用 `meta.asyncJob`、`meta.systemEvent` 排除已知代理/系统消息，再对剩余 `role==='user'` 视为用户原文。缺点：skill 展开、模板展开、系统轮注入仍无法区分，属不完整方案。
  3. **内容指纹白名单**：维护「用户原话来源」标记表（id 级）。缺点：脆弱、跨会话失效，不推荐。
- 结论：保留 `attribution` 作为 P1 的硬前置；`sessionEntriesCore.CompactionEntry`、`contextEntries/types.ts:109 CompactionContextEntry` 同步加可选 `retainedPrompts`（见 D05 §4.3）。

### 6.2 下游无 split-turn（取消只能落折叠级联）

- 上游：`packages/agent/src/compaction/compaction.ts` 的 split-turn 并行 history + turnPrefix 摘要，`splitAbort = new AbortController()`、`AbortSignal.any([signal, splitAbort.signal])`、`Promise.all(requests).catch(async error => { splitAbort.abort(error); await Promise.allSettled(requests); throw error })`；`generateSummary` 每窗前检查 `signal.aborted`。
- 下游：全仓无 `isSplitTurn`/`turnPrefixMessages` 摘要扇出；压缩方法链是顺序 `remote → snapcompact → handoff → shake → soft`；`compactionAbortCore.ts` 仅有 `CompactionAbortError` 与 `isCompactionAbort`，无 `throwIfCompactionAborted`。
- 替代方案：
  1. **折叠取消级联**（推荐，本轮）：每窗前 `throwIfCompactionAborted(signal)`；摘要 `stopReason==='aborted'` 归一为 `CompactionAbortError`；任一窗失败立即停发后续窗口并保留首错；调用方 `signal.reason` 透传（复用已用于 `generateText` 超时的 `AbortSignal.any`）。
  2. **不预置 split 空实现**：`runSummaryPair` 若无调用方即为孤儿功能，违反项目规则；等 D04 真正引入 split-turn 再复用上游 `abort 兄弟 + allSettled` 模式。
  3. **会话级取消对齐**：下游 `agent-session-compaction-cancellation.test.ts` 的 veto/清理门/恢复语义，可映射到 `CompactionAbortError` 而非新建 `CompactionCancelledError`。

### 6.3 其他设施缺口

| 缺口 | 上游 | 下游现状 | 建议 |
|---|---|---|---|
| 阈值封顶 | `DEFAULT_THRESHOLD_CEILING_TOKENS=690_000` + `capped` | `modelCompactionThresholdCore.ts` 无 | 新增常量 + `ModelCompactionThreshold.capped?` |
| 折叠预算核心 | `summaryInputBudgetTokens`/`MIN_SUMMARY_INPUT_TOKENS`/`summaryMaxTokens` | 无 `summaryWindowBudgetCore.ts`，固定 60K 字符/4000 输出 | 新建纯核心 |
| retained 核心 | `V2_RETAINED_MESSAGE_TOKEN_BUDGET=64_000` + `resolveCompactionV2RetainedMessageBudget` | 无 | 新建 `retainedPromptsCore.ts` 并实现 `min(64000,max(1,floor))` |
| retained 字段 | `CompactionSummaryMessage.retainedPrompts` + `convertMessageToLlm` 顺序 | `CompactionContextEntry`/`CompactionEntry`/`SnapcompactPersistPayload` 均无 | 加法可选字段，顺序 `summary→retained→blocks` |
| 脱敏同步 | `message-transform.ts` 对 `retainedPrompts` 同步脱敏 | 下游无对应字段 | P1 落地时一并补 |
| 取消守卫 | 每窗前 `signal.aborted` | 仅 `isCompactionAbort` | 新增 `throwIfCompactionAborted` |

---

## 7. 风险

1. **测试框架与夹具迁移**：上游 `bun:test` 的 `vi`、`test.each`、`describe.each`、`Promise.withResolvers` 需改 jest（`jest.spyOn`/`jest.fn`/`it.each`）；`setImmediate` 排序宏任务在 jest 下仍可用，但 fake timers 行为需重验（`oneshotRetry` 的 12s 用例）。
2. **tokenizer 口径不一致**：上游测试依赖 native `Tokenizer`（cl100k/o200k）精确计数，下游是 `estimateTextTokens` 的 CJK 加权近似。TC-28/TC-30 等「精确分段/拒绝」用例必须**注入 `countTokens`/`completeImpl` mock**，不能依赖真实估算，否则窗口切分断言不稳定。
3. **690K 公式不同**：上游 1M−15%=850K→封 690K、800K→680K；下游 `(window−min(maxOutput,20000))×ratio`，800K/16384=666_073。断言必须按下游公式，禁止照抄 680K（见 §2.1）。
4. **retained 来源位缺失**：未补 `attribution`/`synthetic` 前，TC-40/TC-49 无法可靠区分用户原文、async 结果与系统回注；这是 P1 的上线硬门槛。
5. **retained 重复**：上游明确保留文本与归档文本边缘可能重复；下游若同时注入 textBlocks 与 retained，需先接受重复（与上游一致）或按区间去重，避免前缀缓存抖动。
6. **split-turn 条件用例**：TC-59/60 只在上游式扇出存在时才有意义；本轮下游无扇出，禁止为跑通用例而伪造扇出或空实现。
7. **输出/输入预算放大成本**：上游默认输出 `min(0.8*reserve,16384)`、输入 `0.8*window` 会显著提升摘要成本；D05 建议未配置 `summaryMaxTokens` 时保持下游 4000，需产品确认后再改默认。
8. **overflow 分类**：下游必须只把明确的 `ContextOverflow`（`prompt is too long`/400 上下文超限）归一为溢出并减半重试；401/403/529 等按错误状态透传，不得误减半（对应 TC-31 与上游错误状态组）。
9. **前缀缓存稳定性**：折叠摘要每窗 LLM 输出非确定，摘要文本变化使后续 prefix cache 失效；保留 `SUMMARY_INCREMENT_MERGE_MIN_TOKENS` 与字节稳定策略，折叠仅用于「单窗装不下」的冷路径。
10. **上游 HEAD 漂移**：本地 HEAD 为 `2c974c4c29`（非精确基线 `0ba99d7b35`），但目标提交均可达且 `git show` 已逐条复核；若后续 rebase，需重跑 `git diff --name-only` 确认测试文件未改名。
