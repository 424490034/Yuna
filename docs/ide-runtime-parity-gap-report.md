# IDE 运行时驱动全量 Gap 对照报告（omp → yuan）

> 状态：**分析报告（只读，不改代码）**，供 Sir 决定后续搬运批次
> 日期：2026-10-14
> 前置：`docs/ide-continuation-driver-plan.md`（P0/P1/P2.1 已落地于 commit `6413db63`）
> 对照基准：`D:\code\oh-my-pi\packages\coding-agent\src\{session,task}`
> 本仓对照面：`src/main/utils/aiRuntime/ide/**`、`src/main/utils/aiRuntime/core/**`

---

## 0. 结论速览

| 维度 | 结论 |
| --- | --- |
| 提示词保真 | ~90%（38 个 `.md` 全量落盘） |
| 续跑驱动（P0/P1/P2.1） | **已落地**：通用续跑守卫 + 四档 nudge + 意外停 judge + 主/子预算软收尾 + 子代理状态行 + 循环 redirect |
| **仍未搬的运行时机制** | **完成度探测（E）、workpool 保活（D）、mid-run todo nudge、inline-edit 恢复、/btw 侧轮、推测式启动、prewalk、snapcompact、provider 图片预算、ttsr** |
| 建议优先级 | **P2.2 完成度探测 → 渲染层 UI 补齐 → P2.3 workpool（评估后）** |

**核心判断**：续跑「主干」已补齐，剩余缺口集中在**可观测（完成度）**、**子代理长任务保活（workpool）**、**弱模型容错（inline-edit/mid-run nudge/prewalk）**三类。

---

## 1. 已搬运（对齐良好，无需动作）

| 机制 | omp 位置 | yuan 位置 |
| --- | --- | --- |
| 通用续跑调度（原 `#scheduleAgentContinue`） | `session/agent-session.ts` | `chat/continuationCore.ts` + `chatRpc.ts` 调度器 |
| 空闲轮 nudge 阶梯 | `prompts/system/subagent-yield-reminder.md` | `chat/continuationNudgeCore.ts` + `resources/builtin-prompts/runtime/subagent-yield-reminder.md` |
| 意外停 yes/no judge | `session/unexpected-stop-classifier.ts` | `chat/unexpectedStopJudgeCore.ts` + `chat/continuationJudgeRunner.ts` |
| 循环防护 redirect（非停） | `session/stream-guards.ts` + `session/tool-call-loop-redirect.ts` | `chat/ideToolCallLoopGuard.ts`（redirect-only） |
| read 重读环路 | （guard 家族） | `chat/readLoopGuardCore.ts` |
| thinking/header 环路 | `stream-guards` `GeminiHeaderRunDetector` | `core/thinkingLoopCore.ts` + `core/thinkingLoopDetectorCore.ts` + `core/geminiHeaderRunCore.ts` |
| 轮内产出队列（streaming/idle 双相 flush、aside commit/discard） | `session/yield-queue.ts` | `chat/asyncYieldQueue.ts` |
| 异步结果 owner 路由投递 | `session/async-job-delivery.ts` | `chat/ideAsyncJobs.ts` + `chat/asyncJobManagerCore.ts` |
| 主/子代理软预算收尾 | `task/executor.ts` `SOFT_REQUEST_BUDGET` | `chat/mainTurnBudgetCore.ts` + `subagents/subagentBudgetCore.ts` |
| 子代理结构化执行 + 墓碑 | `task/structured-subagent.ts` | `chat/subAgentCore.ts` + `chat/structuredAssistantCore.ts` + `chat/subagentTombstoneCore.ts` |
| 父/子交互门持久化续跑 | `session/agent-session.ts` | `chat/gateResumeCore.ts` |
| steer 协作式中断 | `session/*` | `chat/steeringInterruptCore.ts` |
| advisor 旁路第二模型 | `session/session-advisors.ts` | `chat/advisorCore.ts` + `advisorRunner.ts` + `advisorNotes.ts` |
| 流中断就地恢复 | `session/turn-recovery.ts`（部分） | `chat/streamSalvageCore.ts` |
| 非压缩重试恢复标记 | `session/turn-recovery.ts` | `chat/retryRecoveryCore.ts` |
| 日期/cwd 提醒 | `session/date-cwd-reminder.ts` | `chat/ideChatService.ts` |
| 缓存预热 | `session/cache-warmer.ts` | `chat/promptCacheWarmer.ts` + `chat/cacheWarmerCore.ts` |
| 角色模型 | `session/role-models.ts` | `chat/ideRoleModels.ts` + `core/modelFactory` |
| 输出隔离 | （output-quarantine） | `chat/outputQuarantineCore.ts` |

