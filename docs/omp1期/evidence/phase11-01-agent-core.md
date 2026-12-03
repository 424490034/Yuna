# 第十一期证据 - 01 agent 核心运行时

> 上游：`D:\code\oh-my-pi`，HEAD `2c974c4c298004bdfd06ec43e153c5c7afabf1f8`（19.4.1），基线 `0ba99d7b35`（19.2.1）。
> 下游：`D:\code\me\yuan-platform`（Electron + React/TS），分支 `vite`；本文只读分析，未运行 pnpm/build/test，未改其它文件。
> 轨道范围：`packages/coding-agent` 中 agent 主循环 / 会话 / 上下文 / 压缩 / 续跑 / plan / goal / steering / 自动化相关的 `src/session`、`src/stream`、`src/compress`、`src/modes/controllers`、`src/modes/rpc`（仅会话协议面）、`src/task`（仅与续跑/成本归属相关）、`src/thread`（仅会话镜像协议）。不含 tools/extensions/providers 子域。

---

## 范围与方法

- `git diff --stat 0ba99d7b35 HEAD -- packages/coding-agent`：3802 文件、+330704 / -526283；其中 `src/` 1465 文件；本轨道核心子域（session/stream/compress/goals/plan-mode/auto-*/speculation/ratchet）命中 1621 条提交。
- 按目录定位子域：`src/session` 77 文件、`src/modes` 76 文件（多数为 TUI/RPC 呈现）、`src/task` 21、`src/thread` 26、`src/compress` 3、`src/autocomplete` 21 等。
- 方法：先 `git log --oneline 0ba99d7b35..HEAD -- <子目录>` 归并主题，再对高价值提交 `git show --stat` / 定点 `git diff`，只读关键文件（`agent-session.ts`、`turn-recovery.ts`、`yield-queue.ts`、`session-maintenance.ts`、`session-context.ts`、`context-settings.ts`、`scheduled-prompts.ts`、`session-spend.ts`、`stream-guards.ts` 等）。
- 下游对读：以 grep 检索 `src/main/utils/aiRuntime/{ide,core}`、`src/main/utils/ai/tools/ide`、`src/main/utils/nodeServer` 的同名/同能力实现；对 `phase11-02-tools-edit.md`（images 配置）、`phase11-07-agent-memory-compact.md`（packages/agent、snapcompact、loop guard 源包）做去重引用。
- 关键事实：下游主聊天内核为自研 TS（`ideChatService`/`chatContextCore`/`session-*`），随包 OMP worker 仍锁 **19.2.1**（`build/ide-tool-poc/package.json`），worker 只承载工具/snapcompact 等；因此本轨道多数会话行为**不会随 worker 升级自动生效**，需在 TS 内核回灌。

---

## 改动概览

