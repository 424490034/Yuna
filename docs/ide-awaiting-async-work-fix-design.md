# IDE 等待态钉住 / 中止 / 队列出队 修复设计（参考 omp）

> 状态：**已实施**（S1-S5 / S6-S9 / S10，代码已落盘并过门控；尚未提交）
> 现场依据：生产实例 `yuna.exe`（PID 21516）+ 调试实例（CDP 9223 / Inspector 9230）实测，2026-10-12
> 实施记录见「八、实施记录」「九、常驻后台任务治理」「十、交互底线加固」

---

## 一、现象与现场证据

用户报告的三个现象：

1. **回合结束后过程区壳头永久显示「正在分析…」**，退不出去（无提问卡、回复正文已完整吐出）。
2. **点「停止生成」无法终止**。
3. **底部消息队列行的「终止并发送」点击无反应**。

现场取证（已完成，只读）：

- 本机在跑两个实例：生产 `yuna.exe`(21516) 与它拉起的调试 Electron（34092，CDP 9223 / Inspector 9230）。
- `cmd.exe /d /s /c "pnpm start:debug:ide"` 的父进程是 `yuna.exe`(21516)，与服务端工具派生的
  `cmd.exe /d /s /c "node …forensic.mjs"` **形态完全一致**（Node `shell:true` 一次性派生）→ 该常驻调试实例
  是「应用内工具调用（run_command）」起的后台命令，而非交互式终端所起。
- 同一条 run_command 通道已被本会话现场复现：取证脚本超 60s 被自动转后台，回执
  `[command backgrounded: id=job_mv4s43p5_15]`，随后结果以新消息（`[async-result]`）回投。
  **它结算了所以能退出；换成永不退出的常驻进程，这条回投永远不会发生。**
- 取证时刻聊天面板为**空闲态**（发送键 `ref-send-btn`、无 preflight 壳、无提问卡），且 `start:debug:ide`/`vite`
  进程链已消失 → 该后台任务已结算，故此刻不再复现。

---

## 二、根因（三条链，均带代码位置）

### 共同骨架：一个布尔承担了三种语义

渲染层只有一个 `awaitingReply`，它同时代表：

- (a) **本回合模型正在生成**（流式）；
- (b) **回合已结束但仍在等后台任务/后续轮**；
- (c) 队列可否出队（主进程侧的齐活判定）。

(a)(b) 被合并进同一个渲染开关 `agentOrPlanStreaming`，于是「等后台」被画成「正在分析」。

### D1 等待态被钉住（现象 1）

```
ideChatService.ts:11309   const awaitingAsyncWork =
                            hasRunningAsyncJobsForThread(threadId) || hasPendingFollowUps(threadId);
ideChatService.ts:11317   pushIdeChatEvent(... { type:'done', ...(awaitingAsyncWork ? {awaitingAsyncWork} : {}) })
useStreamingChat.ts:1287  if (payload.awaitingAsyncWork === true) {
useStreamingChat.ts:1290      rt.setAwaitingReply(true); rt.setStreamingThreadId(payload.threadId);   // ← 重新钉住
AgentChatPanel.tsx:1633   const agentOrPlanStreaming = (agent||plan) && awaitingReply && isLast;
ChatMarkdown.tsx:829/831  <AgentPreflightShell liveTurn={showAgentWorking} phase={liveWork ? 'thinking':'done'}>
AgentPreflightShell.tsx:154  const isPending = liveTurn && phase !== 'done';
AgentPreflightShell.tsx:156  headLabel = t('agent.preflight.working')   // messages.zh-CN.ts:2538 = 「正在分析…」
```

**结论**：线程上只要存在「运行中」的后台命令任务，**每一轮 done 都会把 UI 重新钉回「正在分析…」**；
若该任务是 dev server 之类永不结算的常驻进程，就是永久钉住。同一时刻发送键被切成「停止生成」
（`ChatComposer.tsx:167 / 317`），用户须先手动停止才能继续发送，而下一轮末端又会钉回去。

次要同族：`useStreamingChat.ts:256 adoptRunningAgentTurn` 会在每次载入消息时，把「会话快照里仍有
running 子 agent」的线程重新激活等待态（同类卡住可从这条路复发）。

### D2 队列永久不出队（现象 3）

