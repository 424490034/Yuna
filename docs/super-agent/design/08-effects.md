# 08 Effects 持久副作用队列

> 覆盖 solution.md：6.5、阶段 4
> 原型依据：`proto:src/app/effects.ts`（完整实现）、`proto:docs/007-architecture.md#Effects`

## 1. 采用什么设计

**Effects 是一个 SQLite 支撑的持久队列：命令在事务内入队，提交后才执行。**

```
事务内：                         提交后：
┌──────────────────────┐        ┌──────────────────────┐
│ engine.decide()      │        │ Effects 轮询/drain   │
│  ├─ 改 Ticket        │        │  ├─ 取 due 行（最老优先）│
│  ├─ 改 Thread        │        │  ├─ 按 kind 限流      │
│  └─ effects.enqueue  │──提交──>│  ├─ 调 handler.run   │
│      ('launch', ...) │        │  └─ 失败则指数退避    │
└──────────────────────┘        └──────────────────────┘
```

**核心价值：状态变更与外部动作解耦，且外部动作永不丢失。**

## 2. 采用什么方案

### 2.1 六种 effect 类型（照录原型）

| kind | handler | 做什么 | 并发 | 重试 |
|---|---|---|---|---|
| `assessment` | MasterAssessor | 把候选卡片 steer 进 Main Session 轮次，然后告知 Engine 已送达（起算 deadline） | 4 | 2s 翻倍至 60s |
| `launch` | DshExecutor | 启动 pending 派工：prepare 命令、Executor Session、assignment 消息 | 空闲 worker 槽 | 瞬态故障 5s 翻倍至 300s，三次；其它失败则工单失败 |
| `delivery` | DshExecutor | 把工单等待中的 Input 按序交给运行中的派工 | 4 | 2s 翻倍至 60s |
| `relay` | Sessions | 把 worker 的报告/提问、或人的跟进 steer 进 Main Session | 1，按队列序 | 2s 翻倍至 60s |
| `notice` | Sessions | 注入通知到 Main Session，**不唤醒它** | 1，按队列序 | 2s 翻倍至 60s |
| `reply` | Outbox | 通过 Source 发送 Channel 消息（前置约束见 09） | 1 | 5s 翻倍至 300s |

出处：`proto:docs/007-architecture.md#Effects`。

### 2.2 行的结构

```ts
interface Row {
  key: string;         // 幂等键（同 kind 同 key 只有一行）
  value: string;       // JSON 载荷
  seq: number;         // 队列位置（更新载荷不改位置）
  generation: number;  // 载荷更新计数（防运行中的尝试删掉新载荷）
  attempts: number;    // 失败次数
  due: number;         // 下次可执行时间
}
```

出处：`proto:src/app/effects.ts#L39`。

### 2.3 入队的合并语义

```ts
enqueue(kind, key, payload) {
  INSERT INTO effect (kind, key, value, seq, due, since) VALUES (...)
  ON CONFLICT(kind, key) DO UPDATE
    SET value = excluded.value,
        generation = generation + 1,   // ← 关键：递增代数
        attempts = 0,
        error = '',
        due = excluded.due             // ← 立即可执行
}
```

出处：`proto:src/app/effects.ts#L61-L66`。

**三个设计要点**：

| 要点 | 作用 |
|---|---|
| `ON CONFLICT` 合并 | 同 kind + key 只保留一行，避免重复堆积 |
| `seq` 不变 | 更新载荷**不改变队列位置**，保持公平性 |
| `generation + 1` | 正在运行的旧尝试完成后，不会误删新载荷 |

### 2.4 `Later` 特殊异常：延后但不计失败

```ts
export class Later extends Error {}
```

出处：`proto:src/app/effects.ts#L5`。

用途：**当前无法执行，但不是失败**。典型场景：

- 处理被暂停（`paused`）
- worker 槽位已满
- 等待前置消息发出

行为：按初始重试延迟重排，**`attempts` 不递增**。

**为什么需要它**：如果用普通异常表达「槽满了」，三次后该 effect 会被标记为健康错误——但「槽满了」是正常状态，不是故障。

### 2.5 健康上报阈值

```ts
export const FAILURES_BEFORE_ERROR = 3
```

连续 3 次失败才在该 kind 的健康项上报 error（与 Source 轮询失败阈值一致）。

例外：`delivery` 的失败**不报健康错误**，而是显示在其工单上（`quiet: true`）。

出处：`proto:src/app/effects.ts#L7`；`proto:docs/003-execution.md#Stored work`。

### 2.6 有序 kind：失败阻塞后续