| 主题 | 上游落点（代表提交） | 变化摘要 |
|---|---|---|
| 续跑/恢复 | `7bd3349bf4`、`f793019693`、`turn-recovery.ts`、`agent-session.ts` | 恢复时不再重放已启动的工具调用；`/restart` 与崩溃同路径恢复子代理；新增 `restored-subagents` 隐藏提示；失败尾裁剪连同合成 tool result 一起删 |
| 重试/错误分类 | `d143dae5a0`、`turn-recovery.ts`、`packages/ai/error/flags.ts` | Anthropic 签名内容 400（含 `compaction_content_mismatch`）短路所有重试/回退/压缩；传输层重试耗尽只禁止同模型重放，仍走 fallback |
| 工具循环防护 | `27ef250111`、`81728c2d69`、`18916a3ae9`、`1a65728d9c` | 新增未解析工具调用连击、参数漂移指纹；`vibe_wait` 默认豁免；会话与 advisor 共用 settings 驱动的 guard |
| 压缩/上下文 | `2c324a70c6`、`e2c57a3455`、`cb321d5337`、`1ac5127d05`、`2952caf73e`、`e5014b6962`、`374ac685a4`、`c2c79dddb3` | 默认触发上限 690K；可配 `summaryMaxTokens`、`handoffTimeoutSeconds`、`v2RetainedMessageBudget`；摘要跨重连恢复且只由最后候选/方法拥有重试；回退模型压缩需主模型可读、跨 provider 切换前先 handoff；snapcompact 归档保留用户原文；上下文笔记按 journal 位置注入 |
| 空闲投递/自动化 | `bd8fe16e08`、`355d5521cb`、`95575be824`、`f35dec6ead`、`yield-queue.ts`、`scheduled-prompts.ts` | 1s 空闲窗口合并后台投递；`takeIdle` 提交/丢弃结算；客户端 prompt 可等待 agent 自发 run；新增 `/schedule` 持久化定时 prompt |
| 成本/计费 | `7ec130f963`、`c65b165935`、`aiu-billing.ts`、`session-spend.ts` | fork/branch 成本从 0 起算并记录基线；子代理树成本按 root session 计；AIU 积分汇总进入会话/状态行/RPC |
| 协议增量 | `modes/rpc/wire/*`、`rpc-types.ts` | 新增 `clear_context`；`logout` 结果增 `remainingSource/signOutError`；state 增 `aiu`；control submit 增 `noop`；bash 增 `exited` |
| 其他 | `todo-tracker.ts`、`judgment/index.ts`、`session-advisors.ts` | todo 推荐语识别（含中文/➡️）、子代理无 todo 不再告警；judge 能力门 `judgeGateOpen/judgeAnswersBoxes`；advisor 单轮内压缩与配额恢复 |

---

## P0-P1-P2 表格

