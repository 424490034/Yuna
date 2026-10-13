# IDE 续跑驱动补齐技术方案

> 状态：**待评审（方案选型需 Sir 决策）**，本文件为纯设计，不含代码改动
> 日期：2026-10-13
> 关联：`docs/omp-prompt-port-plan.md`、`docs/omp-optimization-checklist.md`、`docs/omp-optimization-round2.md`、`docs/omp-optimization-round2-wiring.md`、`openspec/changes/archive/2026-10-13-*`（变 1~变 6）
> 目标：补齐 IDE Agent 的**运行时驱动层**，让 Agent 在**不依赖用户手动催**的前提下自主跑到交付点，收敛「提前收尾型空转」

---

## 0. 结论摘要（TL;DR）

| 维度 | 现状评分 | 说明 |
| --- | --- | --- |
| 提示词文本保真 | ~90% | 38 个 `.md` 全量落盘，`agent.ide.core` 即参考实现系统提示词按 IDE 能力预解析 |
| 提示词装配质量 | ~85% | 能力门控装配 + 段级去重 + 覆盖生效（变 2/变 3 为真实增益） |
| **运行时驱动（跑到底）** | **~30–40%** | 已有 SDK 工具循环、截断续写、异步结果续跑、Goal 续跑；**缺「无工具调用即空闲」的通用续跑** |
| **综合运行效果 vs 参考实现** | **~50–60%** | 缺口集中在「主动续跑 / 完成契约 / 预算收尾 / 子代理保活」 |

**核心判断**：运行效果 = 提示词 × 运行时强制。提示词已高保真搬运，但**让提示词生效的运行时锁链未同步搬运**——「NEVER yield before the complete deliverable」在提示词里写了无数遍，运行时却没有任何机制去强制它，软约束因此落空。

**空转判定**：
- **提前收尾型空转（主症，本方案主攻）**：模型输出纯文本、未调用工具 → SDK 自然收尾 → 轮次结束交还用户，**无任何续跑兜底**（除 Goal 模式）。表现：任务没做完但 Agent 停了，需用户手动打「继续」。
- **循环型空转（次要，已有较好防护）**：重复/近重复工具调用 → `IdeToolCallLoopGuard` 软纠正一次 → 再犯硬停；步数上限封顶。不会无限打转，但偏「直接停」而非「换策略续跑」。

---

## 1. 背景与问题定义

### 1.1 为什么「搬了提示词」却没有「参考实现的效果」

参考实现（omp）的「自主跑到完」不是提示词给的，是**运行时驱动**给的：

| 参考实现机制 | 位置 | 作用 |
| --- | --- | --- |
| `#scheduleAgentContinue()` + `willContinue` | `session/agent-session.ts` | 轮末主动排下一轮（由 stopReason / pending 消息 / 异步工作决定） |
| 空闲轮 nudge ladder | `prompts/system/subagent-yield-reminder.md` | 「每轮 MUST 以工具调用收尾」，带 `retryCount/maxRetries` 阶梯，耗尽才强制终态 |
| `yield` 工具（typed） | `tools/yield.ts` | incremental/terminal/error + schema 校验 + workpool key 协议 + sticky 终止 |
| 软预算强制收尾 | `task/executor.ts` `SOFT_REQUEST_BUDGET` | 1.5× 预算 → 强制 yield → +5 硬停 |
| workpool 保活 | `task/workpool.ts` | 子代理跨多轮保持存活，轮询派发 |
| 进度探测 | `task/completion-probe.ts` | 周期性问子代理「完成度 %」 |
| 异步结果回灌 | `session/yield-queue.ts` | streaming/idle 两相 flush，结算即唤醒 |
| 循环防护 | `session/stream-guards.ts` | 检测重复调用 → 注入 redirect（**继续**，非停） |

本次归档的 6 个变更（2026-10-13）中，**变 6 明确把编排（worktree / IRC / typed yield）判「不搬」、变 5 把上下文驱动核心判「择机」**，因此运行时驱动层被系统性排除在外，这正是「效果差距」的根因。