```
chatRpc.ts:1958-1990  isThreadFullyIdle(threadId)          // 出队唯一放行条件，默认拒绝
                        ├─ isIdeChatRunning / isTeamSessionRunning
                        ├─ hasRunningAsyncJobsForThread      ← 常驻后台命令把这里永久堵死
                        ├─ hasPendingFollowUps
                        ├─ hasActiveSubAgentTaskForThread
                        ├─ 挂起交互门（审批/提问/输入/错误上限）
                        └─ 会话快照条目仍 running / waiting_input
chatRpc.ts:2093       attemptDrain → if (!isThreadFullyIdle(threadId)) return;   // 早退
chatRpc.ts:2020-2023  scheduleQueueDrain 仅对「运行态尚未摘除」重试（后台任务类阻塞不重试）
chatRpc.ts:2067       看门狗每 2s 走 attemptDrain → 同样被 isThreadFullyIdle 挡住
chatRpc.ts:4015-4041  queue:terminateAndSendHead：无运行轮时 → scheduleQueueDrain(threadId)
```

即：**当「UI 显示正在分析」但主进程其实没有运行轮时，点击「终止并发送」只会走
`scheduleQueueDrain`，而该线程被同一个后台任务堵在 `isThreadFullyIdle` 之外 → 必然无反应。**

失败还被静默吞掉：

- `useBottomQueueActions.ts:96-103` 丢弃 `terminateAndSendHead()` 的 boolean 结果；
- `usePendingQueue.ts:182-194` 拿不到状态就 `return false`，无 toast；
- 主进程 `{ok:false, error:'no-head'}`（`chatRpc.ts:4023-4025`）也没有对应提示。

### D3 「停止生成」无法终止（现象 2，部分验证，需现场复核）

已核实：

- `abortActiveStream`（`useStreamingChat.ts:671-693`）**以 `rt.currentId` 为目标**，且在 `currentId` 为空时
  **直接 return**（678-681）；`awaitingReply` 是**窗口级单布尔**，而 `awaitingAsyncWork / streamingThreadId`
  是**按线程**的 → 停止按钮打的可能不是「真正在等」的那个线程。
- 主进程侧其实是完备的：`chatRpc.ts:4043-4053 chat:abort` → `ideChatService.ts:9211-9232 abortIdeChat`
  会 abort 回合、解锁全部挂起交互门、停子 agent、**`cancelIdeAsyncJobsForThread`（注释明确：防 dev server
  等长驻子进程脱离用户掌控）**、丢弃待投递 async_result，并有 `scheduleAbortReconcile` 兜底。
- 渲染层**没有任何「中止已受理」的回执事件**，只能本地乐观 `setAwaitingReply(false)`
  （`useStreamingChat.ts:691-692`）；而 `done(awaitingAsyncWork)`、`async_job_update(kind!=='job_settled')`
  （754-782）、`queue_dispatched`（783-795）都会把等待态重新置真。

**待复核（方案第一步）**：拉起 `start:debug:ide`，在「被后台任务钉住」的会话上点停止，采集
（a）`rt.currentId` 与被钉线程是否一致；（b）abort 后是否收到任何把等待态重新置真的事件。
未复现前不对 D3 下最终结论（不排除表现为「停了又被拉回」而非「主进程中止失败」）。

---

## 三、omp 对照（可借鉴的机制）

omp 同样存在「回合结束但等后台」的独立状态，且**同样保持运行态显示**（TUI 不拆 loader，
`modes/controllers/event-controller.ts:2236-2251`，注释：“The OSC 7501 record stays `working`: the run is not
over, it resumes or settles without the user.”）。差别在于它有一整套**退出/忽略通道**与我们缺少的**分层状态**：