| ID | 项 | 上游落点 | 下游现状 | 优先级 | 理由 |
|---|---|---|---|---|---|
| A-1 | 恢复不重放已启动工具调用 / 不重复 spawn 子代理 | `session/turn-recovery.ts:185 failedTurnStart`、`:3794 retry(...,{replayTools})`、`session/agent-session.ts:14785 restoreInterruptedTurn`、`session/messages.ts RESTORED_SUBAGENTS_MESSAGE_TYPE`、`task/restore.ts` | **缺失**：`ide/chat/restoreInterruptedTurnCore.ts` 仅有 checkpoint 文本/结构恢复；无 started-tool/replayTools 语义，无 restored-subagents 通知 | P0 | 恢复重放会重复执行已开始的写文件/命令或二次 spawn 子代理，产生副作用重复与成本翻倍 |
| A-2 | 签名内容拒绝短路重试/回退/压缩 | `packages/ai/src/error/flags.ts isSignedContentRejection`（含 `compaction_content_mismatch`）、`session/turn-recovery.ts` 多处调用 | **缺失**：`core/llmErrorClassifyCore.ts`/`ide/session/providerRefusalCore.ts` 无该分类；grep 无 `compaction_content_mismatch` | P0 | Anthropic 400 不可变思考/签名内容不匹配时，同请求重试/换凭据/换模型/压缩都必然再次失败，烧钱且卡死回合 |
| A-3 | 未解析工具连击 + 参数漂移的工具循环检测 | `packages/ai/src/utils/tool-call-loop-guard.ts`、`agent/src/agent-loop.ts`（上报 `unresolvedToolCallIds`）、`session/stream-guards.ts`、`session/settings-tool-call-loop-guard.ts`、`session/settings.ts`（`wait`+`vibe_wait` 豁免） | **部分/缺失**：`ide/chat/ideToolCallLoopGuard.ts` 只比较“完全相同的 args/name 集合”，无 unresolved、无漂移指纹、无 `kind`、无 alias 豁免 | P0 | 模型反复调用不存在工具或参数轻微漂移时会无限循环（上游实测 152 轮），下游现有 guard 第一轮就 reset |
| B-1 | 重试回退期间压缩仍对主模型可读 | `session/turn-recovery.ts:2084 retryFallbackPrimary`、`session/session-maintenance.ts:747 #compactionSettings` | **缺失**：`compactionMethodOrderCore.ts` 无 reader/active fallback 感知；`remoteCompactionReplayCore.ts` 只有回放判定 | P1 | OpenAI Responses 回退模型写出主模型不可读的 native 压缩后，主模型恢复时会重读压缩后全部历史，成本/上下文暴涨 |
| B-2 | 跨 provider 切换前先 handoff / 判断越窗 | `modes/controllers/selector-controller.ts`、`session/agent-session.ts:16733 switchOverrunsNativeCompaction`、`session/session-maintenance.ts:4867 overrunsNativeCompaction`、`:1506 handoffForReader` | **缺失**：`compactionReplayCore.ts` 对不可回放只降级为文本摘要；无切换前压缩/单次 handoff | P1 | 切到不能读 native 压缩且窗口装不下后续历史的模型时，会直接超窗或丢失上下文 |
| B-3 | 摘要重试归属（跨重连恢复、预算不叠乘） | `session/session-maintenance.ts:6386 summaryRetry`、`packages/agent/src/compaction/compaction.ts oneshotRetry` | **部分/缺失**：`ideChatService.generateHistorySummary/extendHistorySummary` 有单次 one-shot 重试，但无“仅最后候选/方法拥有重试”的归属控制 | P1 | 外层候选/方法重试与内层摘要重试相乘会放大请求数，且失败前缀会重复已成功的历史摘要请求；网络重连期易整体失败 |
| B-4 | snapcompact 归档旁保留用户原文（retained prompts） | `session/session-context.ts:262 retainedUserTextBlock`、`:715 retainedPrompts`、`session/context-settings.ts:327 v2RetainedMessageBudget`、`packages/agent/compaction/messages.ts retainedPrompts` | **缺失**：`contextEntries/types.ts`/`sessionContextCore.ts` 的 compaction 只有 summary；`snapcompactReaderViewCore.ts` 无文本旁注；grep 无 `retainedPrompts` | P1 | 归档帧会丢弃中段原文，用户的关键指令可能只剩图片/模糊摘要；下游文本线读取方尤其丢信息（与 07 号 T5 重叠，需合并实施） |
| B-5 | 上下文笔记按 journal 位置注入 | `session/session-context.ts` `notesAt`/`buildSessionContext`（`7e6868be36`/`c2c79dddb3`） | **缺失/部分**：`ide/session/contextNotesCore.ts` 只有读写与分段；未见自动注入/按 journal 定位逻辑，笔记仅在工具 `context_notes` 读写 | P1 | 固定头插会破坏前缀缓存（每次笔记写入使全部后续消息字节变化），恢复后也改变历史顺序；迁移到 journal 位置可保缓存 |
| B-6 | 空闲投递窗口 + `takeIdle` 合并 + 准入优先 | `session/agent-session.ts:694 IDLE_DELIVERY_WINDOW_MS`、`:2058 foldIdleDeliveriesIntoPrompt`、`session/yield-queue.ts:185 takeIdle`、`session/irc-bridge.ts` | **部分**：`ide/chat/asyncYieldQueue.ts` 仍是逐条 settlement、无 `takeIdle`、无 1s 窗口；`ideChatQueue` 无“准入 prompt 优先于空闲投递” | P1 | 同时到达的后台任务/通知会各起一轮，成本高且打断用户；投递与用户 prompt 竞争会产生额外空转 |
| B-7 | `/schedule` 定时 prompt | `session/scheduled-prompts.ts:100 PromptScheduler`、`:83 readScheduledPrompts`、`SCHEDULED_PROMPTS_CUSTOM_TYPE` | **缺失**：grep 无 scheduled prompt/scheduler | P1 | 高价值自动化能力；持久化快照+重置宽限+忙时重试可直接复用到下游 | 
| B-8 | 默认压缩触发 690K 上限 | `packages/agent/src/compaction/compaction.ts DEFAULT_THRESHOLD_CEILING_TOKENS=690_000`、`session/model-compaction-threshold.ts resolveTrigger`、`session/context-settings.ts` 默认文案 | **部分**：`ide/chat/modelCompactionThresholdCore.ts` 用“档位 0.85×有效窗口”，1M 窗口约 850K，无 690K 上限 | P1 | 1M 级窗口按 85% 压缩会让单轮成本随绝对长度上升；与 `/models` 展示/设置文案需一致（07 号已登记，协同） |
| B-9 | 摘要/交接可配置上限与超时 | `session/context-settings.ts:251 handoffTimeoutSeconds`、`:307 summaryMaxTokens`、`session/session-handoff.ts:93` | **缺失**：`prompt/compactionSettings.ts` 只有固定 `MAX_SUMMARY_TOKENS`，无 handoff 超时设置 | P1 | 慢本地模型 handoff 无墙钟上限会卡住自动维护；大窗口摘要预算不可调，影响压缩可读性/成本 |
| B-10 | 传输层重试耗尽仍走 fallback | `session/turn-recovery.ts`（`RetriesExhausted` 分支、`transportRetriesExhausted`） | **缺失**：grep 无 `RetriesExhausted`；下游 retry 以自身 attempt 计数为主 | P1 | transport 已耗尽该模型重试后，若直接终止会错失 fallback；同模型再重放则浪费预算 |
| B-11 | 推理拒绝跨 resume 持久化 | `session/provider-refusal.ts refusedDemotedReasoning`、`turn-recovery.ts omitsDemotedReasoning` | **部分**：`ide/session/providerRefusalCore.ts` 记录拒绝，但无“恢复后省略其他模型 reasoning”的会话级恢复 | P1 | 每次重启都会再次携带其他模型 reasoning 并重复付费被拒；对 Claude/网关 id 尤甚 |
| B-12 | 失败尾裁剪包含合成 tool result | `turn-recovery.ts:3583 #stripFailedAssistantTail`、`:185 failedTurnStart` | **缺失**：`restoreInterruptedTurnCore`/`retryRecoveryCore` 无按尾组合删除逻辑 | P1 | 失败 assistant 尾后跟合成 result 时，只删一条会留下非法 tool result 序列，续跑被拒或重放 |
| B-13 | fork/branch 成本基线与 AIU 汇总 | `session/session-spend.ts`、`session/aiu-billing.ts`、`session/session-entries.ts forkBaseline`、`task`/`thread` 成本归属 | **缺失**：grep 无 `SessionSpend/forkBaseline/AiuTotals`；下游成本展示为自有字段 | P2 | 影响成本显示与 fork 语义，不影响主循环正确性；若下游要展示 AI 积分需新增协议字段 |
| B-14 | RPC 协议增量 | `modes/rpc/wire/{commands,frames,state}.ts`、`rpc-types.ts` | **缺失**：grep 无 `clear_context`/`SessionAiu`；下游 worker 协议为自研 op 帧 | P2 | 纯增量：`clear_context`、logout 结果字段、`aiu`、control `noop`、bash `exited`；仅当直接消费 OMP RPC 才需要 |
| B-15 | advisor 单轮内压缩 / 配额恢复 | `session/session-advisors.ts` `#maintainAdvisorContextMidRun`、`#watchAdvisorQuotaRecovery` | **部分**：`ide/advisors` 只有上下文装配/名单，无评审中压缩/配额恢复 | P2 | 评审员是可选自动化，长评审会超窗；与主会话压缩解耦 |
| B-16 | 计划/目标 prompt 渲染器迁移 | `prompts/*` handlebars→jinja（`6f4420a6e5`）、`goal-*`/`plan-mode-*`、`compress` 的 `tagged()` | **不适用/缺失**：下游目标/计划 prompt 为 TS 模板；无同名 md 渲染链路 | P2 | 若继续用 OMP worker 的 prompt 则由 worker 升级覆盖；TS 内核无需跟随语法迁移 |
| B-17 | todo 推荐/提问判定增强 | `session/todo-tracker.ts` `RECOMMENDATION_RE`（中文/➡️/recommended:）、子代理无 todo 不告警 | **部分**：`ide/chat/awaitingUserAnswerCore.ts` 有中英文推荐识别，但缺 `➡️`/`recommended:` 形态；eager todo 告警路径未对读 | P2 | 影响提问回合判定与 todo 提醒，非破坏性 |

