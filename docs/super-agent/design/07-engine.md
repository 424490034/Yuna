# 07 Engine 结构

> 覆盖 solution.md：5.1 分层职责、5.3 模块清单
> 原型依据：`proto:src/core/engine.ts`、`proto:src/core/part.ts`、`proto:docs/007-architecture.md#Engine`

## 1. 采用什么设计

**Engine 是唯一的领域状态写入者，所有方法同步执行，五个内部 part 各管一摊。**

```
                    ┌─────────────────────────────┐
   角色入口 ────────>│  Engine（唯一写者，全同步）   │
                    │  ┌───────┬───────┬───────┐  │
                    │  │Intake │ Evals │Tickets│  │
                    │  ├───────┼───────┴───────┤  │
                    │  │Assign-│    Replies    │  │
                    │  │ ments │               │  │
                    │  └───────┴───────────────┘  │
                    └──────────┬──────────────────┘
                               │ ports（只入队，不执行）
                    ┌──────────▼──────────────────┐
                    │ Repositories / Policy /      │
                    │ SourceScope / Assessor /     │
                    │ Executor / Outbox            │
                    └─────────────────────────────┘
```

## 2. 采用什么方案

### 2.1 五个 part 的单向依赖

| part | 职责 | 依赖 |
|---|---|---|
| `Intake` | Source 的 Trigger：存一次、记 Thread 与关联、扇出给订阅工单、入队 Eval | Tickets |
| `Evals` | Thread 上的 Eval：批处理、gate 强度与依据、deadline、超时重排队、候选、重放、交回、Policy 变化重排队、最终 Decision | Tickets |
| `Tickets` | 工单生命周期：从 accept 创建（含 Mandate/订阅/首个派工）、跟随的 Thread 与关闭、附着、Input、恢复、重试、重启、stop/end、退订、Policy 变化通知 | Replies |
| `Assignments` | Executor 与 worker 的报告：派工开始、Input 送达/失败、重启中断、Report 与提问 | Tickets, Replies |
| `Replies` | 通过 Outbox 的 Channel 写入：确认、答复、结果、求助 | 无 |

出处：`proto:docs/007-architecture.md#Engine`。

**依赖单向**：`Intake → Tickets → Replies`，`Evals → Tickets`，`Assignments → Tickets → Replies`。无环。

### 2.2 角色接口用 Pick 收窄

```ts
// 每个调用方只拿到自己角色的方法子集
EngineForSources
EngineForMainSession
EngineForPeople
EngineForSettings
EngineForExecutor
```

出处：`proto:src/core/engine.ts`、`proto:docs/007-architecture.md#Engine`。

**为什么**：Source 插件不应该能调用 `stopTicket`；面板（People）不应该能调用 `receive`。用类型收窄把「谁都不能越界」变成编译期约束，而不是靠约定。

### 2.3 同步 + 事务 + 提交后执行

```ts
// 原型的三条硬规则
1. Engine 所有方法同步
2. 每个命令在一个事务内改完聚合
3. Ports 在事务内 enqueue，adapter 在提交后执行
```

出处：`proto:docs/007-architecture.md#Engine`。

**为什么同步**：领域规则里没有 I/O，全部同步后：

- 不可能出现「半个状态」被读到
- 事务边界即方法边界，清晰
- 所有异步都推到 ports 之外

**为什么「提交后执行」**：

```ts
// 错误做法：事务内直接发消息
db.transaction(() => {
  ticket.end()
  await sendMessage()   // ← 如果这里成功但事务回滚，消息发出去了但状态没改
})

// 正确做法：事务内只入队
db.transaction(() => {
  ticket.end()
  outbox.send(msg)      // 只写回执行，不真发
})
// 提交后由 effect handler 真正发送
```

### 2.4 命令命名规范

| 类型 | 命名 | 例子 |
|---|---|---|
| 请求（可被拒） | 祈使动词 + 宾语 | `stopTicket`、`bindThread`、`retryTicket` |
| 事实（适配器记录） | 过去式 | `assignmentStarted`、`inputDelivered`、`report` |
| 查询 | 名词 | `candidate` |

出处：`proto:docs/007-architecture.md` 的「Requests and facts」。

## 3. 为什么这样设计

### 3.1 为什么 Engine 必须同步

