---
role: implementation-plan
scope: ide/yuna chat
status: in-progress
---

# 消息等待队列 — 落地方案（IDE/yuna 对话）

## 背景

IDE（yuna）Agent 对话在模型执行期间无法继续接收用户输入：`chat:send` 一旦发现线程正在运行即返回 `chat-in-flight` 拒绝。用户期望「边执行边继续发送」，新消息进入**每会话独立的 FIFO 等待队列**，待当前回合与全部后台工作结束后按序自动提交。

## 决策基线（已与用户确认）

| 编号 | 决策 |
| --- | --- |
| 目标界面 | IDE(yuna) `AgentChatPanel`；新建独立队列（不改动共享对话的 `useFollowupQueue`/`QueuedFollowupsDock`） |
| 持久化 | 主进程会话快照（electron-store `IDE_YUNA_CHAT_STORE`，`IdeChatSnapshot`） |
| 齐活判定 | **最严**：回合 done ∧ 无运行中 async job ∧ 无子 Agent 任务 ∧ 无待审批/待输入 ∧ 无已排程未派发 follow-up ∧ 无处理中 steer ∧ `agentSessions` 状态非 `running`/`waiting_input` |
| 终止回填 | 手动/意外终止 → 全量待发消息**合并进一个输入框**；顺序=**队列在前、当前草稿在后** |
| 编辑 | 原子「取出 + 回填」；取消不发送则内容留在输入框 |
| 按钮2（终止并发送） | 终止**只发队首，其余保留**（区别于普通终止的全量回填） |
| 应用重启 | **自动继续排空**（先做崩溃对账） |
| 暂停/恢复 | 保留（会话级 flag） |
| 排序 | 拖拽（复用 `@dnd-kit/sortable`，范例 `.../settings/codeCli/ReorderableList.tsx`，无新依赖） |

## 架构

### 分层职责

- **主进程（权威）**：队列 schema、齐活判定、出队编排、终止回填、崩溃对账。理由：所有阻塞信号（runningTurns / job manager / 子 Agent / pendingInteractions）均为主进程权威状态；出队必须在窗口未打开、线程不可见时仍可进行；单线程事件循环 + 同步置位天然杜绝并发重复派发。
- **渲染层（纯视图）**：渲染队列、发起 CRUD RPC、composer 回填合并、发送路由。

### 数据模型（快照新增，顶层 Record 对齐 `messages`）

```ts
// 快照新增字段
pendingQueues: Record<string, IdeChatQueuedMessage[]>;
pausedQueueThreads?: Record<string, boolean>; // 会话级暂停

interface IdeChatQueuedMessage {
  id: string; // 稳定 ID，跨持久化
  createdAt: number;
  status: 'queued' | 'dispatching' | 'promoted'; // dispatching=已取出待派发（崩溃对账）
  text: string; // 同 chat:send 载荷
  parts: UserMessagePart[]; // 无损：text/file_ref/image_ref/command/skill_invoke
  mode: ChatMode; // agent/plan/team/debug/ask
  modelId?: string;
  planExecute?: unknown;
}
```

- `streamNonce` 派发时新生成、不落库。
- 预览不落库，渲染层从 `parts` 派生（文本摘要 + 图片/文件/skill 计数）。
- 下发：并入既有 `agent_session_sync`，并在变更时推 `queue_update{threadId, queue, paused}`（全量替换）。

### 主进程模块 `ideChatQueue.ts`（新增）

- **纯函数**（便于 Jest TDD）：`enqueue / reorder / remove / take / clear / serialize / reconcile`。
- **`isThreadFullyIdle(threadId)`**：叠加全部阻塞源（见决策基线「齐活判定」）。
- **`attemptDrain(threadId)`**（单一幂等入口）：
  1. 空 / 队首 `dispatching` / `paused` / 非齐活 → return；
  2. **同步**置队首 `dispatching`；
  3. 内部直调 `startChatSend`（保留其守卫作双保险）；成功 → 移出队列 + 推 `queue_update`；失败 → 移出 + 推 `queue_item_failed`（渲染层回填 + toast，防丢内容）。