> 说明：A-3、B-4、B-8 与 `phase11-07-agent-memory-compact.md` 的 P0/P1 存在重叠（07 从 `packages/agent`/`packages/ai` 源包角度登记）。本文件补充的是 **coding-agent 会话层落点与下游 TS 内核接线**，实施时应合并任务卡，避免重复改造。

---

## 破坏性与协议变更

1. **配置破坏性**：`images.autoResize` → opt-out `images.noAutoResize`（`25fed5306c`），迁移会直接删除旧键且不继承值；下游未见 `images.*` 设置暴露（02 号已登记为 P2 风险），worker 升级时需确认附件路径。
2. **压缩默认行为**：默认触发从“窗口减 reserve / 85%”变为 **兜底上限 690K**；只改默认，配置百分比/固定值/baseWindow 不受影响。`/models` 预览改为 fixed 690K（`model-compaction-threshold.ts`）。
3. **压缩消息 schema 增量**：`CompactionSummaryMessage` 新增可选 `retainedPrompts?: TextContent[]`、`liveVoiceOpen?`；`session-context` 将 retained prompts 注入 summary 与 blocks 之间。序列化/脱敏（`secrets/message-transform.ts`）已覆盖，下游自有消息 schema 需同步才不丢字段。
4. **恢复协议增量**：新增 custom message type `restored-subagents`（`display:false`），恢复时按 `task` 调用对应子代理 id；下游会话持久化如只认识既有 customType，可能把它当未知消息丢弃。
5. **语音/实时增量**：`LIVE_DELEGATION/ LIVE_ENDED` 与 `duringLiveCall` 标记进入消息转换，压缩摘要携带 `liveVoiceOpen`；下游若复刻消息转换需处理 scope 连续性。
6. **RPC 增量（非破坏）**：`clear_context`（复用 session id/title/model/settings，busy 时 `session_busy`）、`logout` 结果可选字段、state `aiu`、control submit `noop`、bash `exited`。
7. **重试语义**：`RetriesExhausted` 允许进入 fallback 但绝不重放同模型；`signed content rejection` 直接结束恢复。下游若只按 `retriable` 布尔判断会与上游分化。
8. **fork/branch 成本**：header 新增 `forkBaseline`，fork 后成本展示从 0 起算；子代理 registry 的 `rootSessionId` 迁移，影响统计与成本归属。

