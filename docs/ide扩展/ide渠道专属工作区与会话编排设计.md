# IDE 渠道专属工作区与会话编排设计

> 日期：2026-11-07
> 状态：设计定稿，待实施
> 适用范围：yuna B 体系机器人渠道（QQ / 微信 / 飞书 / Telegram / OneBot）
> 一句话结论：每个渠道账号拥有一个专属控制室工作区；私聊可通过会话编排工具读取、派发、跟踪 IDE 已登记工作区的已有线程；群聊与频道硬禁用。

---

## 一、背景与目标

渠道机器人当前是“单工作区绑定”模型：

- `ChannelTurnRunner` 按 peer 解析并绑定一个线程。
- `ChannelThreadBinding.workspaceRoot` 在绑定创建时固定，线程上下文、技能、记忆、文件工具都围绕该根目录。
- `resolveChannelWorkspaceRoot` 的顺序是“配置默认工作区 → 工作区列表首项 → userData 沙箱”，明确禁止回落到 IDE 当前工作区。
- `workspaceRoots` 只是文件工具路径白名单，不是线程 cwd；一个线程无法自然切换工作区。

这带来两个问题：

1. 渠道无法跨项目推进任务。
2. 直接让渠道 agent 改工作区，会破坏线程上下文、快照、技能、记忆作用域，并放大跨工作区文件访问风险。

本设计采用“控制室 + 会话编排”模型，而不是让执行中的 agent 直接换工作区：

- 渠道 agent 在自己的专属工作区里做理解、选择、派发、跟踪、汇总。
- 目标工作区由目标工作区自己的会话执行文件、终端和工具操作。
- 渠道不直接获得目标工作区的文件读写权限。

## 二、目标与非目标

### 目标

1. 每个渠道账号一个专属控制室工作区，私聊上下文与群聊上下文隔离。
2. 私聊可选择 IDE 已登记工作区，复用其中已有线程推进任务。
3. 派发后立即回执进度；默认等待 30 秒，超时转后台任务并主动推送结果。
4. 多个候选线程时显式选择，不自动猜最近线程。
5. 群聊、频道不注册编排工具，不暴露目标工作区信息。
6. 编排能力只通过会话 API 使用，不扩大文件工具边界。

### 非目标

1. 不让渠道 agent 直接跨工作区读写文件。
2. 不实现常驻总代理或自研多 agent 调度框架。
3. 不在 v1 实现 IM 审批按钮回传；目标会话审批仍在 IDE 侧处理。
4. 不在 v1 实现 agent-to-agent 多轮 ping-pong。
5. 不改 openclaw 内核渠道体系。

## 三、决策记录

| 编号 | 决策 | 结论 |
|---|---|---|
| D1 | 工作区粒度 | 按渠道账号划分专属控制室 |
| D2 | 目标工作区来源 | IDE 已登记工作区全量可选 |
| D3 | 目标线程 | 优先复用已有线程；无候选再新建 |
| D4 | 多候选线程 | 显式列出让用户选择，不自动选最近线程 |
| D5 | 进度回执 | 派发成功后立即回执 |
| D6 | 等待策略 | 默认等待 30 秒；超时转后台任务 |
| D7 | 使用范围 | 仅私聊可用；群聊、频道禁止 |
| D8 | 群聊工作区 | 独立群沙箱，不能读取私聊控制室 |
| D9 | 跨工作区文件访问 | 禁止；只能通过目标会话推进 |
| D10 | 目标会话可见性 | 复用普通 IDE 线程，消息带渠道来源标记 |
| D11 | 多 agent 往返 | v1 不启用 |
| D12 | 任务完成回传 | 后台任务泵推送最终结果；v1 不做二次模型汇总 |

## 四、核心概念

### 4.1 控制室工作区

渠道账号专属的 supervisor workspace，用于：

