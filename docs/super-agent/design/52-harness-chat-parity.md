# 52 · Harness 对话视图与主对话能力对齐

> 设计文档 · 2026-12-03 · 上游：用户反馈三点（假死感/缺操作栏/缺 skills 富内容）+ AskUserQuestion 已拍板：流式体验=完整 LiveAssistantTail 级；操作栏=全套含 rewind/fork；重试语义=chat:send 重发 + 转工单新工单两种都要。

## 一、背景

harness 对话视图（`HarnessConversationView`）复用了主对话的消息底座（`ChatMessage` / `ChatMarkdown` / `UserMessageBubble` / `ChatComposer`），但只传了最小 props，导致三类体验缺口：

| 缺口 | 根因 | 用户感知 |
|------|------|---------|
| 「分析中」假死 | 流式尾部只有 spinner + 600 字截断（`HarnessConversationView` L208-219），side store 已收集 thinking/toolPreview/blocks 切片但未消费；无停止按钮 | 只能死等 |
| 无操作栏 | 未接 `useTurnActions` / `useRewindSession` / `TurnActionsBar` | 不能复制/重试/回退 |
| skills 显示为纯文本 | 用户气泡未传 `knownSlashCommands`；助手消息未传 `agentUi`/`thinking`，`/dynamic-ui` 与 `./skill` 不渲染 chip，dynamic-ui 围栏（图表/原型）不渲染 widget | 历史里看到原始标记 |

**关键事实**：`sideLiveStreamStore` 的 `SideLiveState` 已包含 `text/thinking/toolPreview/blocks` 四切片（与主对话全局 streamingStore 同形），`useSideConversationChat.handleChatEvent` 已用 `applyLiveAgentChatPayload` 累积全部结构化块。**数据已齐，缺的只是渲染消费。**

## 二、决策记录（已与用户确认）

1. 流式体验：**完整级**——thinking 思考卡（用时秒数）、工具预览、live 工具块、dynamic-ui 流式渐进 widget、agent working 指示全部接入；停止按钮接 `chat:abort`。
2. 操作栏：**全套**——copy / edit（降级为填入草稿）/ retry（chat:send 重发）/ continue / rewind（含撤销）/ fork（完成后跳 IDE 主窗口新线程），另加「转工单重试」入口。
3. skills：斜杠/技能 chip + 富内容渲染全量接入；HTML report 类 skills 仓库内无专用预览卡（全仓无 html 预览组件），其产出经外部文件打开，本期不做新预览组件。

## 三、P1 · 流式「分析中」完整体验

### 3.1 HarnessLiveTail（新组件）

`features/harness/components/conversation/HarnessLiveTail.tsx`：

- **不复用** `LiveAssistantTail` 本体（深度耦合全局 streamingStore + preflight 布局 + 回退集合等十余 props），而是**复刻其 assistant 变体渲染逻辑**，数据源改为 `useSideConversationChat` 的 `liveStream`（SideLiveState）。
- 渲染分支（与主对话一致）：
  - 空正文 + 无工具预览 → pending 三点；有 blocks/thinking → `ref-bubble-working` 执行中指示
  - 有内容 → `ChatMarkdown` 传 `agentUi` / `liveAgentBlocksState` / `liveThoughtMeta` / `streamingToolPreview` / `typewriter` / `hidePendingActivityTextCluster` / `skipPlanTodo` / `renderMode="outcome"`——thinking 卡、工具预览、live 工具块、widget 流式渐进全部由 ChatMarkdown 内部分发，harness 无需自绘
- 性能指纹：复用 `liveTailFrameGate`（`isSameLiveTailFrame` / `quantizeThoughtElapsed`），等价帧直接复用节点
- thinking 心跳：本地 1s interval hook（`useThinkingTick` 绑全局 store 不可复用；仅 thinking 相位挂载，流式阶段卸载）
- 时间戳：`HarnessConversationView` 用本地 refs——`isStreaming` 上升沿记 `streamStartedAt`，`liveStream.text` 首个非空帧记 `firstTokenAt`（不改共享 hook `useSideConversationChat` 的快照形状）

### 3.2 停止按钮

- `HarnessComposer` 的 `awaitingReply` 改为 `sendState.busy || chat.isStreaming`；`onAbort` 改为调 `chat.stop()`（内部即 `chat:abort` + finalizeTurn），停止期间 composer 走既有 `stopping` loading 态
- 挂起门存在（`gates.length > 0`）时不渲染 live 尾部：轮已挂起无流，避免「流式假象」

### 3.3 done 历史消息

- `AssistantInline` 补 `agentUi` / `thinking`（`message.thinking`）/ `onRunCommand` / `onSendPrompt`（widget 追问 → `chat.send`），历史消息里的 dynamic_ui 围栏渲染为 WidgetBlock（图表/原型）

## 四、P2 · 消息操作栏全套

### 4.1 数据通路