---

## 下游映射与冲突

| 关注点 | 下游文件 | 冲突/缺口 |
|---|---|---|
| worker 版本 | `build/ide-tool-poc/package.json`（19.2.1）、`build/omp/package.json`、`scripts/bundle-ide-tool.mjs` | 核心运行时行为大多在自研 TS 内核，不能只靠升级 worker；升级另需 natives/Bun 矩阵验收（10 号证据已列） |
| 续跑/恢复 | `ide/chat/restoreInterruptedTurnCore.ts`、`retryRecoveryCore.ts`、`turnCheckpointStore.ts`、`ide/subagents/*` | 下游是 checkpoint/runEpoch 模型，无 branch entry 对齐；要判定“已启动”需用工具调用已落盘结果 + 子代理 registry，和上游 `failedTurnStart` 的合成结果判定不同 |
| 重试/错误 | `core/llmErrorClassifyCore.ts`、`ide/session/providerRefusalCore.ts`、`ide/chat/autoRetryGateCore.ts` | 需新增签名内容拒绝分类与 `RetriesExhausted` 语义；注意不要把普通 400 都判为不可恢复 |
| 工具循环 | `ide/chat/ideToolCallLoopGuard.ts`、`ideChatService` 轮末记录、`turnPrimitives` | 下游 guard 的 API 接收整轮 calls，需在轮末补 `unresolvedToolCallIds` 与 assistant 文本指纹；unknown tool 可能在下游执行层提前失败，信号来源要确认 |
| 压缩方法/回退 | `ide/chat/compactionMethodOrderCore.ts`、`compactionReplayCore.ts`、`nativeCompaction/*`、`ideChatService` 压缩编排 | 方法序列是纯函数、无模型/active fallback 入参；新增“reader-aware 过滤”要传入主模型与回退链，且不能影响 `/compact <mode>` 的显式 pinned 链 |
| 压缩摘要/设置 | `ide/chat/compactionBudgetCore.ts`、`prompt/compactionSettings.ts`、`ideChatService.generateHistorySummary` | 下游摘要预算独立（固定 4000/200k 字符口径），与 `summaryMaxTokens` 不是一一对应；迁移需先统一 token 口径 |
| snapcompact | `ide/chat/chatContextCore.ts`（载荷）、`contextEntries/types.ts`、`snapcompactReaderViewCore.ts`、`ai/tools/ide/IdeToolWorkerClient.ts` | worker `snapcompact` 返回结构无 `retainedPrompts`；如由 worker 生成需同步协议，若由 TS 生成需改持久化 schema 与视图 |
| 上下文笔记 | `ide/session/contextNotesCore.ts`、`chatContextCore.ts`、`contextEntries/buildContext.ts` | 下游目前只有工具读写，无自动注入；若加自动注入，应走 journal 位置且与 stablePrefix/freezer 协同，避免缓存失效 |
| 空闲投递 | `ide/chat/asyncYieldQueue.ts`、`ideChatQueue.ts`、`ideChatService` 队列编排 | 下游队列是逐消息结算；改成 `takeIdle` 会改变“后台任务完成即起 turn”的时序，需回归“用户中断抑制自动续跑”“work pool 停放” |
| 定时 prompt | 无对应 | 需新增持久化 custom entry、定时器、忙重试与取消命令；注意重启后“仅可见宿主才武装定时器” |
| 成本/AIU | `ide/chat/turnPriceResolution.ts`、`ide/session/*`、状态行 | 下游成本字段与 fork 语义不同；新增 AIU 需协议/持久化双改 |

