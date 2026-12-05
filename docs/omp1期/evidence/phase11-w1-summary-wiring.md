# 第十一期 W1 摘要分窗折叠接线证据

> 工作区：`D:\code\me\yuan-platform-wt11\wiring-summary`
> 分支：`p14/wiring-summary`；基线：`7c71ba176`（dev/p14-sync 合并后）
> 性质：P0-B 接线；把 `foldSummaryWindows` 接入 `generateHistorySummary` / `extendHistorySummary` 主链路，并按 OMP 公式启用输出预算。
> 门禁：按主控要求**未运行** pnpm / jest / tsc / eslint / build / install；测试只写不跑。

---

## 1. 提交

- 首次提交：`55e8c80ba` `feat(omp): 接入摘要分窗折叠主链路`
- 复核修订提交：`fix(omp): 对齐摘要预留与摘要模型窗口`（提交后以 `git log -1 --format=%H` 读取）
- 范围：仅本分支，未推送、未 force、未改 lock。

---

## 2. 改动文件

### 2.1 修改源码（2）

| 文件 | 改动 |
|---|---|
| `src/main/utils/aiRuntime/ide/chat/ideChatService.ts` | `generateHistorySummary` / `extendHistorySummary` 接入 `foldSummaryWindows`；摘要模型窗口/输出解析；有效预留公式；单窗请求、超大单条裁剪、取消上抛与 kill switch |
| `src/main/utils/aiRuntime/ide/chat/summaryWindowBudgetCore.ts` | 新增 `resolveSummaryReserveTokens`（有效窗口 15% 与 configuredReserve 取大）；输出预算委托 `compactionSettings.resolveSummaryMaxTokens`；`clampSummaryTextToTokenBudget` 码点安全裁剪 |

### 2.2 新增源码（1）

| 文件 | 职责 |
|---|---|
| `src/main/utils/aiRuntime/ide/chat/summarySettingsResolveCore.ts` | 纯函数读取 `compaction.summaryMaxTokens` / `compaction.reserveTokens`，兼容 `agent.compaction.*` 与旧扁平键 `agent.*`；0/非法=自动 |

### 2.3 新增/扩展测试（3）

| 文件 | 类型 | 覆盖 |
|---|---|---|
| `ide/chat/__tests__/summaryFoldCore.test.ts` | 扩展 | 小历史单窗、configured=0 自动预算；原有全量折叠/携带摘要/溢出半窗/取消/超大单条 |
| `ide/chat/__tests__/summaryWindowBudgetCore.test.ts` | 扩展 | 200K/1M 有效预留、maxOutput 参与、configuredReserve、configured=0 自动、reserve<=0 兜底、超大单条裁剪与代理对安全 |
| `ide/chat/__tests__/summarySettingsResolveCore.test.ts` | 新增 | 摘要预算/预留的正式根级、agent 嵌套、旧扁平键优先级；0/缺省/非法自动 |

> 测试只写未运行，等待主控统一门禁。

---

## 3. 接线点（主控需知）

1. **首次摘要** `generateHistorySummary`：按消息边界分窗，`serializeSummaryWindow` 统一注入现有 `formatMessageForSummary` + `escapeSummaryBoundaryTags`；首窗沿用侧请求口径（缓存键 `history-summary:<model>`），续窗走增量合并 prompt 携带上一窗摘要。
2. **增量摘要** `extendHistorySummary`：`initialSummary=prevSummary`，新增对话逐窗折叠合并；`maxOutputTokens` 与首次摘要同源预算。
3. **预算透传**：`compactHistoryForModelSend` 内新增 `summaryFoldBudget`，首次 `:generate` 与增量 `:extend` 均透传；轮后投机预生成调用同样透传。
4. **预算公式**：摘要有效预留 = `max(15% 有效窗口, configuredReserve ?? 16384)`（`有效窗口 = 窗口 − min(输出上限,20k)`，委托 `computeReserveTokens`/`computeEffectiveWindowTokens`）；输出预算未配置时 `min(floor(0.8×reserve),16384)`，显式 `compaction.summaryMaxTokens` 优先并受摘要模型输出上限钳制；`0` 视为自动。
5. **摘要窗口来源**：`resolveIdeThreadModelRuntime` 与 `compactHistoryForModelSend` 均按 `summaryConfig.modelId` 解析摘要模型窗口/输出；摘要模型与主模型相同时复用主模型预算，保证零漂移。
6. **取消**：`signal` 透传折叠每窗前守卫与 `generateText`；`CompactionAbortError` / `signal.aborted` 优先上抛，不计失败连击、不产出兜底摘要。
7. **溢出**：`isContextOverflowError` 注入折叠核心，仅超窗错误触发半窗重试；非溢出错误立即停止后续窗口。
8. **超大单条**：折叠窗口不 fit 时用 `clampSummaryTextToTokenBudget` 按 token 预算裁剪，再叠加 `HISTORY_SUMMARY_INPUT_MAX_CHARS` 字符硬上限。
9. **Kill switch**：`YUAN_SUMMARY_FOLD=0|false|off|no` 回滚旧整段摘要（单窗 + 60K 字符截断 + 4000 输出）；缺省启用折叠，不新增 UI 设置。
10. **保留逻辑**：`preserveSummaryAnchors`、失败连击/半开回退、质量评审、`extraContext`、`customInstructions`、`historySummaryConsecutiveFailures` 均保留。