| 机制 | 位置 | 要点 |
|---|---|---|
| 回合内生成态 | `packages/agent/src/types.ts:991-1002` | `AgentState.isStreaming`，与「等后台」分离 |
| 等后台态 | `packages/coding-agent/src/session/agent-session.ts:2934-2949` | `#hasPendingAsyncWake()`：运行中 job / 待投递 delivery / yield 队列三腿 |
| 对外标志 | `session/agent-session.ts:4495-4503`、`5009-5021` | `agent_end { isTerminal:false, awaitingAsyncWork:true }` |
| 静默判定 | `modes/rpc/rpc-session-settle.ts:43-51` | `!isStreaming && !hasAdmittedSubmission && queuedMessageCount===0 && !hasPendingAsyncWork() && !scheduledTurn` |
| 显式取消 | `async/job-manager.ts:446-454 / 608-618` | `cancel(id)` / `cancelAll(filter, reason)` |
| **投递抑制**（忽略） | `job-manager.ts:527-557 / 559+ / 1043-1045` | `watchJobs/unwatchJobs`、`acknowledgeDeliveries`、`isDeliverySuppressed`；被抑制 job 在等待屏障里**跳过**（`waitForOwnerJobs({excludeSuppressed:true})` `672-691`） |
| 会话级批量取消 | `session/agent-session.ts:2908-2921` | `#cancelOwnAsyncJobs` 挂 dispose / newSession / reset / 迁移路径 |
| 等待循环出口 | `modes/controllers/event-controller.ts:2272-2305` | `superseded() = runEpoch 变化 \|\| session 变化 \|\| session.isStreaming` |
| 中止 | `session/agent-session.ts:9607-9702`、`agent.ts:1515-1521`、`2156-2167` | `abort()` → finally 必清 `isStreaming/abortController/runningPrompt`（终态保证） |
| 中止+改发 | `modes/rpc/rpc-mode.ts:1931-1948`（`abort_and_prompt`）、`1921-1929`（`abort_and_restore_queue`） | 先 abort 再发/撤回队列；本轮不自动取队首 |
| 队列插队 | `rpc-mode.ts:1908-1913`（`promote_queued_message`） | 把 follow-up 提升为 steering 以打断当前回合 |
| 输入定序 | `rpc-mode.ts:519-551`（`RpcUserInputGate`） | abort 帧令其之前被接受的输入失效 |
| 队列单一真源 | `packages/agent/src/agent.ts:425-446 / 1410-1517` | steering / followUp 队列在 agent-core，session 只派生展示 |

**关键差异（我们的缺口）**：

1. omp 把「生成中」与「等后台」**分层**（isStreaming vs awaitingAsyncWork），UI 语义可分开表达；我们把二者
   合并为 `awaitingReply` → 壳头只能显示「正在分析…」。
2. omp 对 running job 有 **cancel / delivery-suppress** 两条显式退出通道，且被抑制的 job **不阻塞**静默判定；
   我们只有「中止整轮」一条路，且队列齐活判定把「运行中后台任务」当作硬阻塞源。
3. omp 的中止有**终态保证 + 显式帧回执**（prompt_result `aborted`），我们中止后渲染层只靠本地乐观清位。
4. omp 的 `abort_and_prompt` 语义是「发帧内消息」，不做隐式取队首；我们的「终止并发送」是隐式取队首，
   却把失败静默掉。

---

## 四、修复方案

### S1 拆分等待态（对齐 omp 分层）— 解决现象 1

- 渲染层新增**按线程**的 `awaitingAsyncWorkByThread`（或 runtime 级 `asyncWorkThreadId`）：
  - `done.awaitingAsyncWork === true` → 置位；
  - `queue_dispatched` / `async_job_update(kind==='async_result'|'steer')` / 新一轮 `done` → 清除。
- `agentOrPlanStreaming` 改为 `awaitingReply && !isAwaitingAsyncWorkForCurrentThread`
  （对齐 omp「只有 isStreaming 才算生成中」）。
- 壳头新增文案分支（i18n 新 key，如 `agent.preflight.awaitingAsyncWork` →「后台任务运行中，等待结果…」），
  **不再**显示转圈「正在分析…」；发送键回到「发送」。
- 保留 in-flight 路由与消息重载（后台结果仍能折入，能力不减），仅拆分渲染语义。

### S2 提供显式退出/忽略通道（对齐 omp cancel + suppress）— 解决现象 1/3

- 新增「停止等待后台任务」入口（或在停止生成里带上该语义）：对当前线程
  `cancelIdeAsyncJobsForThread` + `dropAsyncResultsForThread` + 清 `awaitingAsyncWorkByThread`。
- 主进程在取消后**必须回执**（`job_settled(cancelled)` 已有通道，复用或新增 `chat:awaitingAsyncWorkCleared`），
  渲染层据回执收敛，不再依赖本地乐观清位。
- 可选（对齐 omp 抑制语义）：把「已被模型 `job_status` watch/消费」的 job 从 pending 中排除。

### S3 队列不再被后台任务永久阻塞 — 解决现象 3

两种口径（**待拍板**）：

