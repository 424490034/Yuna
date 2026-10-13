# 第二期 AI 运行时优化项 · 接线推进台账

> 本文件跟踪「接线」阶段：把第二期清单里已落核心、但尚未接入业务链路的模块逐项接上。
> 核心搬运阶段见 [`omp-optimization-round2.md`](./omp-optimization-round2.md)。
> 每项独立验证（`typecheck` + 相关 `jest`）、独立提交；全程不得使生产环境 yuna 崩溃。

## 一、判定口径

「已接线」= 该模块的导出符号在本仓库中存在**业务侧**引用（非自身、非自身单测）。
「孤儿」= 全仓引用命中为 0，即模块已搬运但没有任何业务代码使用。

孤儿模块清单（本轮初始 8 个）：

| 模块 | 路径 |
| --- | --- |
| `imageTokensCore` | `src/main/utils/aiRuntime/core/imageTokensCore.ts` |
| `outputBudgetCore` | `src/main/utils/aiRuntime/core/outputBudgetCore.ts` |
| `sentToolDefinitionsCore` | `src/main/utils/aiRuntime/core/sentToolDefinitionsCore.ts` |
| `replayPolicyCore` | `src/main/utils/aiRuntime/core/replayPolicyCore.ts` |
| `deterministicIdCore` | `src/main/utils/aiRuntime/core/deterministicIdCore.ts` |
| `usageRollupCore` | `src/main/utils/aiRuntime/ide/stats/usageRollupCore.ts` |
| `liveVersionThrottle` | `src/main/utils/aiRuntime/ide/stats/liveVersionThrottle.ts` |
| `activityTail` | `src/main/utils/aiRuntime/observability/activityTail.ts` |

## 二、逐项台账

| # | 模块 | 接入点 | 口径 | 风险 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 1 | `outputBudgetCore` | `AiRuntimeCore` 流式/非流式两处 `createAgent` 前 | prompt + max_tokens 超上下文窗口时下调 max_tokens，下限 1024；未超窗不变；无窗口事实时原样返回 | 低（仅超窗时下调，失败回退原值） | ✅ 已完成 |
| 2 | `sentToolDefinitionsCore` | — | 跨轮记账已声明工具定义，护前缀缓存 | **前提不成立**（SDK 的 activeTools 为过滤声明） | ⛔ 不适用 |
| 3 | `replayPolicyCore` | — | 剔除 provider 明确拒绝的助手消息 | **不适用**（yuna 无 refusal 数据源；失败轮兜底语义相反） | ⛔ 不适用 |
| 4 | `usageRollupCore` | — | 用量指标计算（缓存命中率等） | **不适用**（无同口径重复实现；事件缺字段，六项指标仅 `cacheRate` 可算，接入等于新增功能） | ⛔ 不适用 |
| 5 | `liveVersionThrottle` | `usageStatsService` 写入 → IPC 广播 → 设置页用量面板 | 用量版本递增节流 + 订阅重取 | 中（跨进程契约新增；preload 订阅委托 mock，免改超大文件） | ✅ 已完成 |
| 6 | `deterministicIdCore` | — | 由内容派生稳定 id | **无场景**（全仓无 blob 存储/稳定 id 需求） | ⛔ 不适用 |
| 7 | `activityTail` | — | jsonl 增量 tail | **无场景**（yuna transcript 为 .md，非 jsonl） | ⛔ 不适用 |

> 已完成：`imageTokensCore` 已接入 `core/contextCompressor.ts` 的图片计价
> （顺带修复原分支读 `url` 字段不可达、图片 token 一直未计入的缺陷）。
>
> **收口（2026-10-12）**：8 项全部定性完毕，无遗留孤儿模块 ——
> ✅ 已接线 3：`imageTokensCore` / `outputBudgetCore` / `liveVersionThrottle`；
> ⛔ 不适用 5：`sentToolDefinitionsCore` / `replayPolicyCore` / `usageRollupCore` /
> `deterministicIdCore` / `activityTail`（各自附源码级依据，见下）。

