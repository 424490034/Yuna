# 第十一轮 OMP 同步 · 第七轮（R7）探索 · R7-04：Hooks / 自动化 / 定时任务 / 后台作业

> 角色：第十一轮 OMP 同步第七轮（R7）探索代理 R7-04。
> 上游只读：`D:\code\oh-my-pi`，基线 `v19.2.1`（`b55cd1bb`）→ 交付目标 `v19.4.0`（`b28a3d93`）；分析 HEAD `v19.4.1`（`2c974c4c`，npm 未发版，不采用）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，worker 锁 `19.2.1`），工作区存在其他会话改动。
> 性质：**只读盘点 + 只写本文件**；未改业务代码、未改上游、未安装/构建/提交。
> 输入：`66 §3/§4`、`67 §4/§6`、`phase11-r6-11`（G-10）、`phase11-r5-07`、`phase11-03`（Hooks/斜杠命令）、`phase11-r5-08`（循环/重试）。
> 日期：2026-12-03。

---

## 1. 结论摘要

1. **上游没有独立的 `automations` 模块**。自动化能力实际分散在：`session/scheduled-prompts.ts`（`/schedule` 会话级定时提示，区间新增）、`packages/browser-relay/extension/worker/schedules.ts`（浏览器 relay 定时，属 R7-06 域）、`sharpshooter/scheduler.ts`（压缩整理调度，属 07 域）。本轮只把通用定时提示作为自动化候选。
2. **本域可搬运纯逻辑的区间新增只有三处**：`scheduled-prompts.ts` 全文件（`f35dec6ead`，397 行）、`shared-events.dropMalformedContextMessages`（`875d5673a0`）、共享 `tool_result` 事件类型（`2460e16e78`）。其余 hooks 执行语义、async job 生命周期、daemon 服务监管在 19.2.1 已存在，属「存量未搬」而非区间差异（区间内 `daemon/units.ts` 另有改动，但不在本候选的语义点）。
3. **下游底子极厚**：脚本 hooks 已有 4 kind + 审批 + 状态存储（`ide/hooks/*`）；后台任务已有管理器 + 日志 + 复活 + 快照 + worker 注册表（`asyncJobManagerCore.ts`、`asyncJobJournalCore.ts`、`workerAsyncJobRegistry.ts`）；定时已有日报调度器（`IdeSchedulerService`）；daemon 已有独立统一实现（`services/daemon/unified/*`）。因此本域是「抽纯逻辑补缺口」，不是整块搬运。
4. **候选 10 项（C-01..C-10）**；**建议立即搬运 4 项**：C-01（通用定时提示纯核）、C-04（任务驱逐墓碑）、C-07（daemon notify 批次化）、C-08（daemon 端口启动前预检）。条件/待决 3 项：C-02（hooks 共享事件纯核）、C-03（hook 失败策略）、C-05（预结算发布）。延后 3 项：C-06、C-09、C-10。
5. **与 P0 的耦合**：C-02/C-03 必须服从 P0-05 工具循环（hook 改写入参后的指纹与失败态）；C-01 的持久化必须走 P0-12 SQLite 幂等 schema；C-01/C-06 的投递重试不得与 R5-08 自动重试共用计数器；P0-11 job slug 保持延后，不因本域重复实现。
6. **已覆盖、不应重复搬运**：auto-background 等待/竞速（`asyncAutoBackground.ts` 与上游逐函数对应）、OutputNotifier 主体（`asyncNotifyCore.ts`）、async job manager 注册/结算/投递/消费（`asyncJobManagerCore.ts`）、daemon lease/idle/cap/restart/readiness（`unified/unitLease.ts`、`unitLifecycle.ts`）。

---

## 2. 上游能力盘点（19.4.0，`文件:行号`）

### 2.1 Hooks（pre/post tool、session、turn、agent）

