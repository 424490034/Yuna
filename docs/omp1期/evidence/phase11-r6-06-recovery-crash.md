# R6-06 恢复 / 崩溃 / 中断场景与幂等不变量

- 上游（只读）：`D:\code\oh-my-pi`，基线 `v19.2.1`，目标 `v19.4.0`；`v19.4.1` 已存在但未发布，本次不使用。
- 下游：`D:\code\me\yuan-platform`，分支 `vite`。所有下游行号均以 `git show HEAD:<path>` 为准（工作区存在其他会话改动，不采信工作区版本）。
- 本文只读分析，未修改业务代码、未提交、未对上游安装/构建。
- 关联证据：`phase11-r3-01-tests-agent-core.md`（恢复/重放测试语义）、`phase11-r5-06-session-storage.md`（会话 schema）、`phase11-r5-08-agent-loop.md`（中止/重试语义）。

---

## 1. 结论摘要

1. **上下游恢复模型本质不同**：上游 `v19.4.0` 的 `restoreInterruptedTurn` 会**真正续跑**被切断的轮：为未完成工具补 "outcome unknown" 结果、写 `aborted` 终止记录、调用 `#retry({ replayTools })`，并按 `continuing` 映射复活子代理（`packages/coding-agent/src/session/agent-session.ts:14415`、`:14392`、`:14425`、`:14430`、`:14441`）。下游 `chatRpc` 的启动恢复**只落失败记录并清理检查点**，不自动续跑（`src/main/utils/nodeServer/server/ideAsync/chatRpc.ts:2455`、`:2460`、`:2470`、`:2483`）。这是本场景族所有差异的根源。
2. **下游“已启动”不可判定**：上游用独立且即时落盘的 `tool_execution_start` custom entry 标记“工具已开始”（`packages/coding-agent/src/session/exit-diagnostics.ts:8`、`agent-session.ts:4255`）；下游检查点只有 `structured.parts[].result === '' && success === false`，无法区分“从未开始”与“已开始但结果丢失”（`src/main/utils/aiRuntime/ide/chat/structuredAssistantCore.ts:449`、`:456`）。因此下游**必须新增 `startedToolCallIds` 状态机**（§4、§5）。
3. **检查点本身是弱一致但可幂等**：下游按线程串行写 + 临时文件原子改名（`turnCheckpointStore.ts:31`、`:53`、`:59`、`:60`），存在 1s 节流与 step 末写（`ideChatService.ts:21737`、`:24630`）。哈希幂等键 `threadId+epoch+updatedAt+structured+text+started` 已实现（`restoreInterruptedTurnCore.ts:242`），恢复计划对“已恢复键 / 同内容消息”双重去重（`:279`）。
4. **启动期只恢复一次、且抑制旧队列排空**：检查点恢复后清空 `pendingQueues` 并加入 `interruptedBootThreads`（`chatRpc.ts:2478`、`:2480`、`:2385`、`:5975`），`chat:continue` 对已恢复线程返回 `interrupted-restored`（`:11607`），用户显式 `chat:send` 才解除（`:11262`）。
5. **状态恢复的错误文案已避免“仍在运行”**：下游恢复消息为 `failed` 且正文含“本轮因应用退出中断，已恢复部分产出”（`restoreInterruptedTurnCore.ts:86`、`:123`）；子代理 running/waiting_input 在重启时收敛为 `failed` 且 `result='应用重启导致任务中断'`（`subAgentCore.ts:715`、`:732`），**不会**声称仍在运行。
6. **`v19.2.1 → v19.4.0` 的恢复新增点**：`restoreInterruptedTurn(continuing)` 新增 `ContinuingSubagents`（`exit-diagnostics.ts:116`、`:122`）、`SESSION_ACTIVATION_CUSTOM_TYPE`（`:11`）、隐藏通知 `restored-subagents`（`agent-session.ts:14432`、prompts/system/restored-subagents.md），以及任务执行器把 `INTERRUPTED_TURN_ERROR` 归类为可恢复 `shutdown`（`task/executor.ts:1850`）。下游均无对应实现。

---

## 2. 故障注入点清单

> 场景编号 `S1..S15`。每条给出：崩溃窗口 → 现有下游行为（证据）→ 不变量（§3 ID）→ 幂等键 → 恢复动作 → 通知文案 → 测试（§7 T ID）。"未确认"单列于 §8。

### S1 工具调用已宣告（pushTool）但尚未开始执行前崩溃

- 崩溃窗口：模型流完成 tool-call（`ideChatService.ts:25039` `pushTool`）之后、SDK 真正执行工具之前；检查点未 flush（下一次 flush 在 `text-delta` 或 step 末，`:24948`、`:24630`）。
- 现有行为：检查点可能完全不含该 tool part；若含，则 `result='' && success=false` 与“已执行未回结果”不可区分。
- 不变量：**I3**（未 started 可重放）。
- 幂等键：`toolCallId`（未 started 时不占用幂等键）。
- 恢复动作：允许模型重新发起同一调用；不得为它合成“已执行”结果。
- 通知文案：仅当整轮无产出时 `（中断轮未产出可读文本）\n\n[本轮因应用退出中断，已恢复部分产出]`；不得提及该工具“已执行/仍在运行”。
- 测试：T1、T2。