## 三、逐项设计与验收标准

### 1. outputBudgetCore

- **接入位置**：`AiRuntimeCore.streamChat` 内，`buildMessages` 产出 `messages` 之后、`createAgent` 之前。
- **装配层**：新增 `core/outputBudgetWiring.ts`（纯函数 + 单测），把 yuna 运行时事实投影为 Core 输入；
  `AiRuntimeCore` 只调用并写回 `maxTokens`。
- **事实来源**：`runtimeConfig.capabilities.contextWindow` / `maxOutputTokens`、`runtimeConfig.vendorId`、
  `runtimeParams.systemPrompt`、`runtimeParams.tools`（ToolSet）、`messages`。
- **计数器**：复用 `contextCompressor` 的本地估算（`estimateTokens` / `estimateMessagesTokens`）。
- **验收**：
  1. 超窗（prompt + max_tokens > 窗口）→ 下调到 `窗口 − prompt − 64`，不低于 1024；
  2. 未超窗 → 返回原值（含 `undefined` 保持省略）；
  3. 无 `contextWindow` → 原样返回；
  4. OpenRouter 且未显式给 cap → 保持省略；
  5. `typecheck` + `jest` 全绿。

### 2. sentToolDefinitionsCore（不适用）

Core 语义要求「工具**仍被声明**但本轮不活跃」时，用历史定义重新声明以护前缀缓存；
这需要「声明全集」与「激活子集」两层分离。

- **核实结论（AI SDK v6 源码）**：`ai/dist/index.js` 的 `prepareToolsAndToolChoice` 对
  `activeTools` 的处理是 **过滤声明**：
  `filteredTools = tools.filter(([name]) => activeTools.includes(name))`，
  只有过滤后的工具被转为 `languageModelTools` 发给 provider。
  即 `activeTools` 与 yuna 现有 `filterToolsByActiveNames`（直接从 ToolSet 删除）**语义等价**，
  **不能**实现「完整声明 + 子集激活」。
- **yuna 现状**：`AiRuntimeStreamParams.activeTools?: string[]` 是「本轮暴露哪些工具」的过滤开关；
  全仓无 `requestControls.tools.declared`（仅 Core 自身与其单测命中）。
- **结论**：本项在 yuna 无「声明但未激活」两层，且 SDK 层不支持该分离 →
  无法在不改变「按需暴露工具」这一既有设计目标的前提下接入。
- **决定（2026-10-12）**：标注为「**不适用**」，不再投入。
  理由：yuna 的设计目标是「按需暴露工具」，与 Core 的「声明全集」目标冲突；
  走 native 请求路径自建 tools 数组属请求形态变更，收益（护前缀缓存）不足以覆盖
  provider 兼容性与误调用风险。

### 3. replayPolicyCore（不适用）

Core 依据 `message.stopReason === 'error'` + `stopDetails.type ∈ {refusal, sensitive}` 判定
「provider 拒绝消息」，回放时剔除以防二次拒绝循环。

- **核实结论**：
  - `stopDetails` 全仓仅存在于 `replayPolicyCore` / `emptyCompletionRetryCore` / `thinkingLoopCore` 及其单测；
  - yuna 的 ide-chat **无 provider 内容拒绝处理**（`refusal` / `content-filter` 在该层零命中，
    此前命中均为 `caseInsensitive` 的误匹配）；
  - yuna 确有「失败轮兜底持久化」（`buildFailedTurnStructuredContent`，模型调用失败时落一条终态
    assistant 错误消息），但它是 **HTTP / 调用失败**语义，且**有意保留**
    （否则末条为 user → 侧栏 `isAwaitingReply` 恒真、会话永久 loading）。
- **结论**：Core 的 refusal 判定在 yuna **无数据源**；且若把失败轮消息当作「provider 拒绝」剔除，
  会破坏上述兜底语义、造成回归。故标注 **不适用**
  （除非将来新增 provider 内容拒绝的捕获链路，届时再接入）。

### 4. usageRollupCore（不适用）