| 能力 | 上游证据 | 说明 |
|---|---|---|
| 事件全集 | `packages/coding-agent/src/extensibility/hooks/types.ts:296-311` | `HookEvent` = session/context/before_agent_start/agent_start/end/turn_start/end/auto_compaction_start/end/auto_retry_start/end/ttsr_triggered/todo_reminder/tool_call/tool_result |
| HookAPI 订阅面 | `hooks/types.ts:372-404` | `pi.on(...)` 20+ 事件；另有 `sendMessage`/`appendEntry`/`registerMessageRenderer`/`registerCommand`/`exec` |
| session 事件 | `extensibility/shared-events.ts:28-205` | start/switch/clear/branch/compact/shutdown/before_* /tree/session_stop/goal_updated；`before_*` 结果可 `cancel` |
| turn/agent 事件 | `shared-events.ts:250-300` | `agent_start/end`（含 `willContinue`/`awaitingAsyncWork`）、`turn_start/end` |
| auto 压缩/重试事件 | `shared-events.ts:302-360` | `auto_compaction_start/end`、`auto_retry_start/end`、fallback applied/succeeded |
| 工具事件 | `shared-events.ts:373-468` | `tool_call` 可 block/改 input；`tool_result` 可按工具类型区分 details |
| 执行顺序/短路 | `hooks/runner.ts:275-337` | 按 hook 加载顺序、单 hook 内注册顺序执行；`session_before_*` 返回 `cancel` 立即停止后续 hook；`tool_result` 按字段合并；异常逐条捕获并继续 |
| tool_call 聚合 | `hooks/runner.ts:344-368` | `block` 立即短路；`input` last-wins；`additionalContext` 累积去重；block 时丢弃已收集内容 |
| context 链 | `hooks/runner.ts:377-413` | 每个 handler 接收上一个 handler 的输出；非法消息经 `dropMalformedContextMessages` 丢弃并告警 |
| before_agent_start | `hooks/runner.ts:419-451` | 仅取第一个返回的注入消息 |
| tool wrapper | `hooks/tool-wrapper.ts:41-149` | `tool_call` 失败/超时默认阻断（fail-safe，`:77-83`）；`tool_result` 按 content/details/isError 字段合并（`:114-124`）；result context 先于 call context（`:105-112`）；工具抛错也触发 `tool_result`（`:127-148`） |
| 加载/发现 | `hooks/loader.ts:194-246` | capability 发现 + 显式配置路径，按绝对路径去重；单 hook 加载失败只记录不阻断 |
| 上下文 | `hooks/types.ts:69-214` | 窄 UI 面；`HookCommandContext` 额外提供 `waitForIdle/newSession/branch/navigateTree` |

### 2.2 共享事件聚合纯逻辑

| 能力 | 上游证据 | 区间 |
|---|---|---|
| 非法 context 消息丢弃 | `shared-events.ts:222-247` | **新增**（`875d5673a0`） |
| tool_call additionalContext 累积/去重 | `shared-events.ts:491-505` | 存量 |
| tool_call 聚合结果重建（input last-wins） | `shared-events.ts:507-521` | 存量 |
| tool_result 结果形状（content/details/isError/additionalContext） | `shared-events.ts:526-556` | **新增共享形状**（`2460e16e78`） |
| session_before_* 取消结果 | `shared-events.ts:546-624` | 存量/形状迁移 |

### 2.3 定时提示 / 自动化（`/schedule`）

| 能力 | 上游证据 | 说明 |
|---|---|---|
| 会话级调度器 | `session/scheduled-prompts.ts:100-226` | `start/stop`、`add/cancel`、到期即时投递、忙碌重试、`reload` 代次失效、订阅变更 |
| 持久化快照 | `scheduled-prompts.ts:17-39,83-94` | `scheduled_prompts` custom entry，取最新快照、非法条目丢弃、`nextId` 递增 |
| 到期判定/补发 | `scheduled-prompts.ts:136-226` | 启动后过期提示立即补发；会话忙时 `BUSY_RETRY_MS` 再试；取消后不再发 |
| 时间解析 | `scheduled-prompts.ts:240-313` | `/schedule list/cancel/<when>`；支持 `2h30m`、`14:05`、`7:30am`、`reset/limit`；past 时钟顺延次日 |
| 限流重置 | `scheduled-prompts.ts:326-348` | 取「已知 blockedUntil」与「已耗尽窗口 resetsAt」的最晚值；无耗尽取最近窗口 |
| 状态/列表文案 | `scheduled-prompts.ts:352-397` | 倒计时、状态行、列表、确认文案 |
| 测试契约 | `packages/coding-agent/test/scheduled-prompts.test.ts:27-118,145-215` | 解析、非法、reset、busy、取消、持久化重开、排队到运行中轮次之后 |

### 2.4 后台 job（async tools）