### S2 工具已开始执行、结果未返回时崩溃（含审批通过后执行中）

- 崩溃窗口：工具 `execute` 已产生副作用（写文件、起进程、发请求），结果未 `fillResult`（`structuredAssistantCore.ts:601`）。
- 现有行为：检查点无 `startedToolCallIds`，`result=''` 属歧义（S1 同形）；恢复后若自动续跑会**重放有副作用的调用**。
- 不变量：**I2**（已 started 至多一次，绝不自动重放）。
- 幂等键：`toolCallId`（started 集合成员）。
- 恢复动作：写 settlement `started=true`；合成 `已开始但未返回，结果未知` 结果（对齐上游 `createInterruptedToolResults`，`exit-diagnostics.ts:343`、`:383`），模型基于“未知结果”作答而非重跑。
- 通知文案：`工具 <name> 已开始但未返回结果，结果未知；请先核实再决定是否重试`；禁止“仍在运行”。
- 测试：T3、T4、T9。

### S3 工具结果已返回、但落盘（checkpoint/step）前崩溃

- 崩溃窗口：`fillResult` 已写入内存 `turnBuilder`，但 1s 节流或 step 末检查点尚未发生（`ideChatService.ts:21737`、`:24630`）。
- 现有行为：结果丢失，检查点仍是旧一步的 `result=''`。
- 不变量：**I2 / I4**（已执行调用不重放；已结算可复用，未结算视为已知副作用）。
- 幂等键：`toolCallId`（必须已被 start marker 覆盖，见 §5 新增字段）。
- 恢复动作：若 start marker 已持久化 → 视为“结果未知，不重放”；若 start marker 未持久化（S1）→ 可重放。这正是 `startedToolCallIds` 必须**先于执行**落盘的原因。
- 通知文案：同 S2。
- 测试：T5。

### S4 结果已落盘（checkpoint 含 result）、下一步模型调用前崩溃

- 崩溃窗口：step 末检查点已含完整 `structured`（`ideChatService.ts:24630`），模型下一步未开始。
- 现有行为：`buildInterruptedTurnMessage` 结构化优先保留工具块（`restoreInterruptedTurnCore.ts:86`），恢复为 `failed` 记录；`buildInterruptedTurnTranscript` 会输出 `[tool]` 与 `[result]`（`:180`）。
- 不变量：**I4**（已结算结果复用，不重跑）。
- 幂等键：`toolCallId`。
- 恢复动作：保留结果；不重放该调用；如需推进由用户显式继续，模型从 transcript 继续。
- 通知文案：同 S1（失败占位 + 已恢复部分产出）。
- 测试：T6。

### S5 tool_exec worker 崩溃 / 超时 / OOM 后重建

- 崩溃窗口：`worker_threads` 执行用户 `tool_exec` 期间 error/exit/超时。
- 现有行为：`onExit` 收敛为 `isError` 结果 `tool_exec worker exited unexpectedly (code=...)`（`ToolExecRuntime.ts:188`、`:194`）；超时 terminate 后返回超时错误；`WorkerPool` 在 `acquire` 时检测 `workerHealthy=false` 并重建（`WorkerPool.ts:18`、`:107`、`:112`、`:123`）。
- 不变量：**I2 / I6**（不静默重放；崩溃可观测为工具失败）。
- 幂等键：`toolCallId` + `requestId`（`exec_<ts>_<rand>`）。
- 恢复动作：把 worker 崩溃当成一次工具失败结果落库，由模型决定是否重试；不自动重跑。重建 worker 不视为新轮次。
- 通知文案：工具结果文本 `worker 异常退出`；不声称“仍在执行”。
- 测试：T7。

### S6 模型流中断（首包后断流 / 中途断流 / 仅思考）

- 崩溃窗口：流式过程中 provider 断流、idle/hard 超时、畸形响应。
- 现有行为：`classifyResolvedInterruptedToolTurn` 上游按“所有已发调用都有匹配结果”判定可续（`turn-recovery.ts:1838`、`:1868`、`:1873`）；下游有 `salvage`/续写/折入与 `retryRecovery` 标记（`retryRecoveryCore.ts`），并将错误条目在重建上下文时过滤。下游检查点保留 `text`/`structured`。
- 不变量：**I2 / I4 / I5**。
- 幂等键：`toolCallId`（未完成调用）；`epoch`（旧代次迟到结算丢弃，`runEpochCore.ts:60`、`:71`）。
- 恢复动作：进程内就地 salvage（不落检查点即继续）；进程崩溃则走 S1/S2/S3。
- 通知文案：进程内续跑不给“仍在运行”提示；终态失败保留 provider 原文错误。
- 测试：T8。

### S7 应用正常退出（dispose / before-quit）

- 崩溃窗口：`before-quit` 到进程结束之间。
- 现有行为：下游 `flushIdeChatStore()` 兜底落盘快照（`chatRpc.ts:3600`）；检查点在 `finally` 中清理（`ideChatService.ts:27986`）。上游写 `session_exit`（`agent-session.ts:4269`、`:4299`）并 `flushSync`。
- 不变量：**I1 / I6 / I10**。
- 幂等键：`threadId`（检查点文件）；`epoch`。
- 恢复动作：正常退出时轮已结算 → 清理检查点，重启不恢复；若退出打断轮 → 由 S8 处理。
- 通知文案：正常退出无通知。
- 测试：T10。