### 1.2 「空转」的两种含义（本方案先定口径）

- **提前收尾型（premature stop）**：Agent 停止但其任务未达交付点，需人工催 → 与参考实现的「run-to-completion」直接冲突。
- **循环型（repetitive spin）**：Agent 持续动作但无净进展（重复调用/反复读同一文件）→ 已有防护。

本方案**主攻提前收尾型**，顺带优化循环型（见方案四衍生）。

---

## 2. 现状盘点（yuan 实际驱动链，附证据行号）

> 结论：yuan 的驱动链**比初判更丰富**——并非「完全没有续跑」，而是**续跑仅由「有外部事件」触发，缺「模型停但任务未完」这一内部触发**。

| # | 机制 | 位置 | 触发条件 | 是否续跑 |
| --- | --- | --- | --- | --- |
| 1 | SDK 内工具循环 | `ideChatService.ts:10420`（主轮）、`:6505`（子代理） | 单轮内 model→tool→result | ✅ 有工具调用即续（上限 `stepCountIs`） |
| 2 | 主轮步数上限 | `:920` `DEFAULT_AGENT_MAX_STEPS=50`、`:927` 解析器 | 显式 0/unlimited → 无限 | ⛔ 到顶仅打印「请发新消息」 |
| 3 | 截断续写 | `:11162-11166`、`chatContinuationCore.ts:14` | `finishReason==='length'` | ✅ 上限 3 轮 |
| 4 | 停止边界异步折入 | `:11295-11350`、`IDE_ASYNC_ASIDE_MAX_ROUNDS=8`（`:944`） | 主轮自然收尾且有**已结算后台结果** | ✅ 同轮内重建流消化 |
| 5 | 后台任务结算续跑 | `chatRpc.ts:1919-1937`、`ideAsyncJobs.ts:74/155-158`、`chatRpc.ts:1798-1803` `dispatchFollowUpEntry` | 后台 job settle | ✅ `dispatchTurn` 开新轮（yieldQueue 等价） |
| 6 | Goal 模式续跑 | `goals/goalContinuation.ts:25-38/71-106`、`chatRpc.ts:2202/2219/2437` | goal `enabled && status==='active'` | ✅ 800ms 调度 + 守卫链（**仅 Goal**） |
| 7 | 子代理软预算收尾 | `:6503-6513`、`subagents/subagentBudgetCore.ts` | 接近步数上限 | ✅ prepareStep 注入收尾引导（**仅子代理**） |
| 8 | 循环防护 | `ideToolCallLoopGuard.ts:16-20/132-147` | 近重复 Jaccard≥0.8 | ⚠️ 软纠正一次 → 硬停 |
| 9 | 流停续跑预算 | `retryRecoveryCore.ts:66-69` | 流中途停（text 3 / thinking 1） | ✅ |
| 10 | steer 注入 | `:10429-10448` | 用户中途引导 | ✅ 每 step 边界注入 |
| 11 | advisor 旁注 | `:11652-11669` | 轮末第二模型审阅 | ✅ 下一轮注入 |

**关键缺口一句话**：第 6 项的「自动续跑」范式**只对 Goal 模式开放**；普通对话缺少「模型无工具调用收尾 + 仍有未完成工作 → 续跑」的内部触发。

---

## 3. 差距清单（参考实现 vs yuan）

| 缺口 | 参考实现 | yuan 现状 | 影响 |
| --- | --- | --- | --- |
| A. 空闲轮 nudge | `subagent-yield-reminder` 阶梯 | ❌ 无（Goal 模式除外） | **提前收尾型空转** |
| B. 完成契约 | `yield` typed + schema | ❌ 无（文本输出） | 无法机器判定「完成」，续跑判据缺失 |
| C. 预算强制收尾 | 1.5× → 强制 yield → +5 硬停 | ⚠️ 子代理有软预算；主轮仅打印提示 | 长任务到顶即断，需手催 |
| D. workpool 保活 | keep-alive 子代理 | ❌ 无（每次新建） | 子代理多轮任务重开开销 |
| E. 进度探测 | `completion-probe` | ❌ 无 | 长任务无可观测完成度 |
| F. 循环防护语义 | redirect 续跑 | ⚠️ 二次硬停 | 停在半途而非换策略 |