- **触发点**：`done`（仅干净结束）、`async_job_update(job_settled)`、`sub_agent_background_done`、follow-up 派发器「不派发」回调点（与出队串行化）、`queue:enqueue` 时（空闲即退化为直发）。
- **`flushQueueToComposer(threadId)`**：普通终止/意外错误 → 取出全部 `queued` → 推 `queue_flushed`。
- **重启对账**：`dispatching/promoted` 回到 `queued`（若 `messages` 尾部已有等值用户消息则丢弃）；随后对空闲线程 `attemptDrain`。

### RPC 接口（复用 `NodeIPCServerUrl.IdeChatRpc` 通道，无需改 preload）

| action | 职责 |
| --- | --- |
| `queue:enqueue` | 追加队尾（空闲/执行中均可） |
| `queue:reorder` | 按 `orderedIds` 重排（校验同集合） |
| `queue:remove` | 删除（`dispatching` 拒绝） |
| `queue:take` | 原子取出 + 返回 parts（编辑用） |
| `queue:terminateAndSendHead` | 以 `queuePolicy='keep-head'` 中止回合 + 立即派发队首 |
| `queue:clear` | 清空非 dispatching 项 |
| `queue:pause` / `queue:resume` | 会话级暂停/恢复 |

普通 `chat:abort` 走 `queuePolicy='flush-all'`。

### 渲染层

- 新组件 `AgentBottomQueuePanel`（拆子文件，遵守 250 行规则），插入 `AgentChatPanel` 的 `commandStack` 内、`AgentBottomTodoPanel` 与 composer 之间；复用 `pushup/overlay` 布局机 + 平行 CSS `ref-bottom-queue-*`；默认折叠、仅非空显示、0→1 自动展开一次；折叠行「N 条待发送 · 下一条：<摘要>」+ 暂停/恢复。
- 行内：左 `GripVertical` 拖拽手柄（dnd-kit）；右三按钮 = 编辑 / 终止并发送（仅队首）/ 删除；`dispatching` 行操作置灰。
- 新 hook `usePendingQueue`（订阅 `queue_update`/`agent_session_sync`，暴露 CRUD + 回填）。
- 发送路由：`useStreamingChat.sendMessage` 在 `awaitingReply` 时改走 `queue:enqueue`；并将 `chat:send` 的 `chat-in-flight` 作为「改走入队」兜底。
- 回填合并：`queue_flushed` → 若当前正看该会话 → 队列项按 FIFO 依次 `partsToSegments` 拼接（条间插空行文本 part），当前草稿追加最后 → `setComposerSegments`；未看则暂存该会话，进入时回填。

## 边界情况

- 入队永不触碰队首；`dispatching` 盾牌挡编辑/删除/重排；渲染层乐观误判由 `chat-in-flight` 兜底。
- `/compact`、`/goal` 在派发时由 `startChatSend` 既有拦截器处理（零新增代码，语义正确）。
- 终止并发送（按钮2）：`queuePolicy='keep-head'`，其余保留继续排队。

## 风险 Top3

1. 齐活判定不完整 → 交叉串台；靠最严白名单 + 真值表测试 + 默认拒绝。
2. R8 跨窗口回填/合并 → 易丢内容或误覆盖草稿。
3. 崩溃对账 + 终止 abort 策略传递 → 易双发/静默错误。

## 分期实施

- **P0（主进程）**：`ideChatQueue.ts` 纯逻辑 + 快照 `pendingQueues` 迁移/对账。
- **P1（主进程）**：RPC cases + `queue_update`/`queue_flushed` 事件 + 出队触发挂载 + abort/error→flush + `chat-in-flight` 回退契约。
- **P2（渲染）**：`AgentBottomQueuePanel` + `usePendingQueue` + CSS + 折叠/展开 + 预览。
- **P3（渲染）**：发送路由改造 + 回填合并 + 按钮2接线。
- **P4（打磨）**：暂停/恢复、重启自动排空对账、多窗口兜底、Jest 覆盖队列纯逻辑。

