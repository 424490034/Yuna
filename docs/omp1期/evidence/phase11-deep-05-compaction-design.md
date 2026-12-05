# 第十一期第二轮深挖 D05：压缩链 P0 实施设计（只读）

> 上游：`D:\code\oh-my-pi` @ `2c974c4c29`（19.4.1）。
> 下游：`D:\code\me\yuan-platform`，落点 `src/main/utils/aiRuntime/ide/chat/**`、`ide/session/**`、`prompt/**`。
> 性质：只读设计，不运行 pnpm/build/test，不改代码；除本文件外未写仓库文件。
> 输入证据：`phase11-01-agent-core.md`、`phase11-07-agent-memory-compact.md`、`phase11-04-provider-auth.md`。

---

## 1. 背景与对读基线

### 1.1 上游真实实现（`git show` 复核）

| 主题 | 提交 | 关键事实 |
|---|---|---|
| 690K 封顶 | `2c324a70c6` | `packages/agent/src/compaction/compaction.ts` 新增 `DEFAULT_THRESHOLD_CEILING_TOKENS = 690_000`；`resolveThresholdTokens` 仅对「未配置 percentage/fixed、且无 `baseWindowTokens`」的 reserve 默认档取 `min(promptBudget, 690K)`；`packages/coding-agent/src/session/model-compaction-threshold.ts` 的 `resolveTrigger` 把宽窗默认预览定性为 `fixed`。测试 `compaction-base-window.test.ts`：1M→690K、显式 base→850K、显式 90%→900K、800K→680K。 |
| 分窗折叠 | `21d6b30d93` | `generateSummary` 不再按假设预算一次性规划全部窗口；每窗预算 = `summaryInputBudgetTokens(model,maxTokens) - countTokens(实际携带的上一窗摘要)`；单窗整段先序列化一次（快路径），不 fit 才逐条计量切窗；溢出时 `inputBudget = carriedTokens + max(minSummaryInputTokens, floor(sentTokens/2))` 后重试；新增 `summaryMaxTokens`（`regularSummaryMaxTokens`：unset→`min(floor(0.8*reserve), MAX_SUMMARY_TOKENS=16384)`，显式值受模型 `maxTokens` 钳制）。测试：整条大消息 + 大输出预算仍单窗；窗口按「上一窗真实输出」装填；大历史跨窗折叠；provider 溢出后仍收尾到最后消息。 |
| retainedPrompts | `374ac685a4` / `a5faa71cf7` | `CompactionSummaryMessage.retainedPrompts?: TextContent[]`；`convertMessageToLlm` 顺序 `summary → retainedPrompts → blocks`；`session-context.ts` 的 `retainedUserTextBlock` 从被摘要区间 `[start,end)` 倒序取用户手写文本，`ceil(len/4)` 计 token，预算 `compaction.v2RetainedMessageBudget`（默认/上限 `V2_RETAINED_MESSAGE_TOKEN_BUDGET=64_000`），超出时按 4 字符/token 截断且不切代理对，渲染 `retained-prompts.md`；`message-transform.ts` 对 `retainedPrompts` 同步脱敏；测试覆盖帧溢出仍保留最新用户指令、文本线读者保留、预算裁剪、排除 agent/synthetic、`/skill:` 仅保留参数。 |
| 兄弟取消 | `8c97fd081e` / `0ccd515e55` | split-turn 并行 history + turnPrefix 摘要：`splitAbort` + `AbortSignal.any([signal, splitAbort.signal])`；`Promise.all(...).catch` 中先 `splitAbort.abort(error)` 再 `Promise.allSettled(requests)`，全部停止后才抛；`generateSummary` 每窗前检查 `signal.aborted`；`summarizeConversationWindow` 遇 `stopReason==="aborted"` 抛 `AbortError`。测试：失败时兄弟仍在 running 即被 abort（reason=首错），返回前已 stopped；双双成功不取消；调用方 signal 原样到达两路。 |

### 1.2 下游真实落点与预算口径（修正证据中的 200k 说法）

