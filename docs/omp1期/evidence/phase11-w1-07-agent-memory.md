# 第十一期 W1 轨道 07-agent-memory 实施证据

> 工作区：`D:\code\me\yuan-platform-wt11\07-agent-memory`
> 分支：`p14/07-agent-memory`；基线：`c4b832697`
> 任务来源：[67-第十一期并行搬运计划](../67-第十一期并行搬运计划.md) §4 07-agent-memory、§5
> 性质：纯核心新增；按任务边界未改 `ideChatService.ts`、`defaultSettingsCatalogCore.ts`（04）、
> `discoveredModelMetadataCore.ts`（06）、`mcp/types.ts`（03）、`agentChatSegments.ts`（02）。
> 门禁：按主控要求**未运行** pnpm / jest / tsc / eslint / build / install；测试只写不跑。

---

## 1. 提交

- 提交信息：`feat(omp): 补齐 07-agent-memory 摘要分窗与预算核心`
- 提交 sha：本文件所在提交（提交后以 `git log -1 --format=%H` 读取）
- 范围：仅本分支，未推送、未 force、未改 lock。

---

## 2. 改动文件

### 2.1 新增源码（5）

| 文件 | 职责 |
|---|---|
| `src/main/utils/aiRuntime/ide/chat/summaryWindowBudgetCore.ts` | 摘要输出/输入/最小输入/溢出预算纯函数；`packSummaryWindow` 按消息边界装箱（单窗快路径、单条超大不丢条、分隔符膨胀回退、跨窗 token 缓存） |
| `src/main/utils/aiRuntime/ide/chat/summaryFoldCore.ts` | 折叠编排 `foldSummaryWindows`：每窗预算 = 输入总预算 − 实际携带摘要；上一窗真实产出作为下一窗输入；溢出按已发送一半缩小窗口；每窗前取消守卫 |
| `src/main/utils/aiRuntime/ide/chat/splitSummaryAbortCore.ts` | 兄弟取消门 `createSplitSummaryAbortGate` 与 `runSplitSummaryPair`：首错取消兄弟、等待两路 settle 后上抛首错；调用方预取消零请求 |
| `src/main/utils/aiRuntime/ide/chat/retainedPromptsCore.ts` | 用户手写原文筛选、64K 预算裁剪（代理对安全）、文本块渲染、摘要 → 保留提示 → 归档文本 的拼接与 token 账目 |
| `src/main/utils/aiRuntime/ide/memory/memoryPreviewCore.ts` | 回溯预览按查询居中（CJK 无空格分词）、两端省略、码点安全头部截断、巩固原文保全分类 |

### 2.2 修改源码（1）

| 文件 | 改动 |
|---|---|
| `src/main/utils/aiRuntime/ide/chat/compactionAbortCore.ts` | 新增 `throwIfCompactionAborted(signal?)`：折叠每窗前检查取消，专用取消错误原样抛出，普通原因归一为 `CompactionAbortError` |

### 2.3 新增/扩展测试（6）

| 文件 | 类型 | 用例数 |
|---|---|---|
| `ide/chat/__tests__/summaryWindowBudgetCore.test.ts` | 新增 | 21 |
| `ide/chat/__tests__/summaryFoldCore.test.ts` | 新增 | 7 |
| `ide/chat/__tests__/splitSummaryAbortCore.test.ts` | 新增 | 9 |
| `ide/chat/__tests__/retainedPromptsCore.test.ts` | 新增 | 13 |
| `ide/memory/memoryPreviewCore.test.ts` | 新增 | 12 |
| `ide/chat/__tests__/compactionAbortCore.test.ts` | 扩展 | 新增 3（累计 5） |

> 新增 `it` 合计 **65** 条。测试只写未运行，等待主控统一门禁。

---

## 3. 覆盖任务

| 67 §4 条目 | 覆盖 |
|---|---|
| 1. 摘要分窗折叠 + 预算对齐（P0） | `summaryWindowBudgetCore` + `summaryFoldCore`：输出/输入预算、carried 计入、溢出减半、单窗快路径、单条超大、分隔符回退、多窗边界连续性、取消 |
| 2. split-turn 兄弟摘要取消 | `splitSummaryAbortCore`：首错取消兄弟、`allSettled` 后上抛、调用方预取消零请求、同步抛错捕获、双失败保留首错 |
| 3. `retainedPrompts` 文本回退 | `retainedPromptsCore`：用户原文筛选（排除 agent/synthetic/summary/非 user）、64K 预算裁剪、代理对安全、摘要→retained→归档 顺序与 token 账目 |
| 4. P2 记忆预览居中/原文保全 | `memoryPreviewCore`：中段命中居中、头部回退、CJK 命中、两端省略、码点安全截断、fact/verbatim/mixed 分类 |

消费 04 设置：核心以 `configuredSummaryMaxTokens` 入参接收 `compaction.summaryMaxTokens`，未在本轨注册设置；`handoffTimeoutSeconds` 不进入本轨纯核心，接线留给 01/04。

---

## 4. `ideChatService` 待接线点（本轨未改）

> 行号基于基线 `c4b832697` 的 `src/main/utils/aiRuntime/ide/chat/ideChatService.ts`；后续合并若被 01 改动请按符号定位。