- 渠道人设、系统提示词、技能。
- 跨项目任务笔记、计划、状态摘要。
- 私聊渠道记忆。

它不是目标项目工作区，不保存目标项目代码，不参与目标项目文件工具访问。

### 4.2 控制室线程

每个 peer 一个 supervisor thread，绑定到控制室工作区。它负责：

- 理解用户意图。
- 枚举已登记工作区与目标线程。
- 选择或创建目标线程。
- 派发任务。
- 跟踪进度。
- 汇总结果并回复渠道。

### 4.3 目标线程

目标工作区中的普通 IDE 线程，执行实际任务。它可以有用户自己的上下文、技能、工具权限和审批门。

渠道派发的消息以明确的来源标记写入目标线程，例如：

```text
[渠道任务: QQ / 私聊 / <发送者>]
请继续推进登录页修复，完成后给出变更摘要。
```

该标记用于审计和防止目标 agent 把渠道消息误认为用户本人直接输入。

### 4.4 编排任务

一次渠道派发对应一个持久化任务，记录：

- 来源渠道、账号、peer、发送者。
- 目标工作区、目标线程。
- 任务文本、状态、时间、最后结果。
- 是否超时、是否等待审批、错误信息。

任务由 `ChannelTaskPump` 跟踪，不依赖渠道回合常驻内存。

## 五、权限模型

### 5.1 私聊判定

权限门禁必须在服务端执行，不能只靠提示词。

建议在 `InboundMessage` 增加：

```ts
chatKind?: 'direct' | 'group' | 'channel' | 'unknown';
```

由各适配器按平台事件类型设置，禁止仅靠 chatId 字符串猜测。

| 渠道 | 私聊 | 群聊 / 频道 |
|---|---|---|
| QQ | `c2c:`；`dm:` 按频道私信处理 | `group:`、`channel:` |
| OneBot | `private:` | `group:` |
| Telegram | 正数 chatId / private chat type | 负数或 group / channel |
| 飞书 | p2p chat | group / topic |
| 微信 | 全部按私聊 | 不适用 |

注意：`resolveChannelThreadChatKind('qq', ...)` 当前统一返回 `channel`，不能直接用于编排门禁。正式实现必须先补 `chatKind` 或按前缀精确分类。

### 5.2 可用条件

编排工具只在同时满足以下条件时注入：

1. `chatKind === 'direct'`。
2. 渠道账号启用了编排能力。
3. 发送者通过用户白名单校验。
4. 当前渠道账号存在可用的控制室工作区。

群聊和频道不注入工具，工具 handler 仍需二次校验，防止模型伪造参数。

### 5.3 用户白名单

为避免“任何能私聊机器人的人都能操作工作区”，建议：

- 复用 `bot_meta.allowed_user_ids`。
- QQ 额外复用 `bot_meta.ownerIds`。
- 两者都为空时，编排功能关闭，普通聊天不受影响。
- 私聊发送者不在白名单时，返回明确拒绝，不暴露工作区列表。

该默认是安全缺省；后续如需开放给更多用户，在机器人设置中维护白名单。

### 5.4 目标工作区校验

目标工作区只来自 IDE 已登记工作区：

- 当前工作区根。
- 最近工作区列表。
- 当前打开的窗口工作区根。

服务端在每次工具调用时重新解析并校验，禁止模型传入任意文件系统路径。

### 5.5 群聊隔离

- 群聊使用独立群沙箱，例如 `yuna-channel-workspaces/<channel>:<account>/group/<peerKey>`。
- 群聊线程不能读取私聊控制室。
- 群聊不注入 `workspace_list/thread_*` 工具。
- 群聊要求搬运时，只返回“该功能仅私聊可用”，不返回目标工作区信息。

## 六、工作区模型

### 6.1 控制室路径

优先级：

1. `bot_meta.supervisorWorkspaceRoot`（新增可选字段）。
2. `bot_meta.defaultWorkspaceRoot`（兼容旧配置）。
3. `userData/yuna-channel-workspaces/<channel>:<account>/supervisor`。