| 能力 | 上游证据 | 说明 |
|---|---|---|
| 任务行/状态 | `async/job-manager.ts:142-224` | running/completed/failed/cancelled；owner/agent/foreground/queued；progress/structured |
| 注册/容量 | `job-manager.ts:593-722` | 运行上限（函数可动态读取）；queued 不占槽；容量满抛错由调用方回退前台 |
| 结算/投递 | `job-manager.ts:459-560,728-791` | 完成/失败入投递队列；`publishCompleted/publishFailed` 预结算不占槽 |
| 保留/消费 | `job-manager.ts:31-63,1371-1436` | 未投递 retention 5min；已消费 30s 宽限；驱逐只留墓碑 |
| 驱逐墓碑 | `job-manager.ts:127-140,1013-1022,1371-1399` | `EvictedJob` 记录 id/type/label/owner/status/endTime/delivered/reason/evictedAt；上限 256 |
| 立即驱逐 | `job-manager.ts:1003-1011` | `evictCompletedJobs(filter)` 在会话重置时清结果，reason=`cleared` |
| wait/drain | `job-manager.ts:871-889,1024-1026,1118-1191` | `getDeliveryState`/`hasPendingDeliveries`/`waitForAll`/`drainDeliveries`；dispose 有界等待并排空 |
| auto-background | `async/auto-background.ts:8-77` | 前台等待阈值（默认 60s）与 timeout 预算；完成/阈值/中止/steer 四方竞速 |
| notify | `async/notify.ts:28-37,50-58,87-176` | 正则匹配、200ms 批窗、最多 50 行、30 批突发、服务不补额度、结束补发 |
| job id/label | `async/job-id.ts:444-493`、`async/job-label.ts:1-7` | bash/text/eval slug 派生与 `jobDisplayLabel`（intent 优先） |
| 生命周期控制 | `async/job-control.ts:35-127,166-248` | visible/undelivered 过滤、快照、cancel、stale agent 提示 |

### 2.5 Daemon 触发的任务链路

| 能力 | 上游证据 | 说明 |
|---|---|---|
| 单位策略 | `daemon/daemon-types.ts:21-41,50-61` | hold leases/persist/detached、idleMs、flush-stop、cap、restart、survive |
| 就绪/重启 | `daemon/units.ts:1814-1860,2211-2264` | 日志/端口双就绪；指数退避重启（base 1s、max 30s、连续失败计数） |
| 端口预检 | `daemon/units.ts:1529-1538` | 启动前若端口已被监听则拒绝，避免外部进程让 `ready.port` 假就绪 |
| 服务 notify | `daemon/units.ts:2127-2158` | 复用 `OutputNotifier`，服务侧 `refill:false`，批次结束即发布 |
| 外部进程接管 | `daemon/units.ts:1563-1629,2358,2471-2523` | `adopted` 单位按 pid 观察、日志软链、只停不重启 |
| 历史裁剪 | `daemon/units.ts:64,2288-2304` | 每 scope 只保留最近 10 个无待确认的终态 proc 单位 |
| 租约/空闲/淘汰 | `daemon/units.ts:1673-1806` | LRU 淘汰未租约空闲单位；busy 重查；idle 停止 |
| 完成事件 | `daemon/units.ts:2276-2289` | 终态发布 `completed` 事件，pending 完成依赖订阅能力 |

### 2.6 事件总线 / watch / 其他

| 能力 | 上游证据 | 归属 |
|---|---|---|
| Hook 错误监听 | `hooks/runner.ts:151-170` | 本域；下游以返回值承载错误 |
| 事件总线 | hooks 域无独立通用 bus；hook 事件即总线 | 下游 `eventBusCore` 更完整，无搬运必要 |
| 父进程 watchdog | `subprocess/parent-watchdog.ts`、`parent-watchdog-worker.ts` | 进程生命周期，非本域候选 |
| LSP 文件监听 | `lsp/watched-files.ts` | 03/10 域 |
| advisor watchdog | `advisor/watchdog.ts` | 07/08 域 |
| 压缩整理调度 | `sharpshooter/scheduler.ts:22-77` | 07 域 |
| 浏览器 relay 定时 | `packages/browser-relay/extension/worker/schedules.ts` | R7-06 域 |

### 2.7 区间新增判定（`git log v19.2.1..v19.4.0`）

| 项 | 提交 | 结论 |
|---|---|---|
| `/schedule` 全文件 | `f35dec6ead` | **区间新增**，C-01 的直接依据 |
| 非法 context 消息丢弃 | `875d5673a0` | **区间新增**，C-02 的核心 helper |
| 共享 tool_result 事件形状 | `2460e16e78` | **区间新增**（下游已有自有形状，价值在语义） |
| tool_call 共享应用重构 | `f5bba033fb` | 区间重构；`accumulateToolCallResult` 在 19.2.1 已存在，本表按「语义基本等价」处理 |
| EvictedJob/publish/drain/daemon notify/precheck/adopt/prune | 19.2.1 已存在（区间 `units.ts`/`job-manager.ts` 另有其它改动） | **存量能力**；下游未搬属基线缺口，不是版本差异 |