---

## 2. 部分搬运（存在明确缺口）

| 机制 | omp | yuan 现状 | 缺口 |
| --- | --- | --- | --- |
| todo 追踪 | `session/todo-tracker.ts` | `chat/todoCore.ts`（仅权威存储） | **缺 eager task/todo 注入、mid-run todo nudge（`MID_RUN_NUDGE_*`）、TodoWrite nudge 阶梯** |
| 排队消息 | `session/queued-messages.ts` + `modes/magic-keywords` | `chat/ideChatQueue.ts` | 魔法关键词/队列芯片语义待核 |
| 上下文压缩 | `session/compact-modes.ts` + `compaction-methods.ts` + `model-compaction-threshold.ts` + `speculation-lead.ts` | `chat/chatContextCore.ts` + `chat/compactionGuardCore.ts` | 推测压缩 lead、模型级阈值表可能不全 |
| 重试回退链 | `session/retry-fallback-chains.ts` | `chat/retryRecoveryCore.ts` + 模型切换 | 显式 fallback chain 设置面待核 |
| 并行/只读策略 | `task/parallel.ts` + `task/read-only-policy.ts` | `chat/toolConcurrencyScheduler.ts` | read-only 策略内联，无独立策略层 |
| 输出/结果/错误归因 | `task/output-manager.ts` + `result-summary.ts` + `error-attribution.ts` | 内联于 `subAgentCore`/`agentSessionCore` | 无独立模块（可用即可，非必搬） |

---

## 3. 未搬运（缺口清单，按建议优先级）

| 优先级 | 缺口 | omp 位置 | 价值 | 依赖/成本 |
| --- | --- | --- | --- | --- |
| **P2.2（高）** | 子代理完成度探测 | `task/completion-probe.ts` | 长任务可观测，UI 渲染完成度% | **依赖侧轮（ephemeral turn）**；yuan 无 `/btw` |
| **P2.3（中）** | workpool 子代理保活 | `task/workpool.ts` + `workpool-yield.ts` | 多轮子任务复用工作树/上下文，省重建开销 | 重；半数能力已由 `resume_agent`/`send_input` 覆盖；C1 曾判「不搬」 |
| 中 | mid-run todo nudge | `session/todo-tracker.ts` | 弱模型跑偏时中途提醒对齐计划 | 低（纯提示 + 计数） |
| 中 | inline-edit 恢复 | `session/inline-edit-recovery.ts` | 模型把 edit 载荷写进正文时自动转成 tool call | 中（需 `transformAssistantMessage` 钩子 + natives 解析） |
| 中 | /btw 侧轮 | `session/btw-turn.ts` + `btw-history.ts` | 旁路追问不污染 transcript | 中；**是 completion-probe 的前置** |
| 低 | 推测式启动 | `task/speculative-launch.ts` | 抢先规格化子任务 | 中 |
| 低 | prewalk（plan 前置走查） | `task/prewalk.ts` | plan 模式质量 | 中；`planDraftCore` 部分覆盖 |
| 低 | provider 图片预算 | `session/provider-image-budget.ts` | 大图请求体控管 | 待核实 yuan 是否另处处理 |
| 低 | ttsr 规则协调 | `session/ttsr-coordinator.ts` | 规则前置校验 | 待核实 |
| 不搬 | worktree 物理隔离 | `task/worktree.ts` + `isolation-*` | Windows 无原生 reflink/overlayfs | 明确不搬 |
| 不搬 | IRC 对等通信 | `session/irc-bridge.ts` | 父子任务模型收益低 | 明确不搬 |
| 不搬 | snapcompact | `packages/snapcompact` | 重资产（位图压缩） | 明确不搬 |
| 不搬 | launch/daemon 完成通知 | `session/launch-completion.ts` | yuan 无对应宿主 | 无对应 |

---

## 4. 建议实施顺序