| 事实 | 位置/值 |
|---|---|
| 单条消息渲染上限 | `HISTORY_SUMMARY_MESSAGE_MAX_CHARS = 4000`（`ideChatService.ts:2497`） |
| 摘要输入总量上限 | `HISTORY_SUMMARY_INPUT_MAX_CHARS = 60_000` 字符（`:2500`；**不是 200k**，200k 是默认上下文窗口） |
| 摘要输出预算 | 硬编码 `maxOutputTokens: 4000`（`:3241`、`:3336`） |
| 摘要超时 | 60s（`:2503`） |
| 摘要模型 | `summaryConfig`（roleModels.summary 可覆盖，`:21970`、`:22792`） |
| 上下文窗口/输出入参 | 主模型 `contextWindowTokens` + `maxOutputTokens`（`:22793`、`:22796`）；摘要 config 自身不带窗口 |
| token 估算口径 | `tokenContext.modelId = config.modelId`（摘要模型，`:4174`），`estimateTextTokens` 共享 CJK 加权 |
| `summaryMaxTokens` | 下游缺失（`prompt/compactionSettings.ts` 未定义） |
| 现有压缩形态 | `generateHistorySummary`（首次，`:3167`）+ `extendHistorySummary`（增量合并，`:3301`）；均为单窗 + 头部截断，无折叠 |
| 压缩条目模型 | `CompactionContextEntry`（`contextEntries/types.ts:109`）与持久层 `CompactionEntry`（`sessionEntriesCore.ts:67`）均只有 `summary`，无 `retainedPrompts` |
| snapcompact 载荷 | `SnapcompactPersistPayload` 只有 `summary/preserveData/estimatedImageTokens`（`chatContextCore.ts:2598`）；发送视图 `selectSnapcompactReaderView` 无文本旁注 |
| split-turn | **下游不存在** `isSplitTurn`/`turnPrefixMessages` 摘要扇出（全仓 grep 无）；压缩方法链是顺序 `remote → snapcompact → handoff → shake → soft` |

结论：P0-07 是纯策略增量；P0-09 是首次/增量摘要主链的算法升级；P1 retainedPrompts 是 snapcompact 数据完整性增量；P1 兄弟取消在下游**无同构扇出**，只能落到「多窗折叠的取消级联」，不可新增无调用方的死代码。

---

## 2. P0-07 默认压缩阈值 690K 封顶

### 2.1 下游现状

`ide/chat/modelCompactionThresholdCore.ts`：

- 档位表 `tiny(≤32k,0.70) / small(≤128k,0.75) / standard(∞,0.85)`（`:34-38`）。
- `resolveModelCompactionThreshold`（`:108-141`）：配置命中分支优先（`:114-122`，`fixedTokens/threshold` 不受窗口默认约束）；窗口未知走 `computeCompactTokenLimit` fallback（`:124-130`）；其余 `standard` 档 `floor(effectiveWindow*0.85)`，其中 `effectiveWindow = contextWindow - min(maxOutput,20_000)`（`shared/ai/ideContextWindow.ts:91-97`）。
- 现有 1M/16k 输出结果 = `836_073`（单测 `modelCompactionThresholdCore.test.ts:67-71`）。
- 调用方：`ideChatService.ts:22705`（发送前预闸）、`:24176`（轮内 step）、`yunaCompactionTriggers.ts:82`（观测原因）。

### 2.2 精确落点

1. `modelCompactionThresholdCore.ts`：在 `MIN_MODEL_COMPACT_THRESHOLD_TOKENS` 旁新增常量；仅改 tier 分支，配置与 fallback 分支不动。
2. `ModelCompactionThreshold` 增加可选诊断位 `capped?: boolean`（加法，旧消费方零漂移）。
3. `yunaCompactionTriggers.ts` 可选：`reasons` 增加 `threshold-capped`（诊断/预览一致），非必须。

### 2.3 接口草案（无 any）

```ts
/** 默认（未显式配置）触发阈值的绝对封顶（token）：1M 级窗口不再按 85% 触发 */
export const DEFAULT_THRESHOLD_CEILING_TOKENS = 690_000;

export interface ModelCompactionThreshold {
  thresholdTokens: number;
  source: 'tier' | 'fallback' | 'config';
  tierKey: string | null;
  configKey?: string;
  /** 默认档是否被绝对封顶截断（仅诊断/预览用；config/fallback 恒 false） */
  capped?: boolean;
}
```

### 2.4 伪代码

```ts
function resolveModelCompactionThreshold(contextWindowTokens, maxOutputTokens, overrides) {
  const configEntry = resolveConfigEntry(overrides);
  if (configEntry) { /* 原样：配置命中不封顶 */ }

  if (!(contextWindowTokens > 0)) { /* 原样 fallback，不封顶 */ }

  const tier = matchWindowTier(contextWindowTokens);
  const effectiveWindow = computeEffectiveWindowTokens(contextWindowTokens, maxOutputTokens);
  const tierThreshold = Math.max(
    MIN_MODEL_COMPACT_THRESHOLD_TOKENS,
    Math.floor(effectiveWindow * tier.ratio),
  );
  const thresholdTokens = Math.min(tierThreshold, DEFAULT_THRESHOLD_CEILING_TOKENS);
  return {
    thresholdTokens,
    source: 'tier',
    tierKey: tier.key,
    ...(thresholdTokens < tierThreshold ? { capped: true } : {}),
  };
}
```