---

## 3. 下游现状（`文件:行号`）

### 3.1 Agent hooks / 脚本 hooks

- 配置与匹配：`src/main/utils/aiRuntime/ide/hooks/hooksConfigCore.ts:19-26`（timeout 0.5–30s、默认 5s）、`:61-66`（仅 `pre-tool/post-tool/session-end/pre-shutdown`）、`:166-180`（matcher `*` 或精确工具名，保持配置顺序）。
- 执行内核：`src/main/utils/aiRuntime/core/hookContractCore.ts:50-155`——block 短路并丢弃附加内容（`:110-121`）、override last-wins（`:128-143`）、错误/超时只记录且 `allowed` 仍 true（`:73-95`、`:145-149`）。
- 工具包装：`ide/hooks/toolHooksCore.ts:131-294`——首次审批门、pre 可 block/改入参、post 只追加 notes/content 替换（`:234-251`）、失败也执行 post 但 rethrow（`:219-233`）。
- 会话结束/退出：`ide/hooks/hooksService.ts:328-345`（session-end）、`:360-412`（pre-shutdown 可拒绝退出）；`shutdownGateWiring.ts:119-160` 接线。
- 审批/状态：`hooksApprovalCore.ts`、`hooksStateStore.ts`；插件钩子通过 Provider 合并（`plugins/pluginHooksProvider.ts:14-28`）。
- Agent 循环内 hooks：`src/main/utils/aiHelper/aiRuntime/core/hooks/HooksRunner.ts:28-233`、`aiHelper/ai/feature/types.ts:50-82`——仅 `onStart/prepareStep/onStepFinish/onToolExecutionStart/onToolExecutionEnd/onFinish/onError`，**无 context/tool 拦截/session/turn 事件**。
- 接线点：`ideChatService.ts:7617`（创建工具 hook runtime）、`:7675`（session-end）。

### 3.2 Skills hooks / 定时任务残留

- Skills 本身无 hooks；插件 hooks 才进入 `hooksService`（`pluginHooksProvider.ts:14-28`、`pluginContribution.ts:156-157`）。
- 旧「定时 Agent 任务」已下线：`nodeServer/consts/__tests__/scheduledTaskDecommission.test.ts:24-48`（路由/执行器/服务删除，仅保留 store）。
- 泛化定时能力不存在；现有定时仅 `IdeSchedulerService`（日报）与 `onebotReminderBridge.ts:38-50`（QQ 提醒）。

### 3.3 petDesktop 事件

- 宠物 API 事件：`src/main/utils/petDesktop/petApiEventBridge.ts:10-70`（say/whisper/anim/playback/position/sleep/wake/balance，requestId 回执通道）。
- 工作事件桥：`petIdeEventBridge.ts:22-27`（1s 轮询）、`:35-120`（work-start/work-end/work-long/waiting-input/subtask-settled/usage-report），数据源为 `ideChatService` 快照与 usage 统计。
- 深度事件：`petDeepBridge.ts:1-20`——订阅 `addIdeChatEventObserver` + `runtimeEvents`，把 turn/tool/审批事件映射为宠物事件。
- 结论：下游自有 UI 事件面，上游无对应物；不在本域搬运清单内，仅作为「事件观察者」已存在的证据。

### 3.4 后台任务 / 队列

- 管理器：`src/main/utils/aiRuntime/ide/chat/asyncJobManagerCore.ts:283-1216`——注册（`:366-456`）、结算（`:459-495`）、按线程投递队列与退避（`:593-652`）、retention/consumed 双档驱逐（`:655-676`）、watch/consume/ack（`:767-945`）、cancel/按 owner 回收（`:974-1139`）、dispose（`:1183-1216`）。
- 持久化/复活：`asyncJobJournalCore.ts:138-300`、`asyncJobReviveCore.ts:1-100`、`asyncJobJournalFile.ts`、`chatRpc.ts:5560-5640`（启动恢复中断任务）。
- worker 作业镜像：`workerAsyncJobRegistry.ts`、`asyncJobRpc.ts:52-95`（snapshot/cancel 合并主进程与 worker）。
- 投递/事件：`ideAsyncJobs.ts:144-249`（初始化/延迟投递）、`:406-424`（服务完成直投 yield queue）、`:571-660`（async result/notify/steer 出队）；`chatRpc.ts:5655-5700`（onJobSettled/onJobsChanged 合帧）。
- 前台转后台：`ideChatService.ts:10052-10190`（`resolveAutoBackgroundWaitMs` + `raceJobSettlement` + `register`）。
- 缺口证据：`asyncJobManagerCore.ts:655-676` 驱逐直接 `jobs.delete`，无墓碑；`asyncJobRpc.ts:92` 仅返回 `job not found or not running`。