> 说明：D/E 属「成本/可观测」增强，**优先级低于 A/C**；B 是 A 的前置（无判据则无法安全判「未完」）。

---

## 4. 方案设计

### 4.1 设计原则（与既有决策兼容）

1. **不引入模板/编排重资产**：复用既有 `goalContinuation` 调度器与 `dispatchTurn` 出口，不新建通信/隔离体系。
2. **不破坏「按需暴露工具」**：不动工具声明策略（变 5 已否决「声明全集」）。
3. **不改已稳定的上下文压缩链路（P1-P4）**。
4. **软约束优先、硬停兜底**：续跑必须有上限与守卫，绝不引入不可中止的自动循环。
5. **可独立交付、可回退**：分阶段，每阶段单独验证与提交。

### 4.2 方案一（推荐核心）：通用「进行中续跑守卫」

**思路**：把 `goalContinuation` 的「守卫链 + 800ms 调度 + dispatchTurn」范式**泛化**为通用的「任务进行中续跑」，触发点从「goal active」放宽到「本轮疑似未完成」。

- **触发点**：主轮 `onSettled('completed')` 之后。
- **守卫链（全部满足才续跑）**：
  - `!isIdeChatRunning(threadId)`、`!hasRunningAsyncJobsForThread`、`!hasPendingFollowUps`（复用 `chatRpc.ts:isThreadFullyIdle` 口径）
  - 无 pending 用户输入、无活跃子 Agent 任务、无挂起交互门
  - **「疑似未完成」判据（关键，见 4.2.1）**
  - 未达续跑上限 N（建议 3 轮）
- **续跑动作**：`dispatchTurn(winId, threadId, '', { continuation: true, reason })`，复用 `goalContinuationScheduler` 的 800ms 延迟 + 派发前复核。
- **续跑提示词**：复用 `runtime.continueNudge`（`resources/builtin-prompts/runtime/continue-nudge.md`），或新增 `agent.continuation.nudge` 目录键，文案要求「若已完成请明确说明，否则继续推进未完成项」。

#### 4.2.1 「疑似未完成」判据（三档，需 Sir 决策）

| 档 | 判据 | 误报风险 | 建议 |
| --- | --- | --- | --- |
| **保守档（推荐起步）** | 存在**未完成 todo 项**（`TodoWrite` 状态含 `pending`/`in_progress`） | 低（机器可判定） | ✅ 首选 |
| 中等档 | 保守档 ∪（本轮含写操作但**无验证动作**） | 中 | 二期 |
| 激进档 | 中等档 ∪（末轮文本含「下一步/待办/未完成」等未完话语） | 高（文本解析不稳） | 不建议 |

> 保守档依赖 IDE todo 机制（`ide/chat/todoCore.ts` 已存在）。若 todo 未启用，则本判据无信号 → 退化为「不续跑」，安全。

### 4.3 方案二：主轮 stopWhen 增补（备选，风险较高）

给主轮 `stopWhen` 追加一个「软性继续」条件，使「无工具调用但仍有未完成 todo」时不收尾。**不推荐**：改动 SDK 循环语义、影响面大，且与方案一重叠。列为备选仅作完整性。

### 4.4 方案三：轻量完成契约（B 缺口折中）

**不引入参考实现的全量 typed yield**（变 6 已判不搬），改为：
- **子代理**：系统提示新增「收尾状态行」约定（如末行 `[status: done|partial|blocked]`），主进程解析为结构化态，仅用于「是否需要续跑」判定，不改变子代理文本输出契约。
- **主轮**：优先用方案一的 todo 判据，不引入文本终态解析。