> 口径说明：上游 800K 窗口默认是 680K（其预算 = 800K−15% reserve）；下游先减输出预留再乘 0.85，800K/16k 输出 = `floor((800000-16384)*0.85)=666_073`，低于 690K 故不触发封顶。设计验收应按下游公式断言 666_073，而不是照抄 680K。

---

## 3. P0-09 摘要分窗折叠 + 预算对齐

### 3.1 上游算法要点（`21d6b30d93`）

- `regularSummaryMaxTokens(model,reserve,configured)`：unset→`min(floor(0.8*reserve),16_384)`；显式→`min(configured, model.maxTokens)`。
- `summaryInputBudgetTokens`：`max(1, floor(window*0.8) - maxTokens)`，`window` 缺省 200_000。
- `minSummaryInputTokens`：`min(16_384, max(1_024, floor(window/8)))`。
- 单窗快路径：`start===0 && inputBudget===catalogBudget` 时先整段序列化 + `checkTokenBudget`，fit 直接一窗返回。
- 非快路径：逐条 `countTokens` 累加切窗，再因分隔符膨胀 `end--` 回退到真正 fit 的消息边界。
- 折叠循环：`budget = max(1, inputBudget - carriedTokens)`；上一窗**真实产出**摘要作为下一窗输入；溢出时 `inputBudget = carriedTokens + max(minTokens, floor(sent/2))` 重试；`signal.aborted` 每窗前检查。
- `summaryMaxTokens` 也可由 `compact()` 的 options 覆盖 settings（`options.summaryMaxTokens ?? settings.summaryMaxTokens`）。

### 3.2 下游现状与接线缺口

- 首次摘要 `generateHistorySummary`：整段渲染后超 60k 字符直接头部截断；`maxOutputTokens` 固定 4000；无 carried summary。
- 增量合并 `extendHistorySummary`：`prevSummary` 拼进 prompt，但输入仍 60k 字符截断，且**未把 prevSummary 的 token 计入输入预算**。
- `compactHistoryForModelSend` 已持有 `contextWindowTokens`（主模型）与 `maxOutputTokens`，但未传给摘要函数；`summaryConfig` 只决定摘要模型/鉴权。
- 需要新增设置 `compaction.summaryMaxTokens`（`ide/settings/defaultSettingsCatalogCore.ts`，与 D04 TC-04-03 协同）与 `compaction.v2RetainedMessageBudget`（P1 用）。

### 3.3 精确落点

1. 新增纯核心 `src/main/utils/aiRuntime/ide/chat/summaryWindowBudgetCore.ts`。
2. `ideChatService.ts`：
   - `generateHistorySummary`（`:3167-3295`）改为折叠循环；入参增加摘要模型窗口/输出上限。
   - `extendHistorySummary`（`:3301-3364`）复用同一核心，carried = `prevSummary`。
   - 常量 `:2496-2503`：保留 `HISTORY_SUMMARY_MESSAGE_MAX_CHARS`（单条渲染上限）与 `HISTORY_SUMMARY_TIMEOUT_MS`；`HISTORY_SUMMARY_INPUT_MAX_CHARS` 降级为「单条超大粘贴兜底」，不再做总量截断。
   - `compactHistoryForModelSend` 入参（`:4062-4108`）增加摘要预算对象；调用摘要处（`:4634`）透传。
   - `resolveIdeThreadModelRuntime`（`:19675`）可选补充摘要模型窗口（`resolveModelContextWindow(summaryConfig.modelId)`）。
3. 设置目录 `defaultSettingsCatalogCore.ts` 新增 `compaction.summaryMaxTokens`（number，unset）。

### 3.4 接口草案（无 any，纯函数）