### S8 应用被硬杀 / 断电（无退出记录）

- 崩溃窗口：SIGKILL、崩溃、掉电，检查点残留、无 `session_exit`。
- 现有行为：启动 `readTurnCheckpoints()` + `buildInterruptedTurnRestorePlan` 恢复（`chatRpc.ts:2441`、`:2455`）；无检查点时用 `buildUnfinishedTailMessage` 兜底（`restoreInterruptedTurnCore.ts:123`、`chatRpc.ts:2489`）；24h 窗口（`restoreInterruptedTurnCore.ts:43`）。
- 不变量：**I5 / I8 / I13**。
- 幂等键：检查点幂等键（`:242`）+ 同内容消息去重（`:279`）。
- 恢复动作：落 `failed` 占位、清检查点、抑制旧队列；**不自动续跑**。
- 通知文案：`（中断轮未产出可读文本）\n\n[本轮因应用退出中断，已恢复部分产出]` 或“已恢复部分产出”。
- 测试：T10、T11、T12。

### S9 检查点部分写入（temp 写一半 / rename 前掉电）

- 崩溃窗口：`writeFile(temp)` 与 `rename(temp,target)` 之间（`turnCheckpointStore.ts:59`、`:60`）。
- 现有行为：旧 target 保留，temp 残留但不会被 `readTurnCheckpoints` 读取（只读 `*.json`，`:...` 且 `thread.json.tmp` 不匹配后缀）；坏 JSON 被 catch 跳过。
- 不变量：**I7**（原子可见性：旧值或新值，不出现半截）。
- 幂等键：文件路径 + 内容。
- 恢复动作：忽略 `*.tmp`；时段性清理（建议新增，§5）。
- 通知文案：无额外通知。
- 测试：T13。

### S10 会话 JSONL 部分写入（torn tail / 追加失败回滚）

- 崩溃窗口：`appendEntries` 写一半、或写失败。
- 现有行为：写失败回滚 `truncate(before)`（`sessionJsonlCore.ts:399`、`:565`）；读取时末行坏只置 `tornTail` 并丢弃（`:581`、`:608`）；`appendEntriesGuarded` 用 `expectedSize` 做跨写方并发校验（`:340`）；迁移回写原子改名且体积不符放弃（`:411`、`:424`）。
- 不变量：**I7**（单条追加原子/可回滚）。
- 幂等键：`expectedSize`（字节体积基线）；entry `id`。
- 恢复动作：丢弃 torn 尾，按已落盘前缀重建视图；检查点接管未落盘内容。
- 通知文案：不向用户暴露 torn 细节。
- 测试：T14。

### S11 SQLite 锁 / busy（transcript 索引、forge cache、stats）

- 崩溃窗口：索引库写事务期间进程崩溃或并发锁。
- 现有行为：派生库 WAL + `busy_timeout=5000`（`sessionTranscriptIndexDb.ts:34`、`:36`；`ideForgeCacheCore.ts:458`、`:459`），均为可重建派生库（R5-06 §3.6/§6.3）。锁等待不持有会话权威数据。
- 不变量：**I11**（权威数据在 JSONL，派生库可重建）。
- 幂等键：索引 `(path)` / `(file, thread_id,...)` 主键（`sessionTranscriptIndexStore.ts:148`、`:162`）。
- 恢复动作：重建索引；写失败降级为仅影响检索。
- 通知文案：无需告知用户。
- 测试：T15。

### S12 审批悬挂（`tool_approval` 门未结算跨重启）

- 崩溃窗口：审批已请求未结算时退出。
- 现有行为：请求/结算写会话 custom entry，回放时未结算保持 `pending`（`toolApprovalRecordsCore.ts:8`、`:304`、`:326`）；门记录持久化到 `pendingInteractions` 并即时 flush（`chatRpc.ts:3605`、`:3615`）；启动对账把无活 waiter 的门标 `interrupted`（`gateResumeCore.ts:261`、`:438`）；子代理门/团队门降级灰态并给 `interruptedReason`（`:283`、`:291`）；恢复态响应可两段式续跑（`chatRpc.ts:3718`、`:3747`），降级门拒绝（`:3742`、`gateResumeCore.ts:501`）。
- 不变量：**I8 / I14**（未结算保持 pending；只认首次结算；降级不可续跑）。
- 幂等键：`approvalId`；门 `(kind,id)` 全局唯一（`chatRpc.ts:3731`）。
- 恢复动作：主线程工具审批可展示“恢复态”卡并允许用户响应后续跑；子代理/团队门灰态提示重新发起；不自动批准/拒绝。
- 通知文案：恢复态卡标“已中断，可继续”；降级卡 `恢复失败：子任务交互门暂不支持跨重启续跑，请重新发起子任务` / `团队会话已随重启结束，无法自动续跑`；禁止“等待审批中/仍在运行”。
- 测试：T16、T17。