> 与变 6 结论的关系：**不推翻**「worktree/IRC/typed yield 不搬」，仅补齐「完成信号」的轻量形态，需 Sir 确认「轻量状态行」是否可接受。

### 4.5 衍生方案四：预算软收尾 + 循环防护语义

- **预算软收尾**：把子代理的 `buildSubagentBudgetPrepareStep`（`:6508`）**复用到主轮**——`DEFAULT_AGENT_MAX_STEPS` 的 80%/95% 处注入收尾提示；「请发新消息」改为「软收尾 + 允许 1 次续跑」。
- **循环防护语义**：`IdeToolCallLoopGuard` 二次达阈从「硬停」改为「注入换策略提示 + 再给 1 轮」（保留硬停为最终兜底，豁免名单不变）。

### 4.6 方案对比矩阵

| 方案 | 覆盖缺口 | 改动面 | 风险 | 价值 |
| --- | --- | --- | --- | --- |
| 方案一 通用续跑守卫 | A (+B 依赖) | 中（chatRpc + goals 泛化） | 中（误续跑→烧 token） | **高** |
| 方案二 stopWhen 增补 | A | 大（SDK 循环语义） | 高 | 中 |
| 方案三 轻量完成契约 | B | 小-中（提示词 + 解析） | 中（解析不稳） | 中 |
| 方案四 预算软收尾 + guard | C/F | 小 | 低 | 中高 |

**推荐组合**：**方案四（低风险先行）→ 方案一保守档（核心）→ 方案三（按需）**。方案二不做。

---

## 5. 推荐实施路径（分阶段，可独立交付）

> 遵循项目规则：纯核心（洋葱圈 Core）+ 单测 → 逐项接线 → 每阶段 `jest` + `pnpm run build` + CDP 冒烟。

### P0 · 低风险先行（方案四）
- P0.1 主轮复用 `buildSubagentBudgetPrepareStep`，在 80%/95% 注入软收尾提示；「请发新消息」文案改为软收尾。
- P0.2 `IdeToolCallLoopGuard` 二次改「换策略续跑 + 硬停兜底」；补单测（不误伤合法重试）。
- 验收：现有 `jest` 全绿 + `build` EXIT=0；冒烟观察长任务到顶不再硬断。

### P1 · 核心续跑守卫（方案一，保守档）
- P1.1 抽纯核 `continuationGuardCore`：输入（busy/pending/async/subagent/gates/未完成 todo 数/已续轮次），输出续跑判定 + 原因（可单测）。
- P1.2 接线：主轮 `onSettled('completed')` 后走 `continuationScheduler`；复用 `goalContinuation` 调度器工厂，或新增通用实例。
- P1.3 目录键 `runtime.continueNudge` 复用/新增 `agent.continuation.nudge`；上限 N=3，达上限停止并显式提示。
- P1.4 防误续跑：续跑轮不计入「用户可见轮」，续跑期间新用户输入/steer 立即抢占。
- 验收：单测（守卫矩阵：busy/pending/async/无 todo → 不续；有未完成 todo → 续；达上限 → 停）；CDP 端到端（构造未完成 todo 场景，观察自动续跑）。

### P2 · 按需增强
- P2.1（方案三）子代理轻量状态行（需 Sir 确认）。
- P2.2（缺口 E）长任务完成度可观测（复用参考实现 `completion-probe` 思路，独立小变更）。
- P2.3（缺口 D）子代理保活评估（成本高，择机）。

---

## 6. 风险与回退