```ts
/** 摘要窗口模型上下文缺失时的兜底窗口（与上游一致） */
export const DEFAULT_SUMMARY_INPUT_WINDOW_TOKENS = 200_000;
/** 溢出重试的最小窗口 */
export const MIN_SUMMARY_INPUT_TOKENS = 16_384;
/** 摘要输出硬上限（镜像 reserve 缺省） */
export const MAX_SUMMARY_TOKENS = 16_384;

export interface SummaryBudgetSettings {
  /** 摘要模型上下文窗口（<=0 时用 DEFAULT_SUMMARY_INPUT_WINDOW_TOKENS） */
  contextWindowTokens: number;
  /** 有效预留（max(15%窗口, configuredReserve ?? 16384)） */
  reserveTokens: number;
  /** 设置/调用显式 summaryMaxTokens（未设置传 undefined） */
  configuredSummaryMaxTokens?: number;
  /** 摘要模型输出硬上限（model.maxTokens） */
  modelMaxOutputTokens?: number;
}

export interface SummaryOutputBudget {
  /** 本摘要请求输出 token 预算 */
  maxTokens: number;
  /** 预算来源 */
  source: 'default' | 'configured';
}

/** 解析摘要输出预算：unset → min(0.8*reserve, 16384)；显式值受模型输出上限钳制 */
export function resolveSummaryOutputBudget(settings: SummaryBudgetSettings): SummaryOutputBudget;

/** 解析摘要输入总预算（对话 + carried summary 合计）：max(1, floor(window*0.8) - outputTokens) */
export function resolveSummaryInputBudget(contextWindowTokens: number, outputTokens: number): number;

/** 溢出后新的输入预算：carried + max(min, floor(sent/2)) */
export function resolveOverflowInputBudget(input: {
  carriedTokens: number;
  sentTokens: number;
  minInputTokens: number;
}): number;

export interface PackSummaryWindowInput<T> {
  /** 全量消息（不被修改） */
  items: readonly T[];
  /** 本窗起点（已消费条数） */
  start: number;
  /** 本窗预算 = inputBudget - carriedTokens */
  budgetTokens: number;
  /** 序列化（调用方注入，保持摘要渲染口径唯一） */
  serialize: (items: readonly T[]) => string;
  /** token 计量（调用方注入，摘要模型口径） */
  countTokens: (text: string) => number;
  /** 逐条 token 缓存（折叠循环跨窗复用；缺省现算） */
  itemTokens?: readonly number[];
  /** 单窗快路径：先整段序列化一次，fit 即返回（仅首窗且预算未被压缩时置 true） */
  fastPath?: boolean;
}

export interface PackedSummaryWindow<T> {
  items: T[];
  start: number;
  end: number;
  text: string;
  tokens: number;
  fits: boolean;
  /** 回传更新后的逐条 token 缓存 */
  itemTokens: number[];
}

/** 规划下一个摘要窗口：按消息边界切分，分隔符膨胀时回退到真正 fit 的结尾 */
export function packSummaryWindow<T>(input: PackSummaryWindowInput<T>): PackedSummaryWindow<T>;
```

### 3.5 伪代码（`generateHistorySummary` 新主链）

```ts
async function generateHistorySummary(config, history, signal, extraContext, customInstructions, budget) {
  if (history.length === 0) return null;                 // 原短路保留

  const output = resolveSummaryOutputBudget(budget);
  const catalogBudget = resolveSummaryInputBudget(budget.contextWindowTokens, output.maxTokens);
  let inputBudget = catalogBudget;
  let carried = "";                                      // 首次无 carried
  let start = 0;
  let itemTokens: number[] | undefined;

  do {
    throwIfCompactionAborted(signal);                    // 0ccd 语义：每窗前检查
    const carriedTokens = carried ? countTokens(escapeSummaryBoundaryTags(carried)) : 0;
    const budgetTokens = Math.max(1, inputBudget - carriedTokens);
    const win = packSummaryWindow({
      items: history, start, budgetTokens,
      serialize: renderSummaryConversation, countTokens, itemTokens,
      fastPath: start === 0 && inputBudget === catalogBudget,
    });
    itemTokens = win.itemTokens;

    try {
      const text = win.fits ? win.text : clampSingleOversized(win.text, budgetTokens, win.tokens);
      carried = await requestSummary(text, escapeSummaryBoundaryTags(carried), /*maxTokens*/output.maxTokens, signal, ...);
    } catch (error) {
      if (!isContextOverflow(error)) throw error;
      const sent = Math.min(budgetTokens, win.tokens);
      if (sent <= minSummaryInputTokens(budget.contextWindowTokens)) throw error;
      inputBudget = resolveOverflowInputBudget({ carriedTokens, sentTokens: sent, minInputTokens });
      continue;                                          // 同一 start 重切更小窗
    }
    start = win.end;
  } while (start < history.length);

  return { text: preserveSummaryAnchors(carried, history), isFallback: false };
}
```

`extendHistorySummary` 用 `carried = prevSummary` 初始化，`history = increment`，输出预算同源；其余一致。单条超大消息只在 `end <= start + 1` 时用 `clampConversationToBudget` 截断（保留现有字符兜底）。

---

## 4. P1 retainedPrompts 与取消语义

