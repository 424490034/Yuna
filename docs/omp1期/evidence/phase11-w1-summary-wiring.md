# 第十一期 W1 摘要分窗折叠接线证据

> 工作区：`D:\code\me\yuan-platform-wt11\wiring-summary`
> 分支：`p14/wiring-summary`；基线：`7c71ba176`（dev/p14-sync 合并后）
> 性质：P0-B 接线；把 `foldSummaryWindows` 接入 `generateHistorySummary` / `extendHistorySummary` 主链路，并按 OMP 公式启用输出预算。
> 门禁：按主控要求**未运行** pnpm / jest / tsc / eslint / build / install；测试只写不跑。

---

## 1. 提交

- 提交信息：`feat(omp): 接入摘要分窗折叠主链路`
- 提交 sha：提交后以 `git log -1 --format=%H` 读取（本文件与源码同一提交）
- 范围：仅本分支，未推送、未 force、未改 lock。

---

## 2. 改动文件

### 2.1 修改源码（2）

| 文件 | 改动 |
|---|---|
| `src/main/utils/aiRuntime/ide/chat/ideChatService.ts` | `generateHistorySummary` / `extendHistorySummary` 接入 `foldSummaryWindows`；新增折叠预算解析、单窗请求、超大单条裁剪、取消上抛与 kill switch |
| `src/main/utils/aiRuntime/ide/chat/summaryWindowBudgetCore.ts` | `reserveTokens<=0` 回落缺省预留 16384（输出 13107）；新增 `clampSummaryTextToTokenBudget` 码点安全裁剪 |

### 2.2 新增源码（1）

| 文件 | 职责 |
|---|---|
| `src/main/utils/aiRuntime/ide/chat/summarySettingsResolveCore.ts` | 纯函数读取 `compaction.summaryMaxTokens`，兼容 `agent.compaction.summaryMaxTokens` 与旧扁平键 `agent.summaryMaxTokens`；0/非法=自动 |

### 2.3 新增/扩展测试（3）

| 文件 | 类型 | 覆盖 |
|---|---|---|
| `ide/chat/__tests__/summaryFoldCore.test.ts` | 扩展 | 小历史单窗、configured=0 自动预算；原有全量折叠/携带摘要/溢出半窗/取消/超大单条 |
| `ide/chat/__tests__/summaryWindowBudgetCore.test.ts` | 扩展 | reserve<=0 推导 13107；超大单条 token 裁剪、提示放不下退化、代理对安全 |
| `ide/chat/__tests__/summarySettingsResolveCore.test.ts` | 新增 | 正式根级/agent 嵌套/旧扁平键优先级、0/缺省/非法自动、向下取整 |

> 测试只写未运行，等待主控统一门禁。

---

## 3. 接线点（主控需知）

1. **首次摘要** `generateHistorySummary`：按消息边界分窗，`serializeSummaryWindow` 统一注入现有 `formatMessageForSummary` + `escapeSummaryBoundaryTags`；首窗沿用侧请求口径（缓存键 `history-summary:<model>`），续窗走增量合并 prompt 携带上一窗摘要。
2. **增量摘要** `extendHistorySummary`：`initialSummary=prevSummary`，新增对话逐窗折叠合并；`maxOutputTokens` 与首次摘要同源预算。
3. **预算透传**：`compactHistoryForModelSend` 内新增 `summaryFoldBudget`，首次 `:generate` 与增量 `:extend` 均透传；轮后投机预生成调用同样透传。
4. **预算公式**：未配置 `min(floor(0.8×reserve),16384)`，`reserve` 缺省 16384（=13107）；显式 `compaction.summaryMaxTokens` 优先并受模型输出上限钳制；`0` 视为自动。
5. **取消**：`signal` 透传折叠每窗前守卫与 `generateText`；`CompactionAbortError` / `signal.aborted` 优先上抛，不计失败连击、不产出兜底摘要。
6. **溢出**：`isContextOverflowError` 注入折叠核心，仅超窗错误触发半窗重试；非溢出错误立即停止后续窗口。
7. **超大单条**：折叠窗口不 fit 时用 `clampSummaryTextToTokenBudget` 按 token 预算裁剪，再叠加 `HISTORY_SUMMARY_INPUT_MAX_CHARS` 字符硬上限。
8. **Kill switch**：`YUAN_SUMMARY_FOLD=0|false|off|no` 回滚旧整段摘要（单窗 + 60K 字符截断 + 4000 输出）；缺省启用折叠，不新增 UI 设置。
9. **保留逻辑**：`preserveSummaryAnchors`、失败连击/半开回退、质量评审、`extraContext`、`customInstructions`、`historySummaryConsecutiveFailures` 均保留。

---

## 4. 未完成 / 风险

1. **未运行门禁**：按主控要求未执行 jest/typecheck/lint/rules:check，类型与测试通过性待主控统一验证。
2. **输入预算放大**：折叠后单窗输入预算按 `0.8×窗口−输出`，200K 窗口可达约 143K token，高于旧 60K 字符总量；已用 `HISTORY_SUMMARY_INPUT_MAX_CHARS` 作为单窗口字符兜底，但 CJK 极端场景仍可能触发 provider 400，依赖溢出半窗重试收敛。
3. **模型上限口径**：`modelMaxOutputTokens` 取主链路 `maxOutputTokens`（compaction 入参），非摘要角色模型自身上限；若摘要角色模型输出上限更小，provider 侧可能拒绝。后续可在 `resolveIdeThreadModelRuntime` 补摘要模型窗口/输出元数据。
4. **多窗首窗之外的 focus**：`extraContext` / `customInstructions` 只进入首窗；续窗以已携带摘要为准，focus 通过摘要文本延续。
5. **提示缓存**：多窗时续窗使用 merge prompt，与首窗 system 不同；单窗（绝大多数）仍保持原首窗请求字节口径。

---

## 5. 测试清单（只写未运行）

- `summaryFoldCore.test.ts`：小历史单窗（输出 13107）、configured=0 自动、全量折叠、carried 传递、调用方初值、溢出半窗、非溢出上抛、取消、超大单条。
- `summaryWindowBudgetCore.test.ts`：输出预算（含 reserve<=0）、输入/最小/溢出预算、分窗装箱、超大单条 token 裁剪与代理对安全。
- `summarySettingsResolveCore.test.ts`：正式根级键、agent 嵌套键、旧扁平键、0/缺省/非法自动、向下取整。