| 风险 | 等级 | 对策 |
| --- | --- | --- |
| 误判「未完成」→ 无意义续跑烧 token | 高 | 保守档判据（仅未完成 todo）+ 上限 N=3 + 达上限停 + 续跑轮计量可见 |
| 续跑与用户输入/steer 竞态 | 中 | 复用 `isThreadFullyIdle` 齐活判定；续跑派发前复核；用户输入即取消待派发定时 |
| 与 Goal 续跑重复触发 | 中 | 二选一：Goal active 时走 Goal 路径，通用路径跳过（守卫互斥） |
| 触碰生产对话链路（每轮） | 中 | 逐阶段 + 单测 + 回归；生产为打包安装版，源码改动不即时加载 |
| 关掉后无法回退 | 低 | 每阶段独立提交；续跑开关走设置项（默认保守） |

---

## 7. 与既有变更结论的关系

| 既有结论 | 本方案 | 关系 |
| --- | --- | --- |
| 变 6：typed yield **不搬** | 方案三轻量状态行 | **部分需重新评估**（轻量形态，非全量），待 Sir 决策 |
| 变 6：worktree / IRC 不搬 | 不涉及 | 保持不搬 |
| 变 5：上下文驱动核心**择机** | 不涉及 | 保持择机 |
| 变 3：能力门控装配 | 复用（新目录键纳入装配） | 一致 |
| Goal 续跑（PAR-52~54） | 泛化为通用守卫 | 扩展，不替换 |

> 若采纳方案一/三，属**对既有「不搬/择机」结论的有限度推翻**，建议**单独立项**（走 Idea 流程），不做补丁式改动。

---

## 8. 验收标准（DoD）

1. 单测：`continuationGuardCore` 守卫矩阵全绿；guard 语义变更不误伤合法重试。
2. 回归：`pnpm run build` EXIT=0；相关 `jest` 全绿；`rules:check` 通过。
3. 端到端（CDP）：构造「含未完成 todo 的多步任务」，模型提前收尾时自动续跑并推进；达上限后显式停止且提示清晰。
4. 无回归：Goal 模式续跑、异步结果续跑、steer、错误上限门行为不变。
5. 计量：续跑轮次/原因可观测（日志 + 事件）。

---

## 9. 开放问题（待 Sir 决策）

1. **方案选型**：是否采纳「方案四先行 + 方案一保守档」？方案二是否彻底否决？
2. **判据口径**：续跑触发是否**仅限「未完成 todo」**（保守档）？是否接受中等档（写操作无验证）？
3. **完成契约**：是否接受子代理「轻量状态行」（方案三，有限度推翻变 6 结论）？
4. **开关形态**：续跑是否提供设置项（默认保守/默认开启）？
5. **立项方式**：单独立项（Idea 流程）还是并入现有批次？

---

## 附：关键证据锚点

- 主轮循环与停止条件：`src/main/utils/aiRuntime/ide/chat/ideChatService.ts:920/927/10416-10420/11162-11196/11507-11520`
- 截断续写：`src/main/utils/aiRuntime/ide/chat/chatContinuationCore.ts:14-18`；`resources/builtin-prompts/runtime/continuation.md`
- 停止边界异步折入：`ideChatService.ts:944/11295-11350`
- 异步结算续跑：`src/main/utils/nodeServer/server/ideAsync/chatRpc.ts:1798-1803/1919-1937`、`ideAsyncJobs.ts:74/155-158`
- Goal 续跑：`src/main/utils/aiRuntime/ide/goals/goalContinuation.ts:25-38/71-106`、`chatRpc.ts:2202/2219/2437`
- 子代理软预算：`ideChatService.ts:6503-6513`、`ide/subagents/subagentBudgetCore.ts`
- 循环防护：`src/main/utils/aiRuntime/ide/chat/ideToolCallLoopGuard.ts:16-20/132-147`
- 流停续跑预算：`src/main/utils/aiRuntime/ide/chat/retryRecoveryCore.ts:66-69`
- 通用 feature agent 停止条件：`src/main/utils/aiRuntime/core/messageBuilder.ts:21-32/237-242`
- 提示词装配：`ide/prompts/builtinPromptCatalog.ts:287-316`、`ide/chat/idePromptAssemblerCore.ts:26/60/115`