- `useHarnessConversationTimeline` 扩展：user/assistant 条目携带 `chatIndex`（在 `chat.messages` 中的下标），时间线条目 → 消息下标映射
- 操作栏索引用 **chat.messages 下标**（`useTurnActions.actionsFor(index)` 语义），时间线渲染时把 `chatIndex` 传给行组件

### 4.2 动作接线（复用 `useTurnActions` + `useRewindSession`）

| 动作 | 实现 |
|------|------|
| copy | `useTurnActions` 内建（clipboard:writeText） |
| retry | `chat.send(原文, {segments: partsToSegments(parts)})`——orchestrator 线程渲染层直发；流式中禁用 |
| continue | `shell.invoke('chat:continue', {threadId, streamNonce})`——需扩展 `useSideConversationChat` 新增 `continue()`（nonce 登记 + in-flight 守卫；纯新增不改既有行为，属共享 hook 修改已在此声明） |
| edit | 降级「填入草稿」：`composerSegmentsStore.forScope('harness:home').setMain(partsToSegments(parts))`（inline 编辑槽依赖主对话独立草稿机制，harness 单槽不适配） |
| rewind | `useRewindSession`（`thread:rewind` / `thread:restoreLeaf` 通道）+ `RewindPanel` 渲染在对话视图内；草稿 get/restore 走 `harness:home` scope |
| fork | `useRewindSession.forkFrom`（`thread:forkFrom`）；`onOpenThread` → `window.electron.ide.openWindow({jump:{target:'ide', threadId}})`（既有 jump 机制支持 threadId，打开/聚焦 IDE 主窗口并跳转） |
| 转工单重试（extraAction） | 读原 user 文本 → `POST /api/ai/superagent/triggers/human`（与 composer 发送同路径）；执行器满/流式中 toast 拦截 |

### 4.3 UI 呈现

- user 行：气泡右上角 hover 出 `TurnActionsBar`（主对话同款交互）；助手行：右下角 hover 出工具条（copy/continue/fork/rewind）
- i18n 复用 `agent.turnActions.*` + 新增 `agent.turnActions.retryTicket`（转工单重试）
- 样式沿用主对话类名与 `--void-*` 令牌，harness.css 仅补容器定位

## 五、P3 · slash/skills chip 与 skills 富内容

- `knownSlashCommands`：从 `settings:get` 的 `mergedAgentCustomization.commands` 派生（`useHarnessComposerEnv` 已加载同一数据——提取共享加载逻辑或复用该 hook 导出，避免重复请求）
- user 行 `UserMessageBubble` 补 `knownSlashCommands` 与 segments（本地乐观条目带原始 segments；trigger 事件条目传文本走 `userMessageToSegments` 解析）→ `/命令` 与 `./技能` 渲染为只读 chip
- assistant 行富内容见 3.3
- composer 侧已具备 skills 菜单（`ComposerOverlaysMount`），无需改动

## 六、风险与边界

1. **orchestrator 线程 rewind**：改写调度助理会话记忆，后续 superagent 评估轮基于裁剪后历史——属预期语义；rewind 面板已有确认交互。fork 出的新线程脱离 superagent runtime，成为普通会话（跳 IDE 查看）。
2. **渲染层 chat:send 与 superagent 无头轮并发**：同一 orchestrator 线程并发互斥——`chat.isStreaming` 时禁用 retry/continue/追问；superagent 评估轮在跑时其 `setHeadlessTurnPolicy` 优先，渲染层 send 会被主进程按在途轮拒收（错误上浮为 toast，可重试）。
3. **共享 hook 修改声明**：`useSideConversationChat` 新增 `continue()` 方法（纯新增）；`HarnessTimelineRow`/`useHarnessConversationTimeline` 为 harness 专属文件可直接改。
4. sideLiveStreamStore / streamingStore / ChatMarkdown / TurnActionsBar / RewindPanel 均不改。
5. 历史消息无 `thinking` 字段时自动降级纯正文渲染（与主对话旧数据一致）。

## 七、验收标准

- **P1**：实机流式中看到思考卡（思考中/用时 Xs、可展开）、工具预览卡、live 工具块、dynamic-ui widget 流式渐进；停止按钮点击后轮次收敛、时间线刷新
- **P2**：复制/重试/继续/编辑填草稿/rewind+撤销/fork+跳转/转工单重试 全部实机可用；流式中按钮正确禁用
- **P3**：用户消息 `/命令`、`./技能` 渲染 chip；历史 dynamic_ui 围栏渲染 widget；widget 追问发送到 orchestrator 线程
- 全量 jest / typecheck / eslint（改动文件）/ rules:check 绿；明色主题实机核对
- 测试：timeline chatIndex 映射用例、HarnessLiveTail 渲染分支用例、useSideConversationChat.continue 用例、操作栏动作接线用例

## 八、实施顺序

P3（chip/富内容，纯 prop 接入）→ P1（HarnessLiveTail + stop）→ P2（操作栏 + rewind/fork）→ 全量验证 + 实机闭环 + 提交。