- **S3-a（严格对齐 omp）**：`isThreadFullyIdle` 保持「运行中后台任务 = 阻塞」，但给队列面板提供显式通道：
  点击「终止并发送」先取消该线程后台任务（S2）再出队，并在取消失败时给出可见反馈。
- **S3-b（放宽）**：把「后台任务未结算」从**用户显式点击**触发的出队路径中降级为非阻塞（后台结果到达仍走
  follow-up 排队折入），齐活判定对两类来源区分开关。

配套（两种口径都必做）：`terminateAndSendHead / remove / take / reorder / pause` 的失败一律回吐
**可见反馈**（toast），禁止静默 `return false`（`useBottomQueueActions.ts` / `usePendingQueue.ts`）；
主进程 `no-head` 等错误码映射为 i18n 文案。

### S4 中止的线程一致性与回执 — 解决现象 2

- 停止按钮目标线程改为：`streamingThreadId ?? currentId`；`currentId` 为空时回落到本窗口路由表里的在流线程，
  **不再静默 return**（`useStreamingChat.ts:678-681`）。
- 主进程 `chat:abort` 补一条显式回执事件（含 threadId + 结果），渲染层据此收敛等待态；
  与 `scheduleAbortReconcile` 兜底形成「回执 + 对账」双保险。

### S5 源头治理（可选，降低复发）

- 长驻服务类命令（dev server / watch）不鼓励走 run_command 自动转后台：工具层对明显的常驻命令给显式提示，
  引导用终端会话或显式 `async`＋告知用户；并在 `formatIdeBackgroundNotice` 文案里声明「此任务不会自动结束」。

---

## 五、测试与验收计划

**实现前（D3 现场复核，必须先做）**

1. 拉起 `pnpm start:debug:ide`（CDP 9223 / Inspector 9230）。
2. 在会话里用 run_command 起一个常驻命令（或直接构造一个不结算 job），确认复现「正在分析…」不退。
3. 在被钉住的会话上点「停止生成」：采集 `rt.currentId`、abort 后到达的事件序列、主进程 `runningTurns`
   与 job 表状态；据实判定 D3 属「打错线程」「被重新拉回」还是「主进程中止失败」。

**jest（TDD，先红后绿）**

- `useStreamingChat`：`done(awaitingAsyncWork)` → 只置 asyncWork 标记，**不**把「本回合生成中」置真；
  `queue_dispatched` 到达时清除该标记。
- `AgentPreflightShell` / `AgentChatPanel` 渲染：asyncWork 等待态下壳头文案为「后台任务运行中…」而非
  「正在分析…」，且发送键为「发送」。
- 队列：主进程 `queue:terminateAndSendHead` 在「有运行轮 / 无运行轮 / 无队首 / 队首 dispatching」四种输入下的
  返回码与后续动作；渲染层失败路径必须触发 toast（断言可见反馈）。
- 中止：`abortActiveStream` 目标线程解析（`streamingThreadId` 优先、`currentId` 兜底、缺失不静默）。

**实机（CDP 9223 + 截图）**

- 复现路径 A：起常驻后台命令 → 回合结束 → 断言壳头为「后台任务运行中…」、发送键可用、可继续发消息。
- 复现路径 B：点「停止等待」→ 断言 job 变 cancelled、壳头收敛、队列可出队。
- 复现路径 C：非空队列 + 运行中回合 → 点「终止并发送」→ 断言中止受理 + 队首派发 + 失败时有可见提示。

**门控**：改动文件 `eslint` + `tsgo -p tsconfig.main.json` / 渲染层项目 tsconfig + 相关 jest 套件；
`pnpm run rules:check`（注释溯源禁令）必须通过。

---

## 六、拍板结论（2026-10-12）

1. **S3 口径** → **S3-a**：保留「运行中后台任务 = 阻塞」的严格静默谓词，只给**显式出口**：
   点「终止并发送」先取消该线程后台任务（并丢弃待投递结果）再出队；取消失败/仍被其它阻塞源挡住时，
   必须回吐可见反馈。
2. **S2 入口形态** → **并入现有「停止生成」一键回收**：一键既中止生成，又取消该线程后台任务、
   清「等后台」标记；不新增独立按钮。
3. **S1 交互** → 等待后台任务期间壳头显示「后台任务运行中，等待结果…」（不再转圈「正在分析…」），
   发送键恢复「发送」，允许用户继续追加消息（走既有 steer / 队列语义）。