同一渠道账号的所有私聊 peer 共用控制室工作区，但各自拥有独立 supervisor 线程。

### 6.2 群聊路径

群聊不使用控制室，使用独立群沙箱：

```text
userData/yuna-channel-workspaces/<channel>:<account>/group/<peerHash>
```

群沙箱只承载普通聊天，不具备编排能力。

### 6.3 兼容策略

- 现有按 peer 生成的沙箱绑定保留，不删除历史线程。
- 下一次绑定重建或显式重置时收敛到新的控制室/群沙箱规则。
- 绑定的工作区身份变化时，按现有语义创建新线程，旧线程保留。
- 不做破坏性数据迁移。

## 七、目标工作区与会话选择

### 7.1 工作区清单

`workspace_list` 返回：

```ts
{
  root: string;
  name: string;
  isCurrent: boolean;
  lastOpenedAt?: number;
}
```

来源为 IDE 已登记工作区，按归一化路径去重。只返回存在且为目录的根。

### 7.2 线程清单

`thread_list` 入参：

```ts
{
  workspaceRoot: string;
  query?: string;
  limit?: number;
}
```

返回：

```ts
{
  threadId: string;
  title: string;
  updatedAt: number;
  running: boolean;
  lastMessagePreview?: string;
}
```

### 7.3 选择算法

1. 用户明确给出 threadId：精确匹配。
2. 用户给出标题/关键词：精确标题优先，其次唯一模糊匹配。
3. 只有一个高置信候选：直接复用。
4. 多个候选：列出候选让用户选择。
5. 没有候选：在目标工作区新建线程，标题带渠道来源。

不自动选“最近活跃线程”，避免把任务派到错误上下文。

### 7.4 目标线程可见性

目标线程是普通 IDE 线程，不创建隐藏任务线程。渠道消息写入后，用户在 IDE 中可见并审计。

若目标线程当前正在运行：

- 默认排队，不中止当前轮。
- 返回 `queued` 状态和进度回执。
- 队列不可用时返回明确忙碌错误，不静默失败。

## 八、工具契约

工具名称建议使用稳定、可读的英文：

| 工具 | 入参 | 出参 | 说明 |
|---|---|---|---|
| `workspace_list` | 无 | 工作区数组 | 只列已登记工作区 |
| `thread_list` | `workspaceRoot`、`query?`、`limit?` | 线程数组 | 含运行态与最后消息摘要 |
| `thread_create` | `workspaceRoot`、`title` | `threadId` | 仅在无候选时使用 |
| `thread_read` | `threadId`、`limit?` | 消息摘要 | 过滤工具结果并截断 |
| `thread_send` | `threadId`、`text`、`waitSeconds?` | 任务结果 | 默认等待 30 秒 |
| `task_status` | `taskId` | 状态 + 最新结果 | 超时后台任务查询 |
| `task_cancel` | `taskId` | 是否取消 | 仅取消渠道发起的任务 |

### 8.1 thread_send

```ts
{
  threadId: string;
  text: string;
  waitSeconds?: number; // 默认 30；0 表示立即返回
}
```

返回：

```ts
{
  taskId: string;
  threadId: string;
  status: 'ok' | 'accepted' | 'queued' | 'timeout' | 'error';
  reply?: string;
  error?: string;
  progressSent: boolean;
}
```

行为：

- 发送前记录目标线程最后一条 assistant 消息作为基线。
- 立即发送渠道进度回执，例如“已定位到 `<工作区>/<线程>`，开始推进”。
- `waitSeconds > 0`：等待目标轮次完成，最多等待指定秒数。
- 等待成功：返回 `ok` 和本次新增的 assistant 正文。
- 超时但任务仍在运行：返回 `accepted`，任务继续，后续由任务泵推送。
- 超时且任务已终止：返回 `timeout`。
- 目标线程运行中：按队列策略返回 `queued` 或明确错误。