### S13 子代理派发中崩溃（`task` 调用被切断）

- 崩溃窗口：父轮 `task` 调用已发、子代理未完成，父子进程崩溃。
- 现有行为：下游 `SubAgentTask.restore` 把 `running/waiting_input` 统一收敛为 `failed`，`result='应用重启导致任务中断'`（`subAgentCore.ts:715`、`:725`、`:732`）；**不复活子代理、不重投结果**。上游会复活为后台 job 并按 `parentToolCallId` 注入 `restored-subagents` 隐藏通知、禁止重派（`exit-diagnostics.ts:116`、`:122`、`agent-session.ts:14430`、`:14441`）。
- 不变量：**I2 / I12**（不重复 spawn；不重放派发调用）。
- 幂等键：`parentToolCallId`（最后一批 `task` 调用 id 与 continuing 子代理 id 的交集）。
- 恢复动作：P0 仅“不重派 + 声明已中断”；若后续做复活，必须只通知“最后一批调用对应的 continuing 子代理”，且不重放该 `task` 调用。
- 通知文案：`子代理已随应用重启中断，不会自动继续；如需请重新发起`；**禁止**上游式“go on from where they stopped / 仍在后台运行”。
- 测试：T18、T19、T20。

### S14 重复启动 / 二次恢复 / 并发恢复

- 崩溃窗口：同一检查点被两次恢复（多窗口、重入、崩溃后再次崩溃）。
- 现有行为：`restoredInterruptedTurnKeys` 去重（`chatRpc.ts:2340`、`:2458`、`:2475`）；`buildInterruptedTurnRestorePlan` 返回 `duplicate`（`restoreInterruptedTurnCore.ts:279`）；代次门控丢弃旧结算（`ideChatService.ts:21356`、`runEpochCore.ts:60`、`:71`）。
- 不变量：**I5 / I1**。
- 幂等键：检查点幂等键 + `epoch`。
- 恢复动作：第二次恢复返回空 action、不再插入记录；清检查点重复执行无副作用。
- 通知文案：不重复插入占位。
- 测试：T21、T22。

### S15 手动中止 / rewind 与恢复竞争

- 崩溃窗口：恢复进行中用户 rewind、或旧轮次迟到回调。
- 现有行为：rewind 成功后 `clearCheckpoint(threadId)`（`chatRpc.ts:2579`）；`interruptedBootThreads` 在显式 send 时解除（`chatRpc.ts:11262`）；迟到结算按 epoch 丢弃并记日志（`ideChatService.ts:21356`）。
- 不变量：**I1 / I6 / I13**。
- 幂等键：`epoch` + 检查点键。
- 恢复动作：rewind 优先，作废旧检查点；旧代次不得复活检查点。
- 通知文案：无“旧轮仍在运行”。
- 测试：T23。

---

## 3. 不变量与幂等设计

| ID | 不变量 | 语义 | 下游证据 / 缺口 |
|---|---|---|---|
| **I1** | 单线程单活动轮 | 同一 thread 至多一个 `running` 代次；重复发送被拦截 | `ideChatService.ts:20392`、`:21356`；`runEpochCore.ts:45/60/71` |
| **I2** | 已 started 工具副作用至多一次 | 曾开始执行的调用，恢复后绝不自动重放 | **缺口**：无 `startedToolCallIds`；需按上游 `tool_execution_start`（`exit-diagnostics.ts:8`、`agent-session.ts:4255`）补 |
| **I3** | 未 started 工具可安全重放 | 从未执行的调用可由模型重新发起 | 检查点 `result=''` 歧义（`structuredAssistantCore.ts:449/456`） |
| **I4** | 已 settled 结果复用 | 已回填结果不重跑调用 | `structuredAssistantCore.ts:601`；`restoreInterruptedTurnCore.ts:86` |
| **I5** | 恢复记录幂等 | 同检查点不重复插入 | `restoreInterruptedTurnCore.ts:242/279`；`chatRpc.ts:2458/2475` |
| **I6** | 清理/写不复活 | 检查点写串行、清理排在既有写之后；旧代次不复活 | `turnCheckpointStore.ts:31/65`；`runEpochCore.ts:60` |
| **I7** | 单条追加原子 | 检查点 temp+rename；JSONL 失败回滚、torn 尾丢弃 | `turnCheckpointStore.ts:59/60`；`sessionJsonlCore.ts:565/608` |
| **I8** | 不误报运行态 | 恢复后不出现“仍在运行/等待中” | `restoreInterruptedTurnCore.ts:86`；`subAgentCore.ts:732`；`gateResumeCore.ts:438` |
| **I9** | 成本不双计 | 失败/中止轮用量落 `turn-error`；恢复占位无成本 | `ideChatService.ts:21846`、`:21884`；`runEpochCore.ts` |
| **I10** | 不重复排空队列 | 中断线程启动期禁止自动排空旧队列 | `chatRpc.ts:2385`、`:2478`、`:5975` |
| **I11** | 权威数据不依赖派生库 | 派生 SQLite 可重建，锁不影响会话 | `sessionTranscriptIndexDb.ts:34/36`；R5-06 §3.6 |
| **I12** | 子代理不重复 spawn | 只按最后一批调用 id 交集声明 continuing | **缺口**：下游无 continuing；`subAgentCore.ts:715` 仅收敛 failed |
| **I13** | 恢复窗口 + 代次门控 | 24h 过期不恢复；迟到结算丢弃 | `restoreInterruptedTurnCore.ts:43`；`runEpochCore.ts:60` |
| **I14** | 门只认首次结算 | 未结算保持 pending；降级不可续跑 | `toolApprovalRecordsCore.ts:304/326`；`gateResumeCore.ts:501` |