4. **D3 前置** → **不复现，直接按候选机制一并修**（线程不一致 + 缺回执）；以 jest 用例 + 实机回归作为证据。

---

## 七、风险

- `awaitingReply` 同时是队列派发、侧栏状态、输入框编辑禁用（`AgentChatPanel.tsx:1739`）等处的判据，
  拆分时必须逐个确认语义，避免「后台等待期间用户消息可编辑」与「结果折入时视图跳变」两类回归。
- 队列齐活判定放宽（S3-b）可能与「后台结果先于用户队列派发」的既有约束冲突
  （`chatRpc.ts:1967-1970` 注释明确），需要保证两类来源的派发顺序不变。
- 取消后台任务会杀掉 dev server 类进程（现有 `abortIdeChat` 已是此语义），需在文案上让用户预期一致。

---

## 八、实施记录（2026-10-12）

### 8.1 改动清单

| 文件 | 改动 |
|---|---|
| `hooks/useStreamingChat.ts` | 新增按线程的「等后台任务」标记（`awaitingAsyncWorkByThread` / `markAwaitingAsyncWork`）；`done.awaitingAsyncWork` 写入标记，`queue_dispatched` / `async_job_update(投递类)` / `error` / 新轮 `beginStream` / 中止清标记；`abortActiveStream` 目标线程改为 `streamingThreadId ?? currentId ?? 唯一在途线程`，无目标时显式反馈（不再静默 return），中止后回收标记 |
| `components/AppMainWorkspace.tsx` | 派生 `awaitingAsyncWork`（按 `currentId`）；订阅 runtime 与 controls runtime 补 `markAwaitingAsyncWork` / `streamingThreadId`；`sharedComposerProps.awaitingReply` 改为 `awaitingReply && !awaitingAsyncWork`（等后台时发送键恢复「发送」）；面板 props 补 `awaitingAsyncWork` 与 `onQueueActionFeedback` |
| `hooks/useAgentChatPanelProps.ts` | 把 `awaitingAsyncWork` 并入 messageGroup、`onQueueActionFeedback` 并入 actionGroup |
| `components/panel/AgentChatPanel.tsx` | `computeAssistantRuntime` 增加 `awaitingAsyncWorkHere` 并把「生成中」判据改为 `… && !awaitingAsyncWorkHere`；preflight row 透传该标记；`useBottomQueuePanel` 传 `onFeedback` |
| `components/panel/ChatMarkdown.tsx` | 新增 `awaitingAsyncWork` 入参并透传给过程区壳 |
| `components/panel/AgentPreflightShell.tsx` | head 文案新增「后台任务运行中，等待结果…」分支（`isPending` 未变，故等待态不转圈） |
| `utils/queueIpc.ts` | `terminateAndSendQueueHead` 改为返回 `{ ok, state } | { ok:false, error? }`（失败不再与「无变化」混同） |
| `hooks/usePendingQueue.ts` / `useBottomQueueActions.ts` / `useBottomQueuePanel.ts` | 透传终止并发送失败结果与错误码；失败时经 `onFeedback` 给出可见提示 |
| `i18n/messages.zh-CN.ts` / `messages.en.ts` | 新增 `agent.preflight.awaitingAsyncWork`、`app.stopAbortNoTarget`、`agent.queueBottomPanel.action.terminateBlocked`、`agent.queueBottomPanel.action.failed` |
| `main/.../ideAsync/chatRpc.ts` | `queue:terminateAndSendHead` 无运行回合时改为先 `abortIdeChat(threadId)`（取消该线程后台任务 / 停子 Agent / 解锁挂起门 / 丢弃待投递结果）再 `scheduleQueueDrain`；新增 `describePersistentDrainBlocker` 只在持久阻塞源（turn / sub-agent / gate / session）时回传 `error:'blocked'`，杜绝静默早退 |
| `__tests__/useStreamingChatMistakeLimit.test.tsx` | 新增「等后台任务标记写入」3 用例（done 带标记 / 普通 done 清除 / queue_dispatched 与 error 清除） |
| `components/panel/__tests__/agentPreflightShell.test.tsx` | 新增壳头文案 3 用例（等后台不转圈 / 生成中仍转圈 / 结束回「分析完成」） |

### 8.2 门控结果