**首刀（本阶段交付）**：P0 + P1 的 `queue:enqueue` + `done` 自动出队 + P2 折叠行 → 打通「执行中入队 → 完成自动发送」最小闭环。

## 首刀完成记录

- 主进程：`ideChatQueue.ts`（纯逻辑 + 单测 14 例）、`asyncJobManagerCore.hasRunningJobsForThread`、`ideAsyncJobs.hasPendingFollowUps/hasRunningAsyncJobsForThread`、`chatRpc` 快照字段/`isThreadFullyIdle`/`attemptDrain`/`queue:enqueue`/`queue:list`/`queue_update`/`queue_item_failed`/重启对账 + 启动排空；`asyncJobManagerCore` 新增单测。
- 渲染层：`usePendingQueue`、`useBottomQueuePanel`、`AgentBottomQueuePanel`、`AgentBottomQueueItemRow`、`queueIpc`、`queuePreview`、`queueTypes`、`ipcTypes` 事件类型、`AgentChatPanel` 接入、`useStreamingChat` 发送路由（执行中改入队，保留 steer 兜底）、`ref-bottom-queue-*` 样式、i18n。
- 验证：`jest`（主进程 33 例 / 渲染层 7 例）、`tsc`（main + renderer）、`eslint`、`pnpm run rules:check` 全部通过。
- 已知边界：渲染层 `effectiveMode !== 'team'` 时才入队（团队消息不入队）；`/compact`、`/goal` 在派发时由 `startChatSend` 拦截处理。

## P3/P4 完成记录

- 主进程：`ideChatQueue.takeQueued` 纯函数（+3 例单测）、RPC `queue:reorder`/`queue:remove`/`queue:take`/`queue:clear`/`queue:pause`/`queue:resume`/`queue:terminateAndSendHead`、`queue_flushed` 事件、`flushQueueToComposer`、`queueAbortPolicyByThread`（`flush`/`keep-head`）与 `onSettled` 中止分支。
- 渲染层：`queueBackfill`（合并规则：队列在前、草稿在后、空行分隔、保留 parts）、`queueIpc` 新增 7 个封装（+单测）、`usePendingQueue` 全操作 + `queue_flushed`/`queue_item_failed` 处理、`useBottomQueuePanel` 各操作处理器 + busy 态、`AgentBottomQueueItemRow`（dnd-kit 拖拽手柄 + 编辑/终止并发送/删除 + loading）、`AgentBottomQueuePanel`（DndContext + 暂停按钮）、`chat` 落盘接线、i18n、CSS。
- 验证：主进程 540 例（42 套件）与队列单测 36 例、渲染层 275 例（34 套件）、`tsc`（main + renderer）、`eslint`、`pnpm run rules:check` 全部通过。
- 已知边界：终止/意外错误的跨窗口回填只作用于“当前正在查看该会话”的窗口（离屏暂存未做）；dnd-kit 拖拽位移使用内联 transform（与既有 `ReorderableList` 同款）；`queue:terminateAndSendHead`/`chat:abort` 在无运行回合时的策略项残留（`flush` 残留无害）。

## 出队滞留与主题对齐修复（2026-10-08）