### 8.2 结果读取

结果必须以目标线程持久化消息为准，不能依赖 UI 流式片段。

v1 只取本次派发后新增的最后一条 assistant 消息，避免把旧回复误当结果。

### 8.3 任务工具

`task_status` 返回：

```ts
{
  taskId: string;
  status: 'queued' | 'running' | 'waiting_input' | 'completed' | 'failed' | 'timed_out' | 'canceled' | 'interrupted';
  threadId: string;
  workspaceRoot: string;
  lastReply?: string;
  error?: string;
}
```

`task_cancel` 只允许取消当前渠道、当前账号、当前 peer 发起的任务。

## 九、执行流程

```text
私聊消息
  → 校验 chatKind=direct
  → 校验用户白名单
  → 解析控制室工作区
  → 复用/创建 supervisor 线程
  → supervisor 模型读取工具
  → workspace_list
  → thread_list
  → 选择已有线程
  → thread_send
      → 写任务记录
      → 发送进度回执
      → 派发目标轮次
      → 等待最多 30 秒
  → 完成：返回结果
  → 超时：返回 accepted，任务泵继续跟踪
  → 任务泵完成：主动推送最终结果
```

### 9.1 进度节点

默认只在以下节点回执：

1. 已定位目标工作区/线程。
2. 任务开始执行。
3. 等待审批或长时间运行。
4. 完成、失败、超时、取消。

避免每个 token 或每次轮询都推消息。

### 9.2 任务泵

`ChannelTaskPump` 职责：

- 轮询运行中任务状态。
- 退避轮询，避免打爆主进程。
- 检测目标轮次结束。
- 读取新增 assistant 正文。
- 按需发送完成/失败/超时消息。
- 应用重启后恢复未完成任务并标记中断。

v1 轮询间隔建议 1 秒起步，逐步退避到 5 秒，最长任务默认 30 分钟。

## 十、状态机

```text
queued
  → running
      → waiting_input
      → completed
      → failed
      → timed_out
      → canceled
  → interrupted（应用重启）
```

约束：

- 同一目标线程同时只允许一个渠道任务处于 running。
- 不同目标线程可并行。
- 任务状态与渠道回执分离：状态更新不必然发消息。
- 终态不可回退。

## 十一、模块设计

| 模块 | 位置 | 职责 |
|---|---|---|
| `channelChatKindCore` | `channels/` | 私聊/群聊/频道分类与门禁纯核心 |
| `channelOrchestrationCore` | `channels/orchestration/` | 工作区/线程选择、任务状态、等待策略纯函数 |
| `ChannelOrchestratorService` | `channels/orchestration/` | 工作区解析、线程解析、任务派发、结果读取 |
| `ChannelTaskStore` | `channels/orchestration/` | SQLite 任务持久化，沿用现有 store 范式 |
| `ChannelTaskPump` | `channels/orchestration/` | 任务轮询、状态推进、完成推送 |
| `channelOrchestrationTools` | `channels/orchestration/` | 把服务暴露为模型工具，仅私聊注入 |
| `ChannelTargetWindowResolver` | `channels/orchestration/` | 目标工作区窗口身份解析，复用已有窗口或创建隐藏 worker 身份 |
| `ChannelTurnRunner` 集成 | `channels/ChannelTurnRunner.ts` | 合并 adapter 工具与编排工具；传入 chatKind/发送者上下文 |
| `bot_meta` 扩展 | `botRuntimeCore` / `botChannelBridgeCore` | 读取编排开关、控制室、等待参数 |
| 设置面板 | `SettingsBotsPanel` | 私聊编排开关、控制室路径、等待参数、白名单提示 |

### 11.1 工具注入

当前工具注入点是 `adapter.buildAgentTools?.(config, message)`，只有 OneBot 使用。

正式实现建议：