### 3.5 nodeServer 定时能力

- `IdeSchedulerService`：`nodeServer/server/scheduler/IdeSchedulerService.ts:31-150`——30s tick、`ticking` 防重入、`running` 按任务防并发、`runNow` 拒绝并发。
- 纯核：`schedulerCore.ts:58-166`——仅 `HH:mm`、每日最多 3 个时刻、`nextOccurrence`/`latestDueOccurrence`/每日上限/补跑。
- 类型/存储：`schedulerTypes.ts:63-96`（daily times + sites + pushTarget + recentRuns）、`schedulerStore.ts:54-100`（SQLite 表）。
- 执行：`schedulerTaskExecutor.ts:41-96`（拉站点→建日报线程→无头轮→推送→记账）。
- 结论：有「每日固定时刻 + 站点日报」自动化，**无通用提示词/时长/时钟/reset 调度**。

### 3.6 ideChatService 事件

- 事件观察者：`ideChatService.ts:20429-20450`（`addIdeChatEventObserver`，Set 隔离异常）。
- 线程事件：`ideChatThreadEventBus.ts:13-58`（threadId → sink，异常隔离）。
- 运行时事件/指标：`runtimeObservabilityHost.ts:22-60`（`runtimeEvents`、`emitRuntimeEvent`、span/profiler）。
- 后台任务事件已接：`chatRpc.ts:5655-5700`（settled/jobs_changed → `async_job_update`）。

### 3.7 Daemon

- `services/daemon/unified/*` 已具备：协议/存储/日志/租约/空闲/容量淘汰/重启退避/就绪(日志+端口)/detached 存活/完成确认。
- 缺口：`unitTable.ts:622-634` 服务通知直接 `lines.slice(0,100)`，无批窗/上限/`stopped`；`procRuntime.ts:361-385` 只在启动后探测端口，无启动前占用预检；`unitTypes.ts:40-129` 无 `adopted` 字段；无终态历史裁剪。

### 3.8 覆盖结论

| 上游域 | 下游状态 | 结论 |
|---|---|---|
| Hooks 事件全集 | 仅 4 kind + 审批/状态 | 事件面不全；纯聚合 helper 可借 |
| Hooks 执行顺序/超时/失败隔离 | 有（脚本模型） | 语义等价；失败策略相反（待决） |
| `/schedule` | 无 | **主要缺口** |
| async job 生命周期 | 主体齐全 + journal/revive | 仅墓碑/预结算/排空等细项 |
| auto-background / notify | 已逐函数对齐 | 不重复搬 |
| daemon 服务监管 | 主体齐全 | notify 批次化/端口预检/接入外部进程/裁剪 |

---

## 4. 可搬运候选（表格）

> 口径：可搬运性 = 纯逻辑 / 需 UI / 需平台权限；价值 = 高/中/低；工作量 = 低/中/高；「区间」注明是否 19.4.0 新特性。