### 4.1 上游实现

- `retainedUserTextBlock(path,start,end,maxTokens=V2_RETAINED_MESSAGE_TOKEN_BUDGET)`：从 `end-1` 向 `start` 倒序；`userWrittenText` 只收用户手写（排除 agent/synthetic/自定义非用户/摘要）；`ceil(text.length/4)`；预算不足时 `cut=remaining*4`，不切 UTF-16 代理对；`truncated` 时模板追加预算告警；最终 `reverse()` 为最旧在前。
- 预算 clamp：`min(64_000, max(1, floor(value)))`。
- 字段次序：summary → retainedPrompts → blocks；文本读者只换 archive，保留该字段；脱敏同步该字段；token 计量把 retainedPrompts 计入 `compactionSummary`。

### 4.2 下游现状与差异

- `CompactionContextEntry`/`CompactionEntry` 无字段；`SnapcompactPersistPayload` 无字段；`snapcompactReaderViewCore` 无旁注。
- snapcompact 发送视图 `attachSnapcompactArchiveToHistory`（`:4005-4060`）当前 `mergedText = summary + textBlocks`，无法区分用户原文。
- `IdeChatHistoryItem`（`:18563-18595`）只有 `role/content/meta`，**没有 attribution/synthetic**；`SessionStoreMessage.meta` 是 `unknown`。要精确排除 agent/synthetic 必须补一个显式来源位（见冲突/风险）。
- 下游没有 split-turn；`compactionAbortCore.ts` 只有 `CompactionAbortError/isCompactionAbort`，未参与摘要折叠。

### 4.3 精确落点

1. 新增纯核心 `src/main/utils/aiRuntime/ide/chat/retainedPromptsCore.ts`（候选筛选 + 预算裁剪 + 渲染）。
2. `contextEntries/types.ts:109-137`：`CompactionContextEntry` 增 `retainedPrompts?: SessionTextBlock[]`。
3. `ide/session/sessionEntriesCore.ts:67-94`：`CompactionEntry` 增同名可选字段。
4. `contextEntries/applyCompaction.ts:129-156`：入参/产物透传。
5. `contextEntries/buildContext.ts:112-128`：`foldByCompaction` 在摘要与 kept 之间投影 retained 文本项（`summary:true` 防再次被遮蔽）。
6. `ide/chat/chatContextCore.ts`：`SnapcompactPersistPayload`（`:2598`）增 `retainedPrompts?: string[]`；`buildSnapcompactPersistPayload`（`:2630`）增参；`normalizeCompactStatePersistEntry`（`:2721`）校验并向后兼容。
7. `ideChatService.ts`：`SnapcompactThreadState`（`:3932`）增 `retainedPrompts`；snapcompact 分支（`:4452`）从 `compactionHistory` 计算；`attachSnapcompactArchiveToHistory`（`:4005`）在 summary 与 textBlocks 之间注入；重启回填（`:4191`）恢复；`compactionPersistCore.ts` 如需落 JSONL 再补 `retainedPrompts`（可选，推荐仅快照/线程状态）。
8. `snapcompactReaderViewCore.ts`：`SnapcompactReaderViewInput/Result/Preflight` 增 `retainedPrompts?: string[]`，旁注 token 计入 `injectedTokens`，且文本线/图像线都保留。
9. `compactionAbortCore.ts`：新增 `throwIfCompactionAborted(signal)`（折叠每窗前调用）。

### 4.4 接口草案（无 any）

```ts
/** 保留提示候选（调用方从被摘要区间投影） */
export interface RetainedPromptCandidate {
  role: 'user' | 'assistant' | 'tool' | 'system';
  content: string;
  /** 来源：user=用户手写；agent=代理发送；synthetic=系统合成；缺省按 user（旧数据） */
  attribution?: 'user' | 'agent' | 'synthetic';
  /** 系统合成标记（与 attribution 二选一或并用） */
  synthetic?: boolean;
  /** 摘要/压缩回注项（必须排除） */
  isSummary?: boolean;
}

export interface RetainedPromptsBudget {
  /** token 预算（缺省 64_000，上限 64_000） */
  budgetTokens?: number;
  /** token 计量（缺省 ceil(chars/4)） */
  countTokens?: (text: string) => number;
}

export interface RetainedPromptsResult {
  /** 用户原文，最旧在前 */
  prompts: string[];
  /** 是否发生预算截断（首个提示可能被截短/更旧被丢弃） */
  truncated: boolean;
  /** 实际占用 token */
  usedTokens: number;
}

/** 从被摘要区间倒序保留用户手写原文，按预算裁剪（不切 UTF-16 代理对） */
export function collectRetainedPrompts(
  items: readonly RetainedPromptCandidate[],
  budget?: RetainedPromptsBudget,
): RetainedPromptsResult;

/** 渲染为独立文本块（含「这些是用户早前指令」与预算告警） */
export function renderRetainedPromptsBlock(result: RetainedPromptsResult): string;

/** 是否用户手写（排除 agent/synthetic/summary/tool/assistant） */
export function isUserWrittenPrompt(item: RetainedPromptCandidate): boolean;
```