1. 新增通用 `buildChannelOrchestrationTools(context)`。
2. `ChannelTurnRunner` 在私聊且允许编排时，将通用工具与 adapter 专属工具合并。
3. 群聊不调用通用工具构建器。
4. 工具 handler 内再次检查 `chatKind`、用户、工作区、线程归属。

### 11.2 任务存储

任务表建议字段：

```text
id                 任务 id
channel_type       渠道类型
account_id         渠道账号
external_chat_id   peer 会话 id
sender_id          发送者 id
chat_kind          direct / group / channel
supervisor_thread 监督线程 id
workspace_root     目标工作区
target_thread_id   目标线程 id
request_text       派发文本
status             任务状态
wait_seconds       等待秒数
created_at         创建时间
started_at         开始时间
completed_at       完成时间
last_reply         最后结果
error              错误
```

### 11.3 目标窗口

- 已有线程优先使用其归属窗口。
- 无法解析归属窗口时，为目标工作区注册 `channel-worker:<workspaceKey>` 隐藏身份。
- 目标轮次的结果以持久化消息为准，不以窗口事件为准。
- 没有可见窗口时，审批门可能无法在 IDE 处理；任务需在超时后明确回报，不静默挂起。

## 十二、安全与审计

1. 私聊硬门禁在服务端执行，群聊不注册工具。
2. 编排要求用户白名单；白名单为空时功能关闭。
3. 目标工作区只允许 IDE 已登记工作区，禁止任意路径。
4. 渠道 agent 不获得目标工作区文件工具权限。
5. 目标线程消息带来源标记，防止把渠道任务伪装成用户本人输入。
6. 目标线程内容进入 supervisor 上下文时按外部不可信内容处理。
7. 记录审计日志：渠道、账号、peer、发送者、工具、目标工作区、目标线程、状态、错误。
8. 群聊尝试调用编排工具时记录拒绝，不回显目标工作区。
9. 不在日志、任务表、UI 中记录渠道密钥。

## 十三、错误处理

| 场景 | 处理 |
|---|---|
| 非私聊 | 不注入工具；handler 拒绝 |
| 用户不在白名单 | 明确拒绝，不列工作区 |
| 无控制室 | 创建默认沙箱或提示配置 |
| 无已登记工作区 | 返回空清单，提示先在 IDE 打开工作区 |
| 无目标线程 | 新建线程 |
| 多候选线程 | 列候选让用户选 |
| 目标线程运行中 | 排队或返回忙碌 |
| 目标轮次超时 | 任务继续，后台跟踪；超过任务上限转 timed_out |
| 目标轮次失败 | 回传失败摘要和线程信息 |
| 应用重启 | 未完成任务标记 interrupted，并通知渠道 |
| 渠道离线 | 任务保留，渠道恢复后补发结果 |

## 十四、验收

### 14.1 单元测试

- chatKind 分类：QQ c2c/group/channel、OneBot private/group、Telegram 正负数、飞书 p2p/group。
- 私聊门禁：群聊不注入工具；handler 二次拒绝。
- 用户白名单：空名单关闭编排；非白名单拒绝。
- 工作区解析：只接受已登记工作区；不存在目录被过滤。
- 线程选择：精确匹配、唯一模糊匹配、多候选、无候选。
- 等待策略：30 秒成功、超时 accepted、终止 timeout、失败 error。
- 任务状态机：合法迁移与终态不可回退。
- 结果读取：只取本次新增 assistant 正文，不回放旧回复。
- 群聊隔离：群沙箱与控制室路径不同。

### 14.2 集成验收