**幂等键汇总**

| 对象 | 幂等键 | 位置 |
|---|---|---|
| 轮检查点 | `threadId \0 epoch \0 updatedAt \0 structured \0 text \0 started` | `restoreInterruptedTurnCore.ts:242` |
| 恢复记录去重 | 同上 key + assistant 同内容 | `restoreInterruptedTurnCore.ts:279` |
| 工具调用/结果 | `toolCallId` | `structuredAssistantCore.ts:449/601` |
| 审批 | `approvalId`（首次结算生效） | `toolApprovalRecordsCore.ts:304` |
| 门续跑 | `(kind, id)` 全局唯一 | `chatRpc.ts:3731` |
| 子代理 | `parentToolCallId` → child ids | 上游 `exit-diagnostics.ts:122`；下游待补 |
| 会话追加 | `expectedSize`（字节体积） | `sessionJsonlCore.ts:340` |
| 轮次代次 | `epoch` | `runEpochCore.ts:45/71` |

---

## 4. 恢复状态机

### 4.1 轮级状态机（下游现状 + 恢复分支）

```
[IDLE]
  │ chat:send
  ▼
[TURN_START]  ── writeTurnCheckpoint{text:'',started:true,epoch}   (ideChatService.ts:21722)
  │
  ▼
[STREAMING] ── text-delta ──▶ flushTurnCheckpoint(throttle 1s)      (:24948/:21737)
  │
  ├── tool-call ──▶ [TOOL_ANNOUNCED]  pushTool + openToolCalls       (:25039/:25045)
  │                        │ (执行开始；下游缺“start”持久化)
  │                        ▼
  │                 [TOOL_STARTED]   ← 建议新增 startedToolCallIds
  │                        │ fillResult
  │                        ▼
  │                 [TOOL_SETTLED]
  │
  ├── step 结束 ──▶ writeTurnCheckpoint{structured,text,epoch}       (:24630)
  │                        │
  │                        └─ 循环到 [STREAMING] 或终态
  │
  ├── 完成 ──▶ [COMPLETED] ── clearTurnCheckpoint                    (:27986)
  ├── 失败 ──▶ persistFailedTurn + [FAILED] ── clearTurnCheckpoint   (:21846/:27986)
  └── 中止 ──▶ [ABORTED] ── clearTurnCheckpoint
```

**崩溃分支**（进程重启后）：

```
[存在检查点/尾部用户消息]
  │ readTurnCheckpoints
  ▼
  ├─ 过期 (>24h) ─────────────▶ drop + clear（不通知）
  ├─ key ∈ restoredKeys ──────▶ duplicate-skip（不插入）
  ├─ 消息已有同内容 failed ────▶ duplicate-skip
  └─ 有效
       ├─ 有 structured ──▶ restore-record(failed, 保留工具块)
       └─ 仅 text / started ─▶ restore-record(failed, 占位/partial)
              │
              ▼
        clearCheckpoint + interruptedBootThreads.add + 清 pendingQueues
              │
              ▼
        [RESTORED_IDLE] ── 用户 chat:send（解除保护）──▶ [TURN_START]（新 epoch）
                        └─ chat:continue ──▶ 返回 interrupted-restored（不自动续跑）
```

> 下游 `buildInterruptedTurnRestorePlan` 会产出 `salvage` 动作（`restoreInterruptedTurnCore.ts:202`、`:310`），但 `chatRpc` 的 action 循环只处理 `restore-record`（`chatRpc.ts:2460`），`salvage` 实际未接续跑。这是**有意保守**还是**未接线**需在 §8 决策。

### 4.2 工具调用 `startedToolCallIds` / pending 子状态机（需补）

```
ANNOUNCED ──(执行入口 append start marker)──▶ STARTED ──(结果落盘)──▶ SETTLED
    │                                            │                      │
    │ 崩溃=未开始                                  │ 崩溃=结果未知          │ 崩溃=结果已知
    ▼                                            ▼                      ▼
可重放（模型可重发）                    不重放，合成“结果未知”        复用结果，不重跑
```

- 判定规则（对齐上游语义）：
  - `toolCallId ∈ startedToolCallIds` ⇒ **`replayTools=false`**（绝不自动重放），合成 `outcome unknown`。
  - `toolCallId ∉ startedToolCallIds` 且无结果 ⇒ 视为未开始，可重放/由模型重新发起。
  - 有 result ⇒ settled，复用。
- 老检查点（无 `startedToolCallIds`）回退策略：
  - 保守模式（推荐）：`result==='' && success===false` 一律视为“可能已执行”→ 不重放（功能损失为“需模型重新发起”，无副作用风险）。
  - 激进模式：仅在能由 `text`/后续 step 证据证明未执行时重放（依赖更多证据，当前下游无）。