- `pnpm run lint:changed`：**0 errors**（保留 1 条既有 warning：`AppMainWorkspace.tsx` 中 `setComposerSegments` 缺依赖，非本次引入）。
- `pnpm run typecheck`（`scripts/typecheck-split.mjs`）：**exit 0**。
- `npx jest` 三个受影响套件：**3 suites / 19 tests 全通过**。

### 8.3 验证缺口（如实声明）

实机 E2E 的触发条件是「dev 实例里由该实例的 agent 用 run_command 起一个常驻后台命令」——该实例的调试 profile 未配置模型，无法自行构造该轮次；因此**实机侧只做 boot 烟雾与面板渲染复核**，三条复现路径的语义由上述单测 + 代码路径证据覆盖。
下次真实再遇到「回合结束仍显示正在分析…」时，可直接肉眼确认新文案「后台任务运行中，等待结果…」与「发送」键是否如期出现。

**boot 烟雾实测**（`pnpm start:debug:ide`，CDP 9223 / Inspector 9230，改动热更新后直读渲染层 DOM）：

| 观测项 | 实测值 | 判读 |
|---|---|---|
| `document.readyState` / body 文本长度 | `complete` / 4276 | 未白屏，界面完整渲染 |
| 发送键 | `.ref-send-btn` 存在，title=`发送` | 未误判为「进行中」 |
| 会话消息行 | `.ref-msg-row-measure` = 17 | 历史会话正常渲染 |
| 过程区壳 | `.ref-preflight-shell` = 1，其中 `is-pending` = **0** | 回合已结束的壳未停留在 pending |
| 页面是否出现「正在分析」字样 | `false` | 无残留 pending 文案 |
| 调试期 console/perf 日志 | 正常输出（无异常堆栈） | — |

### 8.4 提交状态

本轮改动**未提交**（工作区另有并行在途的审阅卡改动：`ChangeReviewBar.tsx` 等，与本改动在 `AgentChatPanel.tsx` 上重合）。
提交前需与用户确认范围，避免把并行在途工作一并带上。

---

## 九、常驻后台任务治理（S6-S9）

### 9.1 问题

dev server / watcher 这类命令**永不结算**，`job.status` 恒为 `running`，于是：

| 残留 | 位置 |
|---|---|
| 对话状态永久处于「等后台」 | `ideChatService.ts:11314` `awaitingAsyncWork = hasRunningAsyncJobsForThread(...) \|\| hasPendingFollowUps(...)` |
| 队列**自动出队**永久被挡 | `chatRpc.ts:1964` `isThreadFullyIdle` 的「运行中后台任务」判据 |
| 取消入口缺失（8.x 引入的交互缺口） | 等后台时 `awaitingReply=false` → `ChatComposer.tsx:313/317` 的 `is-stop` 按钮消失 |

### 9.2 根因与对照

改造前 `hasRunningJobsForThread`（`asyncJobManagerCore.ts:347`）只判 `status === 'running'`，**没有排除「已被抑制」的任务**——而抑制机制（`isDeliverySuppressed` = 已确认 / 正在盯 / 已消费）本仓库早已具备。

对照参考实现：

| 位置 | 内容 |
|---|---|
| `packages/coding-agent/src/session/agent-session.ts:2934-2949` | `#hasPendingAsyncWake()` 用 `getRunningJobs(...).some(job => !isDeliverySuppressed(job.id))`，被抑制的运行中任务不计入等待屏障 |
| `packages/coding-agent/src/async/job-manager.ts:672-691` | `waitForOwnerJobs({ excludeSuppressed })`：被抑制任务不会唤醒后续轮，静默屏障直接放行 |
| `packages/coding-agent/src/modes/rpc/rpc-session-settle.ts:43-51` | `isRpcSessionSettled` 以 `!hasPendingAsyncWork()` 为条件之一 |

### 9.3 实施清单