### 4.5 取消语义（8c97fd081e / 0ccd515e55）

- 下游无 split-turn 并行摘要，**不得**新增无调用方的 `runSummaryPair`（违反「严禁占位/孤儿功能」）。
- 可落地的等价语义只有折叠取消级联：
  - 每窗前 `throwIfCompactionAborted(signal)`；摘要响应 `stopReason === 'aborted'` 归一为 `CompactionAbortError`。
  - 任一窗失败（含非溢出）立即停止后续窗口，不再发起新请求；保留首错向上抛。
  - 调用方 `AbortSignal` 的 `reason` 必须原样透传（`AbortSignal.any` 已用于 `generateText` 超时，可追加）。
- 若 D04 后续引入 split-turn fan-out，再复用同一「首错 abort 兄弟 + allSettled 后抛」模式，不在本轮预置空实现。

### 4.6 伪代码（retained 计算）

```ts
function collectRetainedPrompts(items, budget) {
  const cap = clampRetainedBudget(budget?.budgetTokens);     // min(64000, max(1, floor))
  const count = budget?.countTokens ?? ((t) => Math.ceil(t.length / 4));
  let remaining = cap, truncated = false;
  const kept: string[] = [];
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (!isUserWrittenPrompt(items[i])) continue;
    const text = items[i].content.trim();
    if (!text) continue;
    if (remaining <= 0) { truncated = true; break; }
    const tokens = count(text);
    if (tokens <= remaining) { kept.push(text); remaining -= tokens; continue; }
    const cut = Math.max(1, remaining * 4);
    const unit = text.charCodeAt(cut - 1);
    kept.push(text.slice(0, unit >= 0xd800 && unit <= 0xdbff ? cut - 1 : cut));
    remaining = 0; truncated = true;
  }
  return { prompts: kept.reverse(), truncated, usedTokens: cap - remaining };
}
```

---

## 5. 接口与接线汇总

| 模块 | 新增/改动 | 说明 |
|---|---|---|
| `modelCompactionThresholdCore.ts` | `DEFAULT_THRESHOLD_CEILING_TOKENS`、`capped?` | 仅 tier 分支封顶 |
| `summaryWindowBudgetCore.ts`（新） | `resolveSummaryOutputBudget/resolveSummaryInputBudget/resolveOverflowInputBudget/packSummaryWindow` | 纯函数；序列化与计量注入 |
| `ideChatService.ts` | 首次/增量摘要改折叠；摘要预算参数；snapcompact retained 计算/注入/回填 | 主链唯一改动点 |
| `defaultSettingsCatalogCore.ts` | `compaction.summaryMaxTokens`、`compaction.v2RetainedMessageBudget` | 与 D04 设置卡协同 |
| `retainedPromptsCore.ts`（新） | `collectRetainedPrompts/renderRetainedPromptsBlock/isUserWrittenPrompt` | 纯函数；默认 64K |
| `contextEntries/types.ts`、`sessionEntriesCore.ts`、`applyCompaction.ts`、`buildContext.ts` | 可选 `retainedPrompts` 字段与投影 | 旧数据零漂移 |
| `chatContextCore.ts` | `SnapcompactPersistPayload.retainedPrompts` + 校验 | 体积门禁沿用 2MB |
| `snapcompactReaderViewCore.ts` | `retainedPrompts` 透传 + token 账目 | 文本线/图像线都保留 |
| `compactionAbortCore.ts` | `throwIfCompactionAborted` | 折叠每窗检查 |

约束：所有新增字段可选；所有新函数无 `any`；纯核心不感知 SDK/IO；注释为中文且无溯源词。

---

## 6. TDD 用例（建议 ≥36 条）

### 6.1 P0-07 `modelCompactionThresholdCore`（6 条）