```ts
ordered: boolean
```

`relay` 与 `notice` 是有序的：**失败的一条会阻塞同 kind 的后续行**。

**为什么**：这两类都是投给 Main Session 的消息，乱序会导致模型看到因果颠倒的历史。

### 2.7 生命周期

```ts
enqueue()  // 事务内调用
handle()   // 注册 handler（每种 kind 只能注册一次）
start()    // 开始处理（setup 完成后）
drain()    // 停止处理但保留待执行行（shutdown）
pending()  // 查询是否还有待执行
```

出处：`proto:src/app/effects.ts#L46-L84`。

## 3. 为什么这样设计

### 3.1 为什么不能直接 await 外部动作

```ts
// 危险：事务内做外部动作
beginTransaction()
ticket.end()
await sendMessage()      // ① 慢 ② 可能失败 ③ 事务期间持锁
commitTransaction()
```

三个问题：

1. **慢**：网络往返期间事务持有锁，阻塞其它命令
2. **可能失败**：消息发不出去，事务该不该回滚？回滚了但消息已发呢？
3. **不可恢复**：进程在 await 期间崩溃，消息半发、状态未提交

换成「只入队」后，事务快速提交，外部动作由一个专门的队列负责，可重试、可观测、可恢复。

### 3.2 为什么同 kind + key 要合并

以 `delivery` 为例，key 是 ticketId。一张工单可能有多个待投递 Input，但**只需要一次投递动作**（handler 会取走全部等待中的 Input）。

如果每次 addInput 都插一行，会产生多次无意义的投递尝试。合并后：多次入队 = 一次投递。

### 3.3 为什么 `seq` 更新载荷时不重置

场景：

```
行 A (seq=1, key=delivery:T1)  ← 入队
行 B (seq=2, key=delivery:T2)  ← 入队
行 A 载荷更新（T1 又来了新 Input）
```

如果更新时重新分配 seq，A 会跑到 B 后面，导致 T1 的投递被延迟。保持 seq 不变意味着「已经排队的任务不因补充信息而失去位置」。

### 3.4 为什么需要 `generation`

场景：

```
attempt 1 开始执行 key=launch:A1
  ↓（执行中）
enqueue(key=launch:A1, 新载荷)  ← generation: 1→2
  ↓
attempt 1 完成，尝试 DELETE WHERE key=A1
```

若无 generation 校验，attempt 1 会删掉刚落库的新载荷。有 generation 后：attempt 1 发现代数变了，不删。

### 3.5 为什么 `notice` 与 `relay` 有序

两者都投给 Main Session。如果一条「工单已结束」的通知先到，「工单已创建」后到，模型会困惑。

有序 + 失败阻塞，保证 Main Session 看到的消息序列与领域事实顺序一致。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 副作用不丢 | 落库后即便崩溃，重启继续执行 |
| 事务短 | 外部动作不在事务内 |
| 自动退避 | 指数退避，避免故障时雪崩 |
| 可观测 | 每种 kind 一个健康项，失败 3 次报警 |
| 幂等 | kind + key 唯一，重复入队自动合并 |
| 公平 | seq 保持位置，补充信息不插队 |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| Effects 表 | 无 | **新增**，落 SQLite |
| 六种 kind | `asyncJobManagerCore` 有作业状态机 | **改造**：作业只是其中一类，另需 assessment/launch/delivery/relay/notice/reply |
| `Later` 语义 | 无 | **新增** |
| generation 防误删 | 无 | **新增** |
| 健康上报 | `perfWatchdog`（性能告警） | **新增**：按 kind 的健康项 |
| 有序 + 阻塞 | `pendingQueues` 有 FIFO | **复用思路**，但不共用队列 |

**Yuna 实现要点**：`asyncJobManagerCore` 解决的是「工具调用的后台作业」，Effects 解决的是「领域动作的可靠执行」，两者层次不同，不应合并。可以共用 SQLite 连接与重试工具函数。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 外部动作时机 | 提交后 | 事务内 | 事务短、可重试、可恢复 |
| 重复入队 | 合并同 kind+key | 各自成行 | 多次变更只需一次动作 |
| 载荷更新 | 保留 seq | 重新排队 | 已排队任务不因补充信息失去位置 |
| 无条件延后 | `Later` 不计失败 | 用普通异常 | 槽满/暂停不是故障 |
| 失败阈值 | 连续 3 次 | 1 次 | 一次性抖动不算问题 |
| delivery 失败 | 显示在工单上 | 报健康错误 | 该失败与具体工单强相关 |