1. **P2.2 完成度探测（本次核心）**
   - 前置：补一个**轻量 ephemeral turn**（复用子代理 live session 的系统提示 + 历史，跑一次不落库的模型调用），或退化为「主进程构造探测消息 → 复用既有模型工厂直发」。
   - 纯核：`completionProbeCore`（解析 `\d+%`、退避时间表 `[2,5,10,30,60]min`、inflight 工具字符估算）→ 可单测。
   - 接线：子代理运行期起定时器；`onEstimate(percent)` 写入 `SubAgentSnapshotView`。
   - 渲染：子代理面板显示完成度%。

2. **渲染层续跑/完成度 UI 补齐**
   - 续跑流内提示、`continuation_scheduled` 事件展示（已部分）+ 完成度条形/百分比。

3. **P2.3 workpool 保活（评估后定）**
   - 先核对「`resume_agent` + `send_input` 已覆盖的保活场景」，明确 workpool 的**增量**（池化轮询派发 + 上下文负载均衡），再决定是否立项。

4. mid-run todo nudge（低成本、可并入 P2.2 同批）。

---

## 5. 风险 / 开放问题

1. **completion-probe 依赖侧轮**：yuan 无 `/btw` 等价物。是否接受「探测调用复用子代理上下文但不落 transcript」的实现？（需 Sir 决策，直接影响 P2.2 成本）
2. **探测成本**：完成度探测是额外模型调用（付费）。是否沿用 omp 的退避表（首探 2min 起）并默认**仅交互式宿主 + 主代理直属子代理**开启？
3. **workpool 增量价值**：在已有 `resume_agent` 的前提下，workpool 是否仍有足够收益支撑搬运成本？
4. **探测的完成度可信度**：模型自评百分比波动大，是否仅作「粗略进度」展示，不参与续跑/终止判定？
5. **立项方式**：走 Idea 流程单独立项，还是并入现有批次？

---

## 6. 实施进度（2026-10-14）

- ✅ **P2.2 完成度探测**：`completionProbeCore`（退避表/百分比解析/提示词/启用判据）+ `completionProbeRunner`（侧轮调度）；子代理循环接线（复用子代理 system + 历史 + 生成中产出跑不落库侧轮，`generateText`，退避 `[2,5,10,30,60]min`，默认门控=设置开关开 + 直属子代理）。
- ✅ **渲染层**：`AgentSessionSnapshotAgent.completionPercent` 透传 + `AgentSessionPanel` 进度条（`<progress>`，无内联样式）+ i18n；设置页「智能体行为」新增「子代理完成度探测」开关（默认开启）。
- ✅ **mid-run todo 校准提醒**：`midRunTodoNudgeCore`（突变阈值 12 / 每周期上限 2 + `isToolResultFailure`）；主轮 `prepareStep` 消费新 step 工具结果并按未完成待办数注入一次。
- ✅ 验证：新增 2 个纯核单测全绿；ESLint / `typecheck-split` / `rules:check` 通过；`vite build` EXIT=0。
- ⏳ **P2.3 workpool 保活**：待增量评估后立项（`resume_agent`/`send_input` 已覆盖半数保活场景）。

---

## 6. P2.3 workpool 保活增量评估（2026-10-14）

**omp workpool 语义**：`workpool(name)` 建立一个 keep-alive 子代理池；`push(texts)` 把多个独立工作项排队，按 worker 数量在池内**轮询/最小上下文负载**派发，批量（batch）成轮并复用 worker 的完整会话与上下文；聚合为一个 job，drain 后统一结算。

**yuan 现状（已覆盖的能力）**：

| workpool 子能力 | yuan 等价物 | 覆盖度 |
| --- | --- | --- |
| 运行中追加工作 | `send_input`（排队 + interrupt 抢占，running 循环最多 5 轮） | ✅ 覆盖 |
| 完成后追加工作 | `resume_agent`（原任务 + 产出历史 + 额外指令 → 新任务） | ✅ 等价（文本历史，非 KV 复用） |
| 批量派发 | 模型可在单轮多次 `TaskCreate` 并行派发 | ⚠️ 无「池」抽象，但可并行 |
| worker 负载均衡 | — | ❌ 缺（IDE 通常 1–3 子代理，收益低） |
| 空闲 worker 保留复用（避免重开） | — | ❌ 缺（`resume_agent` 重建任务、上下文靠文本回灌） |
| 聚合 job / drain 结算 | `asyncJobManagerCore` + `wait_agent` | ⚠️ 单任务级，非池级 |
| IRC 卡片 | — | ⚪ 已判不搬 |