**主要冲突点**

1. 下游“会话上下文”由 `contextEntries` + `chatContextCore` 重写，而 OMP 的 `buildSessionContext` 直接按 branch 重建；迁移 `retainedPrompts`/notebook 位置时不能只改渲染，需同改持久化与发送路径。
2. 下游工具循环 guard 在轮末只看 args；unresolved 需要 agent loop 在执行前报告“工具不存在”，下游执行层是否已丢弃该信号需先确认，否则会退化为“对普通失败工具误判”。
3. 下游压缩编排的 `methodOrder` 为纯函数且被 `/compact` 复用；新增回退/reader 约束必须显式区分“自动维护”和“用户指定模式”，否则会改变手动压缩语义。
4. 恢复路径下游以 checkpoint 为主，`replayTools:false` 需要和“哪些调用已真正执行”对齐；子代理恢复还涉及 `subSessionLifecycle`/`AgentRegistry`，不能用单一 branch 判定。
5. 空闲窗口是全局时序改动，会和 `ideChatQueue` 的中断/暂停/工作池机制交叉，必须加开关或至少隔离默认值。

---

## 建议任务卡

### 任务卡 1（P0）恢复语义：已启动调用不重放、子代理不重复 spawn
- 目标文件：`src/main/utils/aiRuntime/ide/chat/restoreInterruptedTurnCore.ts`、`retryRecoveryCore.ts`、`ide/chat/ideChatService.ts`（恢复入口）、`ide/session/subSessionLifecycleCore.ts`、`ide/chat/turnCheckpointStore.ts`。
- 实施要点：
  - 在 checkpoint/工具轨迹中记录“已启动/已产生结果”的 tool call id；恢复时 `replayTools=false` 的批次生成隐藏 `restored-subagents`（或等价）context 消息，绝不再次执行。
  - 子代理续跑以 registry 的 `rootSessionId`/任务 id 对齐，恢复后只 `wait`，不重新派发。
  - 失败 assistant 尾裁剪需连同其后的合成 tool result 一起删除。