- 根因：出队触发点实现与设计不符——`sub_agent_background_done` 从未接线（计划列出但缺失），且 `scheduleQueueDrain` 的有限重试只覆盖「运行态未摘除」，其余阻塞源（后台任务 / 后续轮派发泵 / 活跃子 Agent / 交互门 / 会话态）一律依赖「各自触发」；任一漏触发即队首永久滞留（表现为「任务已完成/已停止，队列消息不再发出」）。
- 主进程补触发点：子代理任务终态（`registerSubAgentLiveTextSink` 的清段信号）此前无出队触发，现于该路径补 `scheduleQueueDrain`。
- 主进程兜底自愈：新增纯函数 `selectThreadsWithDrainableHead`（+3 例单测）与周期性出队看门狗（2s；仅存在待发队列时运行、队列清空即停表；不绕过 `paused` 与齐活判定），作为各触发路径的安全网。
- 渲染层主题对齐：补 `:root[data-color-scheme='light'] .ref-bottom-queue-*` 专项覆盖（head / hover / list-frame 含浅色阴影 / chip / paused / 暂停与操作 hover），并给 head / list-frame 增加不透明主题底色回退，防 `color-mix` 不可用时透明露底（浅色下会显成白底）。
- 验证：队列单测 19 例通过；主进程 86 套件中 2 项既有并行 flaky（`asyncJobManagerCore`、`gitRpcSmartCommit`）单独运行通过；`typecheck-split`、`eslint`、`rules:check` 全绿。运行态端到端未实测（需真实模型调用与子代理后台任务场景）。

## 涉及文件

- 新增：`src/main/utils/aiRuntime/ide/chat/ideChatQueue.ts`
- 新增测试：`src/main/utils/aiRuntime/ide/chat/__tests__/ideChatQueue.test.ts`
- 修改：`src/main/utils/nodeServer/server/ideAsync/chatRpc.ts`（RPC cases、事件、触发挂载、abort/error 钩子、快照字段）
- 复用（未修改）：`src/main/utils/aiRuntime/ide/chat/ideChatService.ts`（所需信号 `isIdeChatRunning`/`listSubAgentSnapshotViews`/`pushIdeChatEvent` 等均已导出，无需改动）
- 修改：`src/main/utils/aiRuntime/ide/chat/ideAsyncJobs.ts`（暴露「每线程待处理/已排程」查询，如缺失）
- 新增：`src/renderer/packages/ide/src/features/yuna/components/panel/AgentBottomQueuePanel.tsx`
- 新增：`src/renderer/packages/ide/src/features/yuna/hooks/usePendingQueue.ts`
- 修改：`src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel.tsx`（commandStack 插槽）
- 修改：`src/renderer/packages/ide/src/features/yuna/hooks/useStreamingChat.ts`（发送路由）
- 修改：`src/renderer/packages/ide/src/features/yuna/styles/index.css`（`ref-bottom-queue-*`）

## 验收与修复记录（一轮，3 个独立验证者）

主题契合：基准色一律 `--void-*`；补齐 `:root[data-color-scheme='light'] .ref-bottom-queue-*` 浅色覆盖（head/head:hover/list-frame 含浅色阴影/item/chip/paused/暂停按钮/操作 hover），与相邻 `ref-bottom-todo-*` 同款处理。

修复项：
- 内容丢失：`queue_item_failed` 渲染层改为回填草稿（离屏会话暂存、切回再回填），不再仅本地剔除。
- 线程删除：`threads:delete` 联动清理 `pendingQueues`/`pausedQueueThreads`/中止策略；`reconcileQueuesOnLoad` 丢弃已删线程残留，杜绝重启后对幽灵线程派发。
- 团队回合：`dispatchTeamTurn` 的 `onFinish` 触发队列出队（此前团队结束后队列滞留）。
- 时序：`scheduleQueueDrain` 改为有限次重试（防记忆抽取等异步收尾延迟 `runningTurns` 摘除导致队首滞留）。
- 策略残留：`onSettled` 无论终态先取出并清除中止策略；`queue:terminateAndSendHead` 无运行回合时不置策略、直接排空，并回传 `{queue,paused}`。
- 孤儿功能清理：移除未接线的 `queue:clear` RPC 与 `usePendingQueue.enqueue`/`clear`，及 `clearQueued` 纯函数（含测试）。
- 结构：`useBottomQueuePanel` 拆出 `useBottomQueueActions`（文件 ≤250 行）。

验证：`jest` 主进程 539 例（42 套件）+ 渲染层 315 例（37 套件）、`tsc`（main + renderer）、`eslint`、`pnpm run rules:check` 全部通过。