| ID | 能力 | 上游证据 | 下游缺口 | 可搬运性 | 价值 | 工作量 | 风险 | 依赖 | 建议 |
|---|---|---|---|---|---|---|---|---|---|
| C-01 | 通用定时提示词纯核（解析/到期/补发/取消/持久化） | `session/scheduled-prompts.ts:83-94,100-226,240-313,326-348`；`test/scheduled-prompts.test.ts:27-215`；`f35dec6ead`（**区间新增**） | 仅日报调度器（`schedulerCore.ts:88-166`）；无通用 schedule；旧任务已下线 | 纯逻辑（会话投递需接线） | 高 | 中 | 与现有调度器并存；持久化 schema 变更；UI 需产品确认 | 无（reset 分支依赖 usage 窗口数据，未确认） | **立即**（纯核先行） |
| C-02 | hooks 共享事件聚合 + 非法 context 丢弃 + tool_result 按字段合并 | `shared-events.ts:222-247`（**新增**）、`:491-556`；`hooks/runner.ts:289-337,377-451`；`hooks/tool-wrapper.ts:48-149` | `hookContractCore.ts:50-155` 仅 block/override/content；`toolHooksCore.ts:234-251` 无 details/isError 合并；无 context 链 | 纯逻辑（需扩事件面） | 中高 | 中 | 与既有脚本 hooks 语义冲突；需产品确认事件面 | hooks 事件面（66 §4 P2 已登记） | 条件搬运（先 helper/字段合并） |
| C-03 | hook 失败/超时 fail-safe（默认阻断工具） | `hooks/tool-wrapper.ts:77-83`；`hooks/runner.ts:339-343` | `hookContractCore.ts:73-95` 错误后 `allowed` 仍 true；`toolHooksCore.ts:203-215` 仅显式 block | 策略（非纯函数） | 高（安全） | 低 | hook 崩溃导致工具全阻断；需熔断/开关 | 产品策略 | **待决** |
| C-04 | 后台任务驱逐墓碑 + 立即回收 | `job-manager.ts:127-140,1003-1022,1371-1399`（`EVICTED_JOB_LIMIT=256`）；`job-control.ts:576-588`；`tools/wait.ts:459-465`；`internal-urls/proc-protocol.ts:149-150,397-400` | `asyncJobManagerCore.ts:655-676` 直接删除；`:948-971` 只清投递不清行；`asyncJobRpc.ts:92` 只报 not found | 纯逻辑 | 中 | 低 | 内存上限；owner 过滤；与 worker 作业合并口径 | 无 | **立即**（存量缺口） |
| C-05 | 预结算发布（publishCompleted/publishFailed） | `job-manager.ts:402-414,728-791`（存量） | `ideAsyncJobs.ts:406-424` 服务完成绕过 manager；无 publish 行/去重/回收 | 纯逻辑 | 中 | 中 | 服务完成有意 `epochExempt`，走 manager 会改变语义；重复投递 | C-04（墓碑，可选） | **待决/延后** |
| C-06 | 全量等待与投递排空（waitForAll/drainDeliveries/getDeliveryState） | `job-manager.ts:871-889,1024-1026,1118-1191`（存量） | `asyncJobManagerCore.ts:1183-1216` dispose 清空未排空；无 state/drain API | 纯逻辑 | 中低 | 低 | 关闭时开轮次不合适；只应内联注入 | 无 | 延后（P2） |
| C-07 | daemon 服务 notify 批次化（OutputNotifier refill:false） | `async/notify.ts:28-37,50-58,87-176`；`daemon/units.ts:2127-2158`（存量） | `unified/unitTable.ts:622-634` 直接 slice 100、`stopped:false`；已有 `asyncNotifyCore.ts:10-16,145-280` 可复用 | 纯逻辑/接线 | 中 | 低 | 行为变化需 UI 验收；服务无 deadline | 无 | **立即** |
| C-08 | daemon ready.port 启动前占用预检 | `daemon/units.ts:1529-1538`；`daemon-types.ts:11-17`（存量） | `unified/procRuntime.ts:361-385` 仅启动后轮询；外部进程占用会假就绪 | 纯逻辑（端口探测） | 中（正确性） | 低 | 探测竞态；需只作提示而非硬保证 | 无 | **立即** |
| C-09 | daemon 外部进程接管（adopted） | `daemon-types.ts:98`；`daemon/units.ts:1563-1629,2358,2471-2523`（存量） | `unitTypes.ts:40-129` 无 adopted；`unitLifecycle.ts` 无 adopt 路径 | 需平台权限 | 中 | 中高 | 进程归属/终止语义；Windows 权限；只停不重启 | 产品确认 | 延后（P3） |
| C-10 | daemon 终态历史裁剪（per-scope 10） | `daemon/units.ts:64,2288-2304`（存量） | `unified/unitTable.ts` 无 prune；终态行随进程长期累积 | 纯逻辑 | 低 | 低 | 误删仍被 pending completion 引用的行 | 无 | 延后（P3） |

### 4.1 候选落点与测试