- 验收：jest 覆盖“已启动 write/bash 不重放”“已 spawn 子代理不二次 spawn”“失败尾+合成结果整体删除”“未启动批次仍可整批重放”。
- 冲突风险：下游 checkpoint 与 OMP branch 模型不同；子代理恢复路径与现有 `runEpoch` 清理逻辑交叉，需回归 `/restart`、崩溃恢复、用户中断三条路径。

### 任务卡 2（P0）签名内容拒绝与传输重试耗尽
- 目标文件：`src/main/utils/aiRuntime/core/llmErrorClassifyCore.ts`、`ide/session/providerRefusalCore.ts`、`ide/chat/autoRetryGateCore.ts`、`ide/chat/ideChatService.ts`（重试决策）。
- 实施要点：
  - 新增 `signedContentRejection` 分类：Anthropic 400 + 不可变 latest thinking 文本 / `compaction_content_mismatch`，命中后禁止同请求重试、换凭据、fallback、压缩。
  - 新增 `retriesExhausted` 传输标记：禁止同模型重放，但允许 fallback 链继续；终止文案不要伪造“本层重试 N 次”。
- 验收：jest 覆盖“400 签名拒绝只请求一次”“跨凭据/跨模型不重试”“传输耗尽后仍走 fallback”“普通 400 仍按可恢复策略”。
- 冲突风险：下游 `providerRefusalCore` 的优先级（内容拒绝/限额/鉴权）需保序；不要把普通安全拒绝误归为签名拒绝，否则会阻止合法 fallback。

### 任务卡 3（P0）工具循环：未解析连击与参数漂移
- 目标文件：`src/main/utils/aiRuntime/ide/chat/ideToolCallLoopGuard.ts`、`ideChatService`（轮末记录）、`ide/chat/ideToolLoadModeCore.ts`（unknown tool 判定）。
- 实施要点：
  - guard 输入增加 `unresolvedToolCallIds`、assistant 文本指纹；连续 N 轮全为未解析调用 → `unresolved_tool_call` 重定向；参数数字漂移但文本重复 → 计为重复。
  - 路径/URL/分页类参数保持逐字，避免合法 sweep 被误判；默认豁免 `wait`，有 `vibe_wait` 等价工具时同步豁免。
- 验收：jest 覆盖“每轮换不存在的工具名/参数仍触发”“路径参数变化不触发”“中文/文本叙述变化不触发”“exempt 工具不触发”。
- 冲突风险：下游执行层可能在进入 guard 前已把 unknown tool 转成普通错误；需确认信号可用性；与 07 号 T2 合并实施。

### 任务卡 4（P1）压缩回退可读性、跨 provider 切换与摘要重试归属
- 目标文件：`src/main/utils/aiRuntime/ide/chat/compactionMethodOrderCore.ts`、`compactionReplayCore.ts`、`nativeCompaction/*`、`ideChatService.ts`（压缩编排/模型切换）、`session/sessionContextCore.ts`。
- 实施要点：
  - 自动压缩时若当前是 retry fallback 且主模型不能回放该 native payload，则从方法序列剔除 `remote`（无则退 `soft`）。
  - 模型切换前若目标模型“读不了 native 压缩且窗口装不下后续历史”，先做一次当前模型 handoff；失败仍允许切换。
  - 摘要重试只由“最后候选 + 最后方法”拥有，且重试后抑制外层同因重试，避免预算叠乘。
- 验收：jest 覆盖“fallback→remote 被剔除”“跨 provider 切换先 handoff”“最后候选内重试不叠加”“手动 /compact pinned 链不变”。
- 冲突风险：方法序列被 `/compact` 复用；需显式区分自动/手动。依赖 `canReplayRemoteCompactionFrom` 与模型窗口信息，注意与 02/07 号改造的接口对齐。

