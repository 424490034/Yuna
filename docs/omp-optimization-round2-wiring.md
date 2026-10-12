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
| 2 | `sentToolDefinitionsCore` | 工具集组装处（`buildStreamToolSet` / `filterToolsByActiveNames`） | 跨轮记账已声明工具定义，不活跃工具定义字节保持稳定，护前缀缓存 | 中（yuna 无 `requestControls.tools.declared` 概念，需新增跨轮记账） | 待办 |
| 3 | `replayPolicyCore` | `ide/chat` 回放装配 | 剔除 provider 明确拒绝的助手消息，防二次拒绝循环 | 中（消息模型需补 stopReason/stopDetails） | 待办 |
| 4 | `usageRollupCore` | 用量观测读取 | token/cost 聚合口径统一 | 高（yuna 只有 per-step 累加器，需新建读取层） | 待办 |
| 5 | `liveVersionThrottle` | 用量/统计版本通知 | 高频版本变更节流 | 高（yuna 无版本订阅机制，需新建） | 待办 |
| 6 | `deterministicIdCore` | 稳定 id 需求处 | 由内容派生稳定 id，替代随机 id | 待核实场景 | 待办 |
| 7 | `activityTail` | 活动/transcript 增量读取 | jsonl 增量 tail | 待核实场景（yuna transcript 为 .md） | 待办 |

> 已完成：`imageTokensCore` 已接入 `core/contextCompressor.ts` 的图片计价
> （顺带修复原分支读 `url` 字段不可达、图片 token 一直未计入的缺陷）。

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

## 四、执行纪律

- 串行推进，不并发派发大量子代理；门禁/测试不与子代理同时跑。
- 每项完成后：`pnpm run typecheck` + 相关 `jest` 全绿 → 独立提交（提交信息中文）。
- 生产实例为打包安装版，工作区源码改动不加载进生产；仍按最小改动、可回退原则推进。