| ID | 落点（下游） | 测试 |
|---|---|---|
| C-01 | 新建 `nodeServer/server/scheduler/scheduledPromptCore.ts`（parse/resolve/scheduler 纯核）；`schedulerStore` 加 prompt 表或 task kind；`schedulerRpc` 加 list/cancel；`IdeSchedulerService` 加 prompt tick；渲染复用调度器页面 | 迁移上游用例：duration/clock/reset 解析、非法拒绝、busy 重试、取消、overdue 补发、id 递增、持久化重开、排队到运行中轮次后 |
| C-02 | `core/hookContractCore.ts` 加 `dropMalformedContextMessages`/`mergeToolResultPatches`；`hookResultCore.ts` 扩 `details`/`isError`；`toolHooksCore.ts` 使用合并 | 对齐 `test/hook-tool-wrapper-input.test.ts` 6 条；malformed context 3 条；details/isError 不改失败态 |
| C-03 | `ide/hooks/toolHooksCore.ts` pre 分支 + 设置/熔断 | hook 错误/超时 → block；显式 `allowed:true` 可放行；连续失败熔断 |
| C-04 | `asyncJobManagerCore.ts`（`EvictedJob`/`getEvictedJob(s)`/`evictCompletedJobs`）；`asyncJobRpc.ts` 返回墓碑；`formatIdeJobRow` | expired/cleared、delivered 标记、256 淘汰、跨 owner 拒绝、立即回收清投递 |
| C-05 | `asyncJobManagerCore.ts` 加 `publishCompleted/publishFailed`；`ideAsyncJobs.enqueueServiceCompletion` 决定是否改走 manager | 不占槽、completed/failed 入队、retention/consumed、重复 jobId、epochExempt 保持 |
| C-06 | `asyncJobManagerCore.ts` 加 `getDeliveryState/hasPendingDeliveries/drainDeliveries` | 有界等待、超时 false、排空顺序、dispose 不丢已完成结果 |
| C-07 | `unified/unitTable.ts:622-634` 改 `OutputNotifier`（`refill:false`）；`unitEntry.notifyOf` 传递 `stopped` | 200ms 批窗、50 行上限、30 批停止、finish 补发、空匹配不发 |
| C-08 | `unified/procRuntime.ts` 启动前探测（或 `unitLifecycle.openProc`） | 占用端口 → 拒绝并提示；空闲端口 → 正常启动；探测失败不阻断 |
| C-09 | `unitTypes.ts` 加 `adopted`；`unitLifecycle/procRuntime` 加 adopt/observe/terminate | pid 存活/退出、日志软链、终止进程组、不重启、与已有单位冲突拒绝 |
| C-10 | `unified/unitTable.ts` 增加 `pruneHistory`；保留 pending completion | 只保留最新 10、pending 不裁剪、跨 scope 隔离 |

---

## 5. 与已知 P0 的耦合

1. **P0-05 工具循环（必须先行约束）**
   - hook 改写 `tool_call.input` 必须发生在工具循环安排与循环指纹计算之前；否则 `unresolvedToolCallIds` / 参数漂移指纹会看到「旧 args」，与真正执行内容不一致（上游语义见 `shared-events.ts:443-460` 与 `tool-wrapper.ts:66-76`）。
   - `tool_result` 的 content/details 可改，但 `isError` 不得被后置 hook 从失败改成功（上游 `tool-wrapper.ts:118-120` 明确「patch 不会把失败变成功」）。下游 `toolHooksCore.ts:245-250` 同样保留 `isError`，扩展时必须维持。
   - 结论：C-02/C-03 不得单独改 `ideToolCallLoopGuard`；应与 P0-05 同 PR 或明确 hook 关闭时零行为。
2. **P0-12 SQLite（C-01 前置）**
   - 定时提示若沿用 `schedulerStore`（`schedulerStore.ts:54-100`），新增表/列必须走幂等 schema 与有界 BUSY 重试（R5-06/R6-01/R8）；禁止依赖「表不存在就删库重建」。
   - C-04/C-06 为内存态，无 P0-12 耦合。
3. **R5-08 循环/重试（计数分离）**
   - 投递重试（500ms base / 30s max；`asyncJobManagerCore.ts:642-650`）与模型自动重试（`autoRetryGateCore`）是两套；C-01 的 `BUSY_RETRY_MS=2s` 也不是模型重试。
   - 禁止为「定时提示未送达」接入模型 auto-retry，避免同一失败被计费/计数两次。
4. **P0-11 job slug（明确不重复实现）**
   - 下游保持 `job_<time>_<counter>`（`asyncJobManagerCore.ts:394-410`）与 `proc://` 兼容；C-04/C-05 不引入 slug 迁移，只补墓碑/发布。
5. **66 §4 P2「Hooks 共享事件」**
   - C-02 与该条是同一能力的细化；登记时合并，不新增第二条 P2。
6. **G-10（`imported` 外部工具配置收敛 / `putMCPServer`）**
   - 属 03 扩展/MCP 轨，与 hooks/自动化/后台作业无直接关系；本轮不重复登记。

---

## 6. 排序建议