---

## 4. 未完成 / 风险

1. **未运行门禁**：按主控要求未执行 jest/typecheck/lint/rules:check，类型与测试通过性待主控统一验证。
2. **输入预算放大**：折叠后单窗输入预算按 `0.8×窗口−输出`，200K 窗口可达约 143K token，高于旧 60K 字符总量；已用 `HISTORY_SUMMARY_INPUT_MAX_CHARS` 作为单窗口字符兜底，但 CJK 极端场景仍可能触发 provider 400，依赖溢出半窗重试收敛。
3. **模型上限口径**：`modelMaxOutputTokens` 已改为摘要模型输出上限；`resolveIdeThreadModelRuntime` 解析失败时回退主模型输出/窗口，provider 侧仍可能因摘要模型元数据缺失而保守。
4. **多窗首窗之外的 focus**：`extraContext` / `customInstructions` 只进入首窗；续窗以已携带摘要为准，focus 通过摘要文本延续。
5. **提示缓存**：多窗时续窗使用 merge prompt，与首窗 system 不同；单窗（绝大多数）仍保持原首窗请求字节口径。
6. **轮内压缩预算解析**：轮内调用未透传 `threadId`/主模型 id，内部按摘要配置重新解析；与主模型相同时窗口/输出一致，不同时按摘要模型窗口。

---

## 5. 测试清单（只写未运行）

- `summaryFoldCore.test.ts`：小历史单窗（显式 reserve 16384 → 输出 13107）、configured=0 自动、全量折叠、carried 传递、调用方初值、溢出半窗、非溢出上抛、取消、超大单条。
- `summaryWindowBudgetCore.test.ts`：200K=27542 / 1M=147542 有效预留、maxOutput 参与、configuredReserve 取大、configured=0 自动、reserve<=0 兜底、输入/最小/溢出预算、分窗装箱、超大单条 token 裁剪与代理对安全。
- `summarySettingsResolveCore.test.ts`：摘要预算/预留的正式根级键、agent 嵌套键、旧扁平键、0/缺省/非法自动。

---

## 6. 复核修订（追加提交）

- **有效预留**：从固定 `16384` 改为 `max(15% 有效窗口, configuredReserve ?? 16384)`，委托 `computeReserveTokens(computeEffectiveWindowTokens(window, maxOutput), configuredReserve)`；200K/16K 输出 → 预留 27542、输出封顶 16384；1M/16K → 预留 147542、输出封顶 16384。
- **摘要窗口来源**：`resolveIdeThreadModelRuntime` 与 `compactHistoryForModelSend` 按 `summaryConfig.modelId` 解析摘要模型窗口/输出；同模型复用主模型预算，零漂移；发送前压缩透传已解析预算，轮内压缩缺省再解析。
- **公式去重**：`resolveSummaryOutputBudget` 改为委托 `prompt/compactionSettings.resolveSummaryMaxTokens`；`configured=0` 仍走自动公式。
- **设置读取**：新增 `compaction.reserveTokens` 兼容读取（正式根级 / agent 嵌套 / 旧扁平），未注册 UI。
- **保留**：kill switch、取消上抛、overflow 半窗、超大单条 token 裁剪、失败连击/半开回退、质量评审不变。
- **真实 blocker**：仍未运行 jest/typecheck/lint/rules:check；摘要模型元数据缺失时回退主模型窗口/输出，provider 侧可能仍出现实际 tokenizer 与本地估算偏差导致的 400，依赖 overflow 半窗收敛。