---

## 5. 持久化字段与版本

### 5.1 下游轮检查点（`<userData>/turn-checkpoints/<thread>.json`）

现有字段（`restoreInterruptedTurnCore.ts:17-30`、`turnCheckpointStore.ts:13`）：
`threadId, updatedAt, text, structured?, epoch?, started?`。

建议新增**全部可选**字段（老文件缺省按 v1 语义）：

| 字段 | 类型 | 用途 | 版本门控 |
|---|---|---|---|
| `v` | `number` | 检查点 schema 版本；缺省=1 | `v >= 2` 才启用 started 状态机 |
| `startedToolCallIds` | `string[]` | 已开始执行的调用 id（幂等/不重放依据） | v2 |
| `pendingToolCalls` | `{toolCallId,toolName,startedAt,argsSummary?}[]` | 恢复提示与对齐上游 `collectPendingToolCalls` | v2 |
| `exitKind` | `'normal'|'signal'|'fatal'|'process_exit'` | 区分正常退出/异常（上游 `SessionExitData.kind`） | v2 |
| `lastStep` | `number` | 恢复展示/诊断 | v2 |
| `restoredSubagentIds` | `string[]` | 只放最后一批 `task` 调用交集（I12） | v2 |
| `interruptedReason` | `string` | 降级原因（不可续跑） | v2 |
| `usage` | `{input,output,total,...}` | 恢复成本展示（I9） | v2 |

写入时机（新增）：
- 工具**开始执行**时立即 `writeTurnCheckpoint`（start marker），保证 S2/S3 可判。
- `fillResult` 后立即 flush（或在 step 末合并写，需权衡 IO）。
- 现有 1s 节流与 step 末写保留（`ideChatService.ts:21737`、`:24630`）。

### 5.2 下游会话 JSONL（`yuna-sessions`）

- 当前 `SESSION_FILE_VERSION = 1`（R5-06 §6.2）。若采纳 start/exit 语义，建议新增 custom entry 类型：
  - `tool_execution_start`（`{toolCallId, toolName, startedAt, argsSummary?}`）
  - `session_exit`（`{reason, kind, recordedAt, pendingToolCalls?}`）
  - `restored_subagents`（`{ids}`，display:false）
- **版本门控**：仅在写入新 custom entry 时把 `SESSION_FILE_VERSION` 升到 `2`，并在 `sessionMigrationCore` 增加 `headerVersion < 2` 阶梯；读取 v1 文件按缺省空集合处理，保证双向可读。
- 也可只升级检查点、不动会话 JSONL（P0 最小改动），但跨进程“已开始”证据会较弱。

### 5.3 门 / 审批持久化

- 门记录已有 `interrupted?` / `interruptedReason?`（`gateResumeCore.ts:58`），无需升级。
- 审批记录 `TOOL_APPROVAL_RECORDS_VERSION = 1`（`toolApprovalRecordsCore.ts:12`），新增字段保持可选、不升版本；若改变结算语义再升 `2`。

### 5.4 向后/向前兼容

- 全部新增字段可选 + 默认值；旧检查点/旧会话可被新版本读取。
- 新版本写出的字段回退旧版本时被忽略（R5-06 已验证会话 JSONL 旧版可读）。
- 禁止原地改字段语义；行为切换一律新版本号 + 迁移阶梯。

---

## 6. 用户可见行为

### 6.1 重启后会话列表与消息状态

- 会话仍保留在列表；被中断线程最后一条为 `assistant`、`status='failed'`（`restoreInterruptedTurnCore.ts:86`、`chatRpc.ts:2465`）。
- 有 partial：显示已产出文本/工具块 + `[本轮因应用退出中断，已恢复部分产出]`。
- 无产出但已启动：`（中断轮未产出可读文本）\n\n[本轮因应用退出中断，已恢复部分产出]`（`chatRpc.ts:2373`）。
- 尾部停在用户消息且无检查点：补失败占位（`restoreInterruptedTurnCore.ts:123`，`chatRpc.ts:2490` 调用）。
- 系统通知/压缩卡不算未完成轮（`restoreInterruptedTurnCore.ts:123` 内 `meta.compaction` / `<system-notice>` 判定）。

### 6.2 重试 / 继续按钮

- 启动恢复后**不自动续跑**：`chat:continue` 返回 `{ ok:true, resumed:false, reason:'interrupted-restored' }`（`chatRpc.ts:11607`）。
- 用户显式 `chat:send` 解除 `interruptedBootThreads` 保护（`:11262`），以新 epoch 正常开始。
- 一键“重试”走新的 `chat:send`/重试路径；已 settled 结果复用，不重跑（I4）；已 started 未结算不重放（I2，需补字段）。
- 旧队列被清空，不自动排空（`chatRpc.ts:2478`、`:5975`）。

### 6.3 工具卡片文案

- 已 started 未结算：`结果未知（应用在工具返回前退出），请核实后再决定是否重试`；**不得**显示“运行中/执行中”。
- 已 settled：正常展示结果。
- worker 崩溃：`worker 异常退出` 失败结果（`ToolExecRuntime.ts:194`）。