1. **第一批（立即，纯逻辑、无产品阻塞）**
   - C-01 纯核（`parseScheduleCommand`/`resolveScheduleWhen`/`PromptScheduler`/快照读取）先落 Jest，再接 store/RPC/UI。
   - C-04 驱逐墓碑 + 立即回收（独立于定时与 hooks，风险最低）。
   - C-08 端口启动前预检（正确性缺陷，小改动）。
   - C-07 daemon notify 批次化（复用现有 `asyncNotifyCore`，只改服务侧接线）。
2. **第二批（条件）**
   - C-02 先搬 `dropMalformedContextMessages` 与 tool_result 字段合并；事件面扩展与 UI 另行确认。
3. **第三批（待决）**
   - C-03 hook 失败策略：需产品在「安全阻断」与「脚本崩溃可用性」之间拍板，并设计熔断/开关。
   - C-05 预结算发布：需确认服务完成是否必须保持 `epochExempt`；若必须，保持现有直投，不为统一而统一。
4. **第四批（延后）**
   - C-06 排空/全量等待（仅当关闭流程需要保证回执时）。
   - C-09 外部进程接管、C-10 历史裁剪（daemon 产品化后续）。

---

## 7. 风险与待决

### 7.1 未确认（本轮静态只读，无实机验证）

- C-01 的 `reset/limit` 分支依赖下游是否已有「usage 窗口 `resetsAt` + blockedUntil」数据结构；当前只见 `classifyUsageLimitKind`（`core/usageLimitKindCore.ts:1-13`）与 `retryAfter` 解析，未见窗口列表。
- 下游 `followUp` 队列是否支持把定时提示作为「用户下一条消息」排队（对标上游 `getQueuedMessages().followUp`）；需核对 `ideChatQueue`/`dispatchFollowUpEntry` 的实际语义。
- worker 作业（`workerAsyncJobRegistry`）是否需要墓碑；C-04 只覆盖主进程 `IdeAsyncJobManagerCore`，worker 侧是否合并需确认。
- C-08 端口预检在 Windows 上的错误文案/权限行为（`net.connect` vs `listeningHost`）未实测。
- C-09 接管外部进程的终止语义（进程组、子进程、UAC）未实测。
- C-02 是否扩展 hooks 事件面（session/turn/context）需产品确认；在确认前不应修改 `.yuna/hooks.json` 的 4 kind 契约。

### 7.2 主要风险

1. **双调度器并存**：C-01 与 `IdeSchedulerService` 可能重复触发/重复 UI；建议以 `task kind` 或独立表隔离，统一 tick 与 `running` 防并发。
2. **hooks 语义冲突**：下游脚本 hooks 是 fail-open（`hookContractCore.ts:73-95`），上游 in-process hooks 是 fail-safe（`tool-wrapper.ts:77-83`）；直接改会改变现有工作区行为。
3. **SQLite schema**：C-01 新表/列必须幂等，避免与 P0-12 并发 init 冲突。
4. **daemon 行为变化**：C-07 批次化会改变服务通知节奏；C-08 端口预检可能误报竞态，应只作提示并保留启动后探测。
5. **内存/生命周期**：C-04 墓碑上限 256、C-10 每 scope 10 个终态；需在多窗口/多 daemon scope 下验证不误删。
6. **重复实现**：auto-background、OutputNotifier、async job manager 主体已覆盖；后续实现前必须逐函数对拍，禁止整包替换。

---

## 8. 结论

- 本域（Hooks / 自动化 / 定时 / 后台作业）在 19.4.0 的**真正新增**是 `/schedule` 通用定时提示与两个共享事件 helper；其余 hooks/job/daemon 语义在 19.2.1 已存在。
- 下游 hooks、后台任务、定时日报、daemon 均已形成较完整体系；缺口集中在「通用提示词调度」「hook 共享聚合/失败策略」「job 墓碑/排空」「daemon notify/端口预检/外部进程/裁剪」。
- **候选 10 项，建议立即搬运 4 项（C-01、C-04、C-07、C-08）**；C-02 为条件搬运；C-03/C-05 待产品拍板；C-06/C-09/C-10 延后。
- 所有候选均不依赖 19.4.1；C-01 需注意 P0-12 SQLite，C-02/C-03 需服从 P0-05 工具循环，C-01/C-06 需与 R5-08 重试计数分离，P0-11 job slug 保持延后。

---

*证据边界：本轮仅静态只读比对上游 tag `v19.2.1`/`v19.4.0`/`v19.4.1` 与下游源码；未运行构建/测试/安装，未修改业务代码或上游仓库。下游工作区存在其他会话改动，本文件不触碰。*