1. 1M 窗口 / 输出 16_384 → `690_000`，`source==='tier'`、`tierKey==='standard'`、`capped===true`。
2. 1M 窗口 / 输出 20_000 → 仍 `690_000`（effective 980k×0.85 > 690k）。
3. 800K 窗口 / 输出 16_384 → `666_073`，`capped` 缺省（下游公式，低于封顶）。
4. 200K 窗口 / 输出 16_384 → `156_073` 回归不变。
5. 显式 `fixedTokens: 900_000`（1M 窗口）→ `900_000`，`source==='config'`，不封顶。
6. 显式 `threshold: 1_000_000`（基础窗口）→ `836_073`，`source==='config'`，不封顶；窗口未知 fallback 分支回归不变。

> 「显式百分比」：下游 `thresholdPercent` 只存在于未接线的 `prompt/compactionSettings.ts`，本核心无百分比入参；若 D04 后续接线，需新增 `thresholdPercent` 分支并断言 `min(99,..)` 与不封顶。本轮不伪造百分比用例。

### 6.2 P0-09 `summaryWindowBudgetCore`（16 条）

1. `resolveSummaryOutputBudget`：unset + reserve 16384 → `min(13107,16384)=13107`。
2. reserve 30000 → `16384`（MAX 封顶）。
3. 显式 `summaryMaxTokens: 32768` + 模型 `maxTokens: 20000` → `20000`。
4. 显式 `summaryMaxTokens: 8192` → `8192`，`source==='configured'`。
5. 非法（0/NaN/负）→ 回落默认。
6. `resolveSummaryInputBudget(200000,16384)` → `143616`。
7. 窗口未知（0）→ 按 200k 兜底。
8. 输出 ≥ 0.8 窗口 → 下限 `1`。
9. `resolveOverflowInputBudget`：carried 1000、sent 100000、min 16384 → `1000+50000`。
10. sent 小于 min → 取 min。
11. `packSummaryWindow` 单窗快路径：整段 fit 时只序列化一次、`fits===true`、`end===items.length`。
12. 单条超大消息（`items.length===1`）→ 返回 `fits=false` 且不丢条（交由上层 clamp）。
13. 多消息超预算 → 在消息边界切窗，`end` 连续不重叠。
14. 分隔符膨胀 → 循环 `end--` 至 fit，不丢尾部到下一窗。
15. `itemTokens` 缓存跨窗复用：二次调用不重复计量同条。
16. 折叠集成（`ideChatService`）：12 条大历史全部被覆盖（首窗含 turn0、末窗含 turn11），失败窗口后不再发新请求。

### 6.3 P1 retainedPrompts（10 条）

1. 默认预算 64_000；配置 100_000 → clamp 64_000。
2. 倒序取最新；超预算丢最旧并 `truncated===true`。
3. 截断发生在代理对中间时回退 1 码元，不产生半代理。
4. 排除 `attribution==='agent'`、`synthetic===true`、`isSummary===true`、assistant/tool/system。
5. `/skill:` 仅保留标题/参数，不保留展开正文（按下游 skill 标记判定）。
6. `renderRetainedPromptsBlock` 含「用户早前指令」声明；truncated 时含预算告警。
7. 摘要消息 token 计量包含 retained（`collect + render` 后的 token 差 ≥ 原文 0.9 倍）。
8. `SnapcompactPersistPayload` 往返：字段缺失旧数据零漂移；非法字段整体丢弃；超 2MB 丢弃并标记。
9. `selectSnapcompactReaderView`：视觉线/文本线都保留 `retainedPrompts`，`injectedTokens` 计入，`readable` 成立。
10. `attachSnapcompactArchiveToHistory` 拼接顺序 = summary → retained → archive 文本边缘；文本读者换 archive 后 retained 仍在。

### 6.4 取消（4 条）

1. 调用方 `signal` 已 abort → 首窗前抛 `CompactionAbortError`，零请求。
2. 摘要返回 `stopReason==='aborted'` → 归一为 `CompactionAbortError`，不再开下一窗。
3. 第 N 窗非溢出失败 → 不发起第 N+1 窗请求，首错原样上抛。
4. 溢出减半后 `reason`/`signal.reason` 透传，兄弟语义（若未来 split-turn）保持首错为 reason。

### 6.5 测试落点

- `modelCompactionThresholdCore.test.ts` 扩 6 条。
- 新增 `__tests__/summaryWindowBudgetCore.test.ts`（纯核心 15 条）。
- 新增 `__tests__/retainedPromptsCore.test.ts`（纯核心 8 条）。
- `snapcompactReaderViewCore.test.ts` / `chatContextCore.test.ts` 扩 retained 2 条。
- `ideChatService` 摘要折叠集成 1 条（可在现有压缩集成测试文件内）。
- `compactionAbortCore.test.ts` 扩 4 条。

---

## 7. 与 D04 / D07 轨道的冲突与合并建议