**原记前提修正（2026-10-12 复核）**：台账曾记「渲染层 `Models` 页存在同口径重复实现」。
复核发现该页消费的是 **OpenClaw 网关自己的用量历史**（`OpenClawUsageRecentTokenHistory`），
与 ide 用量事件（`usageStats:get` → `tokenEvents`）**不是同一数据源**；且
`SettingsUsageStatsPanel` 只做模型占比图与热力图，**不计算** `cacheRate` / `errorRate` /
`tokensPerSecond` / TTFT。

- **无重复实现可替换**：yuna 侧不存在从 ide 用量事件计算上述指标的代码。
- **数据可得性受限**：持久化的 `IdeUsageEvent` 仅含
  `{at, modelId, input?, output?, cacheRead?, cacheWrite?, mode?}`，**缺** `failed` / `ttftMs` /
  `durationMs` / `costTotal` / `noCacheInputCost` / `cachedPromptCost` →
  Core 的 `computeUsageMetrics` 六项指标中**仅 `cacheRate`（`cacheRead/(input+cacheRead)`）可算**，
  其余恒为 `null`。
- **结论**：本项接线 = **新增一个指标展示（新功能）**，而非替换重复实现，需产品决策。
- **若决定接入（最小可用形态）**：
  1. `usageStats:get` 增加按请求窗口的 `metrics`（主进程用 `buildUsageRollup` / `computeUsageMetrics` 计算）；
  2. 用量面板展示 `cacheRate`（其余指标无数据，不展示，避免假零值）；
  3. 单测：窗口内 `cacheRate` 计算、空事件返回 `null`；`typecheck` + `jest` 全绿。
- **风险**：面板新增指标属 UI 变更（需真实界面验证）；六项指标仅一项可算，接入价值有限。
- **决定（2026-10-12）**：标注为「**不适用**」，不再投入。
  理由：无重复实现可替换，接入等于**新增指标展示（新功能）**，且 Core 六项指标中仅一项有数据。

### 5. liveVersionThrottle（已完成）

Core 提供版本递增节流 + 订阅回调（存储层每次提交请求版本递增，高频变更合并）。
yuna 的 `usageStatsService` 原本仅有 `PersistCadence`（写入节奏），无版本订阅机制。

- **实现（2026-10-12）**：
  1. 新增 `ide/stats/usageStatsPush.ts`：`LiveVersionThrottle` 单例 + IPC 广播
     （通道 `yuna-shell:usageStatsChanged`，遍历存活窗口发送，单窗口失败隔离）；
  2. `usageStatsService` 两类写入路径（`recordUsageEvent` / `recordAgentLineDelta`）
     在落盘调度后请求版本递增；
  3. 渲染层 `yunaShell.d.ts` + `yunaShellMock.ts` 新增 `subscribeUsageStatsChanged`
     （订阅委托 mock 的平台通道，免改 preload 超大文件）；
  4. 设置页 `SettingsUsageStatsPanel` 订阅版本变更 → 重取用量数据。
- **验收**：`usageStatsPush` 版本递增 / 广播载荷 / 无窗口不抛错；`usageStatsService` 两类写入触发版本请求；
  `typecheck` exit 0，相关 `jest` 3 suites / 12 tests 全绿。

### 6/7. deterministicIdCore / activityTail（不适用）

- `deterministicIdCore`：全仓无 blob 存储 / 稳定 id 需求（`blobId`/`blobStore`/`messageBlob` 零命中）。
- `activityTail`：该 Core 读取 **jsonl** 增量；yuna 的子代理 transcript 是 **.md**
  （`subAgentTranscriptCore`），无对应数据形态。

## 四、执行纪律

- 串行推进，不并发派发大量子代理；门禁/测试不与子代理同时跑。
- 每项完成后：`pnpm run typecheck` + 相关 `jest` 全绿 → 独立提交（提交信息中文）。
- 生产实例为打包安装版，工作区源码改动不加载进生产；仍按最小改动、可回退原则推进。