### 6.4 子代理

- 重启后 `running/waiting_input` → `failed`，`result='应用重启导致任务中断'`（`subAgentCore.ts:732`）。
- **禁止**上游式“go on from where they stopped / 后台继续运行”文案（上游真的复活，下游不复活）。
- 如需 P0 不重派声明：`子代理已随应用重启中断，不会自动继续；如需请重新发起`。

### 6.5 审批 / 交互门

- 主线程工具审批：恢复态卡标“已中断，可继续”，用户响应后两段式续跑（`chatRpc.ts:3718`、`:3747`）。
- 子代理门 / 团队门：灰态 + 原因（`gateResumeCore.ts:283`、`:291`），不可续跑（`:501`）。
- 未结算审批记录保持 `pending`（`toolApprovalRecordsCore.ts:326`），不会被误标 approved。

### 6.6 成本提示

- 失败/中止轮用量以 `purpose='turn-error'` 入账（`ideChatService.ts:21846`、`:21884`），避免 token 被吞。
- 恢复失败占位本身无成本，不产生新模型调用（下游不自动续跑）。
- 无重复计费：同一轮不重复结算（epoch 门控）。

---

## 7. 测试场景

> 下游强制 Jest。P0 = 纯函数/状态机；P1 = `chatRpc`/`ideChatService` 接线；P2 = 进程/文件/DB 故障注入。

| ID | 场景 | 层级 | 目标文件（下游） | 断言要点 |
|---|---|---|---|---|
| T1 | S1 未开始调用可重放 | P0 | `restoreInterruptedTurnCore.test.ts` | 无 start marker ⇒ `replayToolsAllowed=true`；不合成“已执行”结果 |
| T2 | S1 已宣告但检查点无该工具 | P0/P1 | 同上 + `chatRpc` 接线 | 恢复不丢失用户消息；不误报工具已执行 |
| T3 | S2 已 started 不重放 | P0 | `restoreInterruptedTurnCore.test.ts` | `startedToolCallIds` 含 id ⇒ 不重放，合成“结果未知” |
| T4 | S2 即使 result 非空也优先 started | P0 | 同上 | started 优先于空/非空 result（对齐 R3-2） |
| T5 | S3 结果返回但未落盘 | P0 | 同上 | start marker 持久化 ⇒ 结果未知不重放 |
| T6 | S4 结果已落盘复用 | P0 | 同上 | 结构化保留工具块，transcript 含 `[tool]`+`[result]` |
| T7 | S5 worker 崩溃/超时 | P0/P2 | `core/tools/meta/exec/__tests__`（新增） | exit/error ⇒ `isError` 结果；池重建；不自动重跑 |
| T8 | S6 流中断就地 salvage | P0/P1 | `retryRecoveryCore.test.ts` / `streamError*` | 未完成调用不落合成 result；错误标记重建上下文过滤 |
| T9 | S2/S3 二次恢复仍不重放 | P0 | `restoreInterruptedTurnCore.test.ts` | 跨检查点 `startedToolCallIds` 持久；第二次仍 false |
| T10 | S7/S8 正常退出 vs 硬杀 | P1/P2 | `chatRpcResumeWiring` + 新增 | 正常退出清检查点不恢复；硬杀恢复 failed 占位 |
| T11 | S8 过期检查点不恢复 | P0 | `restoreInterruptedTurnCore.test.ts` | 24h 外空 action + `clear` |
| T12 | S8 尾部用户消息兜底 | P0 | 同上 | 系统通知/压缩卡不补占位 |
| T13 | S9 检查点半写/temp | P2 | `turnCheckpointStore`（新增） | `*.tmp` 不被读；坏 JSON 跳过；旧值保留 |
| T14 | S10 JSONL torn/回滚 | P2 | `sessionJsonlCore.test.ts` | 回滚到原长度；torn 尾丢弃；expectedSize 冲突不写 |
| T15 | S11 SQLite busy/WAL | P2 | `sessionTranscriptIndex*`（已有） | busy_timeout 不阻塞主轮；索引可重建 |
| T16 | S12 审批悬挂保持 pending | P0 | `toolApprovalRecordsCore.test.ts`（已有） | 未结算 pending；重复请求只计数 |
| T17 | S12 门恢复/降级 | P0/P1 | `gateResumeCore.test.ts`（已有） | 恢复态可续跑；子代理/团队灰态 `gate-degraded` |
| T18 | S13 子代理 running→failed | P0 | `subAgentCore.test.ts`（已有） | 重启后 failed + `应用重启导致任务中断` |
| T19 | S13 continuing 只取最后一批交集 | P0 | 新增 `subAgentCore` 用例 | `call_old` 不进入通知；按 thread 分组 |
| T20 | S13 通知不含“仍在运行” | P0 | 新增 | 文案无 “go on / still running / 后台继续” |
| T21 | S14 二次/并发恢复幂等 | P0 | `restoreInterruptedTurnCore.test.ts` | 相同 key 第二次 `duplicate=true` |
| T22 | S14 已恢复键/同内容去重 | P0 | 同上 | 不重复插入 |
| T23 | S15 rewind 作废旧检查点 | P1/P2 | `chatRpc` 接线 | rewind 后 `clearCheckpoint`，旧 epoch 迟到结算丢弃 |