**增量判断**：

1. **真正新增值**仅两点：① **空闲 worker 保留复用**（完成后不销毁，后续新工作项直投同一会话，保留完整消息历史与前缀缓存）；② **池化批量派发 + 负载均衡**。
2. ①的价值受 `send_input`（运行中追加）与 `resume_agent`（完成后重派）双重削弱；真实差距主要是「terminal 后不重建 + KV 前缀缓存复用」，属**优化**而非**能力**。
3. ②的价值取决于「单轮大量独立工作项」是否是 IDE 高频场景——当前未见强需求，且 IDE 的并行编辑靠调度屏障而非池。
4. **成本**：需把子代理轮循环从「一次性后台 Promise」重构为「常驻 worker + 派发队列」，触碰稳定的子代理执行核，风险中等偏高；且需新增工具面（池创建/push）与渲染面。

**结论（建议）**：**维持 C1「不搬」**。理由：workpool 的核心价值已被 `send_input`/`resume_agent` 覆盖，剩余增量属性能优化且成本/风险不匹配；若未来出现「单轮数十独立工作项」的强需求，再按 Idea 流程单独立项实现「空闲 worker 保留 + 池化派发」。

### 6b. 实施记录（2026-10-14，Sir 决定「完整移植 + 全部适配」）

**结构发现与适配口径**（omp workpool 原为 eval 脚本桥 + 强依赖 typed yield/keepAlive/IRC）：
| 环节 | omp | yuan 实现 |
| --- | --- | --- |
| 暴露面 | eval 桥 | 直接 `workpool` 工具（create/push/status/peek/wait/close），仅主线程（子代理剥离） |
| worker 生命周期 | keepAlive | 子代理循环加 `keepAlive`：轮末无输入 `await waitForInput` 驻留，唤醒即续跑 |
| 每项产出 | outputSchema + typed yield | 批量消息内置 `### ITEM <id>` 结果块契约 + `parseWorkPoolBatchResults` 解析 |
| 池核心 | WorkPool + Registry | `workpoolCore.ts`（最小负载派发/批量/并发上限/freshAgents/drain/close 级联取消） |
| 并发上限 | task.maxConcurrency | 设置项 `agent.workpoolMaxConcurrency`（默认 4，「智能体行为」可选） |
| 卡片 | IRC | 降级为 `aiLogger.debug` 事件流 |

**落地文件**：`workpoolCore.ts`、`subAgentCore.ts`（keepAlive + 轮结果队列/输入唤醒/终止释放）、`ideChatService.ts`（循环 keepAlive 分支 + `workpool` 工具 + host 接线 + 设置读取）、渲染层（设置项 + 工具卡片图标/摘要 + i18n）。
**验证**：`workpoolCore` 11 例 + `subAgentRegistryWorkpool` 6 例纯核单测；chat 目录 92 套 1083 用例全绿；ESLint / typecheck / rules:check / vite build 全 EXIT=0。**CDP 验收**见 [ide-runtime-parity-cdp-verification.md](./ide-runtime-parity-cdp-verification.md)（workpool 端到端 + 设置面通过；P2.2 运行期百分比展示未即时捕获，核心单测覆盖）。
**已知边界**：worker 结果按「整批文本 + 逐项块解析」；池未跨进程持久化；`wait` op 阻塞至排空（由模型主动调用）。

---

## 附：关键证据锚点

- 已搬运续跑核：`src/main/utils/aiRuntime/ide/chat/continuationCore.ts`、`continuationNudgeCore.ts`、`continuationSettingsCore.ts`、`unexpectedStopJudgeCore.ts`、`mainTurnBudgetCore.ts`、`subagentStatusCore.ts`、`ideToolCallLoopGuard.ts`
- 未搬参照：`D:\code\oh-my-pi\packages\coding-agent\src\task\completion-probe.ts`、`workpool.ts`、`session\inline-edit-recovery.ts`、`session\btw-turn.ts`、`session\todo-tracker.ts`
- 子代理现状：`src/main/utils/aiRuntime/ide/chat/subAgentCore.ts`（`SubAgentSnapshotView`、`queueInput`/`resume_agent`）