1. **首次摘要** `generateHistorySummary`（`:3168`）
   - 用 `foldSummaryWindows` 替换「整段渲染 + 60K 字符头部截断」；
   - `serialize` 注入现有 `formatMessageForSummary` + `escapeSummaryBoundaryTags`（保持摘要渲染口径）；
   - `countTokens` 注入现有摘要模型口径（`tokenContext.modelId = config.modelId`）；
   - `summarize` 复用现有 `generateText` 侧请求（`:3237`），`maxOutputTokens` 改传 `resolveSummaryOutputBudget` 结果；
   - `HISTORY_SUMMARY_INPUT_MAX_CHARS`（`:2501`）降级为单条超大粘贴兜底，不再做总量截断；
   - 固定 `maxOutputTokens: 4000`（`:3242`）改为预算值；未配置 `summaryMaxTokens` 时可保持 4000 以控制成本（见风险 2）。
2. **增量摘要** `extendHistorySummary`（`:3302`）
   - `foldSummaryWindows({ initialSummary: prevSummary, ... })`；`maxOutputTokens` 同源预算；固定 4000（`:3337`）同改。
3. **调用透传** `compactHistoryForModelSend`（`:4063`）
   - 已持有 `contextWindowTokens`（`:4066`）与 `maxOutputTokens`（`:4072`）；在摘要调用处 `:4635`（首次）/`:4602`（增量）透传摘要预算对象。
4. **摘要模型窗口** `resolveIdeThreadModelRuntime`（`:19676`）
   - 可选补充 `resolveModelContextWindow(summaryConfig.modelId)` 作为摘要窗口；`summaryConfig` 来自 `:21975`。
5. **取消接线**
   - 折叠循环已内置 `throwIfCompactionAborted(signal)`；`generateHistorySummary`/`extendHistorySummary` 的 `signal` 直接透传。
   - 若 01 后续引入 split-turn 并行 history + turnPrefix 摘要：用 `runSplitSummaryPair({ history, turnPrefix, signal })` 包裹两路请求，首错自动取消兄弟并等待 settle；下游当前无该扇出，不预置空实现。
6. **retainedPrompts 接线（与 01 合并）**
   - `contextEntries/types.ts` 的 `CompactionContextEntry` 增可选 `retainedPrompts`；`chatContextCore.SnapcompactPersistPayload`（`:2598`）增可选字段；
   - `attachSnapcompactArchiveToHistory`（`:4006`）在 summary 与 textBlocks 之间注入保留块；
   - `snapcompactReaderViewCore` 预检把保留块 token 计入 `injectedTokens`；
   - 使用本轨 `collectRetainedPrompts` + `renderRetainedPromptsBlock` / `composeRetainedTextView`。
7. **P2 记忆预览（按需）**
   - 预览裁剪接 `clipRecallContentAroundQuery`；巩固阶段用 `classifyMemoryEvidenceEncoding` 决定原文/编码；头部截断用 `clipTextHeadSafely`。
   - 下游记忆为 JSON/FTS 后端，与纯预览核心无强耦合，可在不改后端的前提下接线。

---

## 5. 未完成 / 风险

1. **本轨按指令不接线**：5 个纯核心目前仅由 Jest 引用，`ideChatService` 接线由 01 合并时完成；若 01 未接线，存在「孤儿纯核心」风险，需在合并 PR 中确认消费点（见 §4）。
2. **输出预算默认值**：核心默认是 `min(0.8*reserve, 16384)`，高于下游现状固定 4000。接线时若未配置 `summaryMaxTokens`，建议保持 4000 作为未配置默认，避免摘要成本/延迟抬升；显式配置后再放宽。
3. **输入预算放大**：核心输入预算为 `0.8*窗口 − 输出`，200K 窗口可达约 143K token，远超现有 60K 字符。接线建议取 `min(HISTORY_SUMMARY_INPUT_MAX_CHARS, tokenBudget)` 或引入 `summaryInputMaxTokens` 设置。
4. **token 计量近似**：下游 `estimateTextTokens` 为 CJK 加权近似；溢出减半与最小窗口兜底可缓解，极端 CJK 仍可能触发 provider 400，需保留错误分类且只对超窗错误减半。
5. **split-turn 无同构扇出**：`runSplitSummaryPair` 为真实可用的通用实现，但下游当前无并行 history/turnPrefix 摘要；只有 01 引入扇出后才应接入，否则仅使用折叠取消守卫。
6. **retained 来源位**：`IdeChatHistoryItem` 当前无 `attribution`；`collectRetainedPrompts` 对缺省来源按 user 处理，若要精确排除代理/合成文本，01 需补显式来源位，否则可能把合成文本当用户原文保留。
7. **P2 记忆后端差异**：预览居中与原文保全为策略级纯核心，未改 `MemoryService`/FTS 查询；是否上线取决于产品优先级。
8. **未运行门禁**：按主控要求未执行 jest/typecheck/lint，测试与类型正确性待主控统一验证。

---

## 6. 测试清单（只写未运行）

- `summaryWindowBudgetCore.test.ts`：输出预算 5、输入预算 4、最小输入窗口 3、溢出预算 3、装箱 6。
- `summaryFoldCore.test.ts`：全量折叠、carried 传递、调用方初值、溢出减半、非溢出上抛、取消级联、单条超大截断。
- `splitSummaryAbortCore.test.ts`：取消门 3 + 并行执行 6。
- `retainedPromptsCore.test.ts`：预算 2、筛选 2、收集 5、渲染 2、文本线拼接 2。
- `memoryPreviewCore.test.ts`：预览 6、头部截断 2、巩固分类 4。
- `compactionAbortCore.test.ts`：新增未取消/专用错误/普通原因 3 条。