1. QQ 私聊发送“列出工作区”，返回 IDE 已登记工作区。
2. QQ 私聊指定工作区与已有线程，返回候选并正确复用。
3. QQ 私聊派发后立即收到进度回执。
4. 30 秒内完成：收到最终结果。
5. 30 秒未完成：收到“仍在执行”，完成后主动推送。
6. 多个候选线程：先列表，用户选择后再派发。
7. 目标线程正在运行：排队或明确忙碌，不截断当前轮。
8. QQ 群聊 @机器人要求搬运：明确拒绝，不暴露工作区。
9. 群聊不能读取私聊控制室内容。
10. 重启应用：运行中任务标记中断并通知；已完成任务可查询。
11. 目标工作区未在 IDE 登记：拒绝。
12. 非白名单用户：拒绝编排，普通聊天不阻断。

### 14.3 真实渠道验收

至少使用一个真实 QQ 私聊完成：

```text
列出工作区
  → 选择目标工作区
  → 选择已有线程
  → 派发任务
  → 进度回执
  → 结果回报
```

同时验证群聊拒绝路径。

## 十五、分期

### v1

- 控制室工作区与私聊门禁。
- 已登记工作区枚举。
- 已有线程复用与新建。
- `workspace_list/thread_list/thread_create/thread_read/thread_send/task_status/task_cancel`。
- 30 秒等待 + 任务泵。
- 任务持久化与重启中断处理。
- 用户白名单与群聊隔离。
- 单任务串行，跨线程并行。

### v2

- IM 审批门回传。
- 多任务进度卡片与取消按钮。
- 任务完成后由 supervisor 二次汇总。
- 外部 openclaw / hermes MCP adapter 复用同一服务。
- 目标工作区级策略（只读、写权限、审批规则）。

## 十六、风险与对策

| 风险 | 等级 | 对策 |
|---|---|---|
| 私聊用户可操作代码 | 高 | 白名单 + 目标工作区登记校验 + 目标会话自身权限 |
| 群聊泄露私聊控制室 | 高 | 独立群沙箱 + 不注入工具 |
| 目标线程上下文被污染 | 中 | 明确渠道来源标记；不伪装成用户本人消息 |
| 目标线程忙导致派发失败 | 中 | 排队；不中止当前轮 |
| 30 秒超时后结果丢失 | 中 | 任务持久化 + 后台泵 + 重启恢复 |
| 目标审批门挂死 | 高 | 任务超时、状态回报、v2 再接 IM 审批 |
| token 成本上升 | 中 | supervisor 只做编排；不启用 agent ping-pong |
| 工作区身份漂移 | 中 | 每次调用重新解析；线程归属校验 |
| 旧绑定迁移异常 | 低 | 非破坏迁移；旧线程保留 |

## 十七、OpenClaw 对照

| 维度 | OpenClaw | 本设计 |
|---|---|---|
| 工作区模型 | 一个 agent 固定 workspace | 一个渠道账号固定控制室 |
| 路由 | bindings 按 channel/account/peer 选 agent | 渠道账号控制室 + peer 线程 |
| 跨会话 | `sessions_list` / `sessions_send` / `sessions_spawn` | `workspace_list` / `thread_*` / 任务泵 |
| 等待 | `sessions_send` 默认 30 秒；0 为 fire-and-forget | `thread_send` 默认 30 秒；0 为立即返回 |
| 超时 | 运行中返回 accepted，后续推送 | 返回 accepted，任务泵推送 |
| 目标选择 | 必须显式 session key 或 label | 显式线程选择，多候选让用户选 |
| 多 agent 往返 | `maxPingPongTurns` 默认 5 | v1 不启用 |
| 安全 | 工具 visibility + sandbox | 私聊硬门禁 + 白名单 + 工作区登记 + 不跨文件 |

## 十八、实施前置检查

1. 确认 `InboundMessage.chatKind` 在各适配器的来源与兼容策略。
2. 确认控制室工作区与现有 `defaultWorkspaceRoot` 的 UI 语义。
3. 确认白名单为空时关闭编排的产品提示。
4. 确认目标线程复用时的窗口归属与审批门处理。
5. 确认任务表落库位置与清理策略。