异步方法会让「状态变更」与「方法返回」脱钩：调用方拿到 Promise，无法确定何时状态已一致。同步后：

- Transaction 边界 = 方法边界
- 任何时刻读到的都是某个完整状态
- 测试无需 await 时序

代价是所有 I/O 必须在 ports 后面。这正是原型的分层动机。

### 3.2 为什么用 part 拆分而非一个大类

`engine.ts` 若不加拆分，会是一个数千行、承担全部规则的巨型类。拆成五个 part 后：

- 每个 part 的职责边界清晰（对应领域流程的一段）
- 依赖关系单向，可独立测试
- `EnginePart` 基类提供共享读能力（`this.repo`、`this.now()`）

出处：`proto:src/core/part.ts`。

### 3.3 为什么跨 part 命令也要 Engine 统一编排

有些命令跨多个 part，如 `attach`（Tickets + Evals）、`evaluateDue`（Evals + Tickets）、`policyChanged`（Tickets + Evals）。

原型规定：**Engine 拥有这些命令的事务，按序调用各 part**。part 自身不跨事务。

**为什么**：保证这类复合命令的原子性。如果 part 各自开事务，中途失败会留下半完成状态。

### 3.4 为什么部分逻辑「不必调用 LLM」

文章 2.1 节提到 Router 层「部分逻辑未必需要调用 LLM」。原型把这一条落到了 gate：**准入判定完全由代码完成**，模型只在 assessment 阶段介入。

这使得 Engine 能做到全同步——因为它里面没有模型调用。

## 4. 领域事件

变更后 Engine 发出事件（`proto:src/core/ports.ts` 的 `DomainEvents`）：

```
trigger.received      eval.started         decision.recorded
ticket.created        ticket.resumed       ticket.ended
assignment.started    assignment.ended     thread.subscribed
thread.unsubscribed   trigger.requeued     policy.changed
```

**当前消费者**（`proto:docs/007-architecture.md#Engine`）：

| 事件 | 消费者 |
|---|---|
| `ticket.ended` | 转成 notice |
| `trigger.requeued` | 转成 notice |
| `thread.unsubscribed` | 转成 notice |
| `trigger.received`（人的） | 转成 follow-up relay |
| 其余 | **暂无消费者** |

**为什么保留无消费者的事件**：事件是领域事实的对外表达，留着便于面板/扩展/调试消费，成本仅是一次函数调用。

## 5. 有何好处

| 好处 | 体现 |
|---|---|
| 并发安全 | 单写者 + 全同步 + 事务边界清晰 |
| 无半状态 | 同步方法内不 await |
| 副作用可恢复 | 事务内只入队，提交后执行 |
| 角色不越界 | Pick 收窄，编译期约束 |
| 可独立测试 | 五个 part 各自单测 |
| 事件可扩展 | 领域事件已定义，消费者按需接 |

## 6. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| Engine 单写者 | 无（状态分散在 `chatRpc` / `agentSessionCore` / `sessionJsonlCore`） | **新增** `superagent/engine.ts` |
| 五 part 拆分 | 无 | **新增** `intake.ts` / `evals.ts` / `tickets.ts` / `assignments.ts` / `replies.ts` |
| 同步 + 事务 | JSONL 追加、无事务 | **改造**：状态迁 SQLite 以获得事务 |
| 角色 Pick | 无 | **新增** |
| 提交后执行 | 无（直接 await 外部动作） | **新增** Effects（见 08-effects.md） |
| 领域事件 | 有 `ideChatThreadEventBus` | **改造**：从「UI 事件」升级为「领域事件 + 多消费者」 |

**Yuna 关键难点**：现有状态权威是 JSONL 文件，无事务能力。要让 Engine 全同步 + 事务，**必须把领域状态迁到 SQLite**（Ticket/Thread/Decision/Assignment），会话消息（对话历史）可继续留 JSONL。这是阶段 5 的核心工作。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 方法同步性 | 全同步 | 异步 | 事务边界清晰，无半状态 |
| 状态写入 | 单 Engine | 多模块各写 | 并发安全 |
| 角色权限 | Pick 收窄 | 全量暴露 | 编译期防越界 |
| 复合命令事务 | Engine 统一 | part 各自开 | 保证原子性 |
| 状态存储 | SQLite（待迁） | 继续 JSONL | 需要事务 |