**已有覆盖（本轮不必重写）**：`restoreInterruptedTurnCore.test.ts` 18 例覆盖窗口/结构化优先/顺序/幂等/尾部兜底；`subAgentCore.test.ts` 覆盖状态机；`gateResumeCore.test.ts` 覆盖恢复/降级；`toolApprovalRecordsCore.test.ts` 覆盖 pending/stale。

---

## 8. 风险与待决

### 8.1 已确认风险

1. **“已开始”不可判定（高）**：下游只有 `result==='' && success===false`（`structuredAssistantCore.ts:449/456`），会把“未执行”误判为“已执行”（保守不重放，功能损失）或反之（重放副作用，危险）。必须补 `startedToolCallIds`。
2. **`salvage` 未接线（高）**：`buildInterruptedTurnRestorePlan` 产出 `salvage`（`restoreInterruptedTurnCore.ts:310`），但 `chatRpc` action 循环只处理 `restore-record`（`chatRpc.ts:2460`）。当前等价“恢复但不续跑”；若后续接续跑，需按 I2 保证已 started 不重放。
3. **无进程退出原因（中）**：下游无 `session_exit` 等价物，无法复刻上游 EXIT/SIGTERM/SIGHUP/SIGINT 表（R3-01 §2.2 F 已提示）。只能以“检查点 + interruptedBootThreads + 可选 exitKind”判定。
4. **子代理不复活（中）**：下游 `SubAgentTask.restore` 只收敛 failed（`subAgentCore.ts:715/732`），无法兑现上游“作为后台 job 继续”的语义。P0 只能承诺“不重复 spawn + 声明已中断”，不得复用上游“go on”文案。
5. **失败尾部合成结果清理未证（中）**：R5-08 §8.2 U3 指出下游未定位到 `failedTurnStart` 等价实现。恢复/重试若残留未执行调用的合成结果，可能污染后续上下文。
6. **检查点与 JSONL 双写窗口（中）**：结果先入内存、后检查点；1s 节流（`:21737`）会扩大“结果已返回但未落盘”窗口。需明确“start marker 必须先落，result 可后落”。
7. **过期检查点静默丢弃（低）**：24h 外直接清（`restoreInterruptedTurnCore.ts:43`），用户可能不知道一轮产出被丢弃；需产品决策是否提示。
8. **多头/多进程共享 userData（待确认，中）**：JSONL 用 `expectedSize` 跨写方校验（`sessionJsonlCore.ts:340`），但检查点按线程文件写、无跨进程锁（`turnCheckpointStore.ts:31` 仅进程内串行）。若多窗口/多进程共写同一 `<userData>`，检查点可能互相覆盖。需确认部署模型。

### 8.2 待决（禁止臆测，需负责人确认）

1. **U1**：下游是否要引入上游 `restoreInterruptedTurn` 的**自动续跑**语义（含 `#retry({replayTools})`），还是坚持“恢复失败占位 + 用户显式继续”？
2. **U2**：老检查点缺 `startedToolCallIds` 时，采用“保守不重放”还是“尝试重放”？影响 S1/S2 的用户体验与安全权衡。
3. **U3**：是否新增会话 JSONL custom entry（`tool_execution_start`/`session_exit`/`restored_subagents`）并升 `SESSION_FILE_VERSION` 到 2；还是只在检查点内做 v2。
4. **U4**：子代理是否在 P1 复活为后台 job；若复活，需上游 `ContinuingSubagents`/`restored-subagents` 全套语义与“只通知最后一批交集”的实现。
5. **U5**：`salvage` 动作是否要在 `chatRpc` 接续跑；若接，如何与 `interruptedBootThreads`/epoch/审批门协调。
6. **U6**：`v19.4.1` 已在仓库但未发布，本轮排除；后续采用需重新核对恢复语义差异。
7. **U7**：失败轮尾部合成结果清理（`failedTurnStart` 等价）是否存在，需在实现前补探针。
8. **U8**：多进程/多窗口共享 `userData` 的检查点并发策略（是否需要跨进程锁或按窗口分目录）。

---

## 9. 结论

- 下游恢复是**“恢复记录 + 抑制重跑”**的保守模型，上游 `v19.4.0` 是**“补未知结果 + 自动 retry + 复活子代理”**的主动续跑模型，二者不应直接移植。
- 下游已具备**记录幂等、检查点原子写、JSONL torn 回滚、代次迟到结算丢弃、启动队列抑制、审批门两段式恢复、子代理 failed 收敛**等扎实基础；核心缺口是**工具“已开始”状态不可判定**与 **`salvage`/子代理续跑未接线**。
- 最小且正确的补齐路径：先给检查点加 `v=2` 的 `startedToolCallIds`/`pendingToolCalls`（可选字段、版本门控），实现“started 绝不自动重放、未 started 可重放、settled 复用”的三态状态机；再决定是否接自动续跑与子代理复活。
- 所有未确认语义（U1–U8）必须先定夺再编码；恢复能力涉及副作用安全，禁止以“看起来能跑”作为完成标准。