### 任务卡 5（P1）空闲投递窗口、takeIdle 合并与准入优先
- 目标文件：`src/main/utils/aiRuntime/ide/chat/asyncYieldQueue.ts`、`ideChatQueue.ts`、`ideChatService.ts`（自动 turn 触发）。
- 实施要点：
  - 增加 `takeIdle(): {messages, commit, discard}`；空闲 flush 走同一结算，释放消息/entry 引用（避免完成任务被长会话持有）。
  - 后台完成/通知/IRC 类投递合并到 1s 窗口；窗口内用户提交时，把待投递项折叠进用户 turn 的首个模型调用，剩余项待 turn 结束再投。
  - 用户打断抑制自动续跑的既有语义保持不变。
- 验收：jest 覆盖“同批 3 个 job 完成只起 1 轮”“用户 prompt 优先并携带待投递”“commit/discard 只生效一次”“work pool/中断停放不回归”。
- 冲突风险：时序改动影响大，建议以设置开关灰度；与 `ideChatQueue` 暂停/排队/重入交叉，需回归多窗口并发。

### 任务卡 6（P1）压缩上下文保真：retained prompts + 笔记 journal 位置
- 目标文件：`src/main/utils/aiRuntime/ide/chat/contextEntries/types.ts`、`chatContextCore.ts`、`ide/session/sessionContextCore.ts`、`ide/session/contextNotesCore.ts`、`ide/chat/snapcompactReaderViewCore.ts`。
- 实施要点：
  - Compaction entry 增加可选 `retainedPrompts`（文本块）；snapcompact 归档时按 budget 从被摘要区间倒序保留用户原文，文本线/图片线都注入。
  - 上下文笔记不再固定头插，按其 journal entry 在 kept 消息中的位置注入；无对应 entry 时紧跟 compaction summary。
  - 预算读取 `compaction.v2RetainedMessageBudget` 等价设置（默认 64K，上限夹紧）。
- 验收：jest 覆盖“图片归档仍保留用户原文”“文本线/图片线都不丢”“笔记位置在 journal 处且缓存前缀不变”“旧会话无字段零漂移”。
- 冲突风险：与 07 号 T5、B-5 重叠，应合并；下游持久化 schema 与 `stablePrefix`/freezer 耦合，改动需回归前缀缓存与恢复。

---

## 未纳入与风险

- **未纳入本轨道**：`tools/`、`extensions/`、`providers/`、`web/`、`ui/`、`modes` 的 TUI 呈现（session-selector 视觉/性能）、`task` 的调度细节（除恢复/成本归属）、`thread` 的服务实现、`eval`/`browser`/`lsp`/`mcp`/`daemon`/`auth`。`packages/agent`、`packages/ai`、`packages/snapcompact` 的源包变化以 07 号为准；`images.*` 与工具 schema 以 02 号为准；RPC width/生成物细节以对应轨道为准。
- **版本风险**：下游 worker 仍 19.2.1，且主聊天内核自研；本文件多数 P0/P1 **不会**随 worker 升级自动生效。worker 升级与 TS 内核回灌须分批，避免一次同时改变工具执行与主循环时序。
- **协议风险**：`restored-subagents`、`retainedPrompts`、`liveVoiceOpen`、`duringLiveCall` 均可能进入会话 JSONL；下游如无对应 schema，升级/回滚时可能丢字段。RPC 增量（`clear_context`/`aiu`）是加法，但下游自研 op 帧不自动兼容。
- **实施顺序风险**：A-1/A-2/A-3 是正确性门禁，建议先做；B-1/B-2/B-3 涉及压缩与模型切换的共享路径，需在 worker 升级前完成接口对齐；B-4/B-5 与 07 号任务重叠，避免双实现。B-6 是时序改动，建议最后做并加开关。
- **验证缺口**：本次只读，未运行单测/构建；上述“缺失/部分”结论来自源码与 grep，落地前需在目标分支补失败用例复现（尤其 A-1 重放、A-2 400、A-3 unknown tool、B-1 fallback 压缩、B-6 投递竞争）。