| 冲突 | 轨道 | 合并建议 |
|---|---|---|
| 690K 同题双登记 | D04 TC-04-01 vs D07 卡3 vs 本设计 | 文件所有权归 D05：`modelCompactionThresholdCore.ts` 纯核心 + 6 条单测；D04 只负责 `/models` 预览/设置文案与 `resolveTrigger` 等价展示；D07 不重复建卡。 |
| `summaryMaxTokens` 设置 | D04 TC-04-03 vs D07 卡1 | 设置注册（`defaultSettingsCatalogCore.ts`）归 D04；读取/消费与折叠核心归 D05/D07；字段名统一 `compaction.summaryMaxTokens`。 |
| 摘要折叠实现 | D07 卡1 vs 本设计 | 本文件是 D07 卡1 的可实施细化；实施只在一个 PR 落地，避免双改 `ideChatService.generateHistorySummary`。 |
| retainedPrompts schema | D07 卡5 vs 01 轨 B-4/B-5 | `contextEntries/types.ts`、`sessionEntriesCore.ts`、`buildContext.ts` 由同一 PR 认领；上下文笔记（B-5）也改 `buildContext`，需先对齐投影顺序（摘要 → retained → 笔记 → kept）。 |
| native 压缩回退/可读性 | D04 B-1/B-2 | 本设计不改 `nativeCompaction/*` 方法序；`summaryMaxTokens` 只影响本地摘要，native 输出预算保持 provider 默认。 |
| 取消语义 | D04 原生压缩 vs 本次 | `compactionAbortCore` 加纯守卫即可；原生压缩已有 `signal` 处理，不改其控制器。 |

推荐落地顺序：① 690K 纯核心 + 单测；② 设置注册（D04）；③ `summaryWindowBudgetCore` + 首次/增量接线；④ `retainedPromptsCore` + schema/持久化；⑤ 折叠取消守卫。每步独立可回滚。

---

## 8. 风险与开放决策

1. **输出预算从 4000 → 默认 16384**：上游默认 `min(0.8*reserve,16384)` 会在 200K+ 窗口普遍给到 16K 输出，成本/延迟显著上升，且会改变压缩卡内容长度。建议：`summaryMaxTokens` 未设置时先保持下游 4000（兼容），设置显式值后才放宽；或在灰度开关下切换上游默认。**需产品确认**。
2. **输入预算从 60K 字符 → 0.8×窗口 token**：200K 窗口单窗可到 ~143K token（约 57 万字符），远超现有 60K 字符，单次摘要成本上升；折叠虽减少窗口数，但首次摘要仍可能一次吃满。建议保留 `HISTORY_SUMMARY_INPUT_MAX_CHARS` 作为硬上限（两者取小），或引入 `compaction.summaryInputMaxTokens` 设置。
3. **token 计量口径**：下游无 native tokenizer，`estimateTextTokens` 为 CJK 加权近似；0.8 折扣 + 溢出减半可兜底，但极端 CJK 仍可能 400。需在摘要调用处保留 provider 错误分类并断言 `ContextOverflow` 才减半。
4. **retained 来源位缺失**：`IdeChatHistoryItem` 无 attribution，仅靠 `role==='user'` 会把 async 结果/摘要回注误当用户原文。必须补 `attribution?: 'user'|'agent'|'synthetic'`（或复用 `meta` 显式字段），否则 P1 不可上线。
5. **retained 重复**：上游明确文本边缘与 retained 可能重复；下游若同时注入 textBlocks 与 retained，需接受重复或按区间去重（建议先接受，与上游一致）。
6. **持久化/回滚**：`SnapcompactPersistPayload` 新增字段是加法；旧版本读到未知字段应忽略。JSONL 若加 `retainedPrompts`，回滚旧版本需能丢弃未知字段（当前 `normalize` 是白名单式，需确认不整体拒绝）。
7. **prefix cache 稳定性**：折叠摘要每窗 LLM 输出非确定，摘要文本变化会使后续前缀缓存失效；现有 `SUMMARY_INCREMENT_MERGE_MIN_TOKENS=2000` 与字节稳定优先策略需保留，折叠仅用于「单窗装不下」的冷路径。
8. **split-turn 缺口**：下游当前无 split-turn；本设计只落折叠取消级联。若 D04 后续引入，需要重新评估「兄弟取消 + allSettled」与 `AbortSignal.any` 的接线，不能沿用空实现。
9. **预览一致性**：690K 封顶后 `/models` 展示、`yunaCompactionTriggers` 的 `reasons`、UI 计量条必须同源；否则用户看到的触发点与实际不一致（D04 责任）。