| 文件 | 改动 |
|---|---|
| `chat/persistentCommandCore.ts`（新增） | `isLikelyPersistentCommand(command)` 启发式识别 dev server / watcher / 服务类命令（含 `pnpm start:debug:*` 等变体），并排除 `vite build` 等一次性构建 |
| `chat/asyncJobManagerCore.ts` | `IdeAsyncJob` 增 `persistent?`；`register` 增 `persistent?`；opts 增 `longRunningThresholdMs`（默认 10 分钟）；`hasRunningJobsForThread` 改为排除三类——**投递已被抑制 / 已标记常驻 / 运行时长超长命阈值** |
| `chat/ideAsyncJobs.ts` | 新增 `LONG_RUNNING_JOB_ENV` / `DEFAULT_LONG_RUNNING_JOB_MS` / `getLongRunningJobThresholdMs()`；manager 构造传入该阈值；`formatIdeBackgroundNotice(jobId, steer, persistent)` 对常驻服务改文案为「不会自行结束，不要等它」 |
| `chat/ideChatService.ts` | 转后台前 `isLikelyPersistentCommand(input.command)` 识别，登记 `persistent` 并透传给 notice |
| `components/panel/AgentPreflightShell.tsx` | head 由单 button 改为 `div` 容器 + `.ref-preflight-shell-toggle`（折叠触发）+ 条件渲染 `.ref-preflight-shell-stop`（「停止等待」入口，新 `onStopAwaitingAsyncWork`）；新增 `StopIcon` |
| `styles/index.css` | `.ref-preflight-shell-header` 去 button 化；新增 `.ref-preflight-shell-toggle` / `.ref-preflight-shell-stop` 样式；chevron hover 选择器随之调整 |
| `ChatMarkdown.tsx` / `AgentChatPanel.tsx` / `useAgentChatPanelProps.ts` / `AppMainWorkspace.tsx` | 透传 `onStopAwaitingAsyncWork`；AppMainWorkspace 传入 `abortActiveStream`（复用中止链路：取消该线程后台任务 + 丢弃待投递结果 + 收敛等待态） |
| `i18n/messages.zh-CN.ts` / `messages.en.ts` | 新增 `agent.preflight.stopAwaiting`（停止等待 / Stop waiting） |

### 9.4 门控结果

- `npx jest`（4 套件）：**41 tests 全通过**（新增 `persistentCommandCore` 2 例；`asyncJobManagerCore` 抑制/常驻/长命 2 例；`agentPreflightShell` 停止入口 2 例）。
- `pnpm run lint:changed`：**0 errors**（保留 1 条既有 warning：`AppMainWorkspace.tsx` `setComposerSegments` 缺依赖）。
- `pnpm run typecheck`：**exit 0**。
- `pnpm run rules:check`：**PASS**（6701 文件，无注释溯源违规）。

### 9.5 验证缺口与风险

- 实机 E2E 仍需「由该实例的 agent 用 run_command 起一个常驻命令」才能完整复现；本轮实机侧做 boot 烟雾与渲染复核。
- `isLikelyPersistentCommand` 是**启发式**，存在误判：把短命命令误判为常驻会导致其不阻塞出队（队列可能插队）；把常驻命令漏判则退回改造前行为。识别规则集中在单文件，便于后续按实测增补。
- 长命阈值（10 分钟）会让「确实跑很久的一次性任务」在超期后不再阻塞队列；这是有意的取舍（用户可在队列面板手动处置）。阈值可由 `YUAN_LONG_RUNNING_JOB_MS` 覆盖。

### 9.6 实机 boot 烟雾（CDP 9223 直读渲染层 DOM）

首次启动遇到一次开发态引导超时（`ideEntry` 动态 import 未在预算内完成，疑与同机跑 jest/typecheck 抢占有关），重载一次后恢复正常。重载后的实测值：

| 观测项 | 实测 | 判读 |
|---|---|---|
| `document.readyState` / body 文本长度 | `complete` / 4275 | 未白屏 |
| 历史会话消息行 | 17 | 会话正常渲染 |
| 过程区壳数量 / pending 数 | 1 / **0** | 已结束的壳未停留在 pending |
| **`.ref-preflight-shell-header` 的 tagName** | **`DIV`** | head 结构改造生效（原为 button） |
| **`.ref-preflight-shell-toggle` 数量** | **1** | 新的折叠触发区已渲染 |
| **`.ref-preflight-shell-stop` 数量** | **0** | 非等待态不渲染「停止等待」（符合条件式渲染） |
| 壳头文案 | 「分析完成」 | 未误显「正在分析…」/「后台任务运行中…」 |
| 发送键 title | 「发送」 | 非工作中态 |

**未覆盖**：`awaitingAsyncWork=true` 时「停止等待」按钮的实际点击链路（需在真实会话里由 agent 起常驻命令才能构造），由单测覆盖其渲染与回调，实机待下次真实现场复核。
