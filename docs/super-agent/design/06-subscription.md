# 06 订阅与交回

> 覆盖 solution.md：6.4 订阅表、8.2 订阅直通
> 原型依据：`proto:src/core/tickets.ts#L106-L233`、`proto:docs/001-domain.md`、`proto:docs/002-authorization.md`

## 1. 采用什么设计

**订阅是两个对象之间的纯投递关系，不含任何权限与路由语义。**

```
Thread ──── Subscription ──── Ticket
   │                            │
   │  (由 Thread 持有)           │
   │                            │
   └─ 新 Trigger → 扇出给所有订阅的工单（不检查发送者）
                                 │
                                 └─ Executor 自行判断范围，超范围则「交回」
```

**四条铁律**：

| 铁律 | 含义 |
|---|---|
| 扇出不检查发送者 | 机器人、CI、人的消息一视同仁 |
| 扇出不授予权限 | 工单仍受自身 Mandate 限制 |
| 订阅可多对多 | 一工单多 Thread；一 Thread 多工单 |
| 交回保留订阅 | 交回消息不解除订阅 |

出处：`proto:docs/001-domain.md` 的 Subscription 行。

## 2. 采用什么方案

### 2.1 订阅的两种类型

| 类型 | `own` | 能力 |
|---|---|---|
| **自有 Thread** | true | 完整能力：可恢复、可决策跟进 |
| **上下文 Thread** | false（在 `thread.context` 中） | 只投递上下文；不授予跟进所有权；不恢复已结束工单 |

```ts
/** 工单跟随的 Thread */
interface Follow {
  thread: string;
  /** true = 该工单开启了此 Thread */
  own: boolean;
  /** 关闭记录 */
  closed?: { at: string; outcome: 'merged' | 'closed' };
}
```

出处：`proto:src/core/model.ts#L314`。

### 2.2 三类订阅变更操作

```ts
// 1. 人：解绑一个 Thread 上的所有订阅
dropSubscriptions(thread, by: 'person')

// 2. Executor：只解绑自己工单对某个（无关）Thread 的订阅
markUnrelated(ticketId, thread, reason)   // tickets.ts#L185

// 3. Executor：为上下文订阅一个相关 Thread
followForContext(ticketId, ref)           // tickets.ts#L407
```

出处：`proto:src/core/tickets.ts#L185-L233`、`#L407`。

**Executor 不能解绑的例外**（`proto:docs/001-domain.md`）：

- 工单**发起时所在**的 Thread
- Source 强制的 Thread（如它自己开的 PR）

**为什么设这个例外**：否则 Executor 可以把「任务来源」也退掉，从而逃逸对自己的问责。

### 2.3 交回（handback）机制

```ts
// tickets.ts 概念示意
handback(ticketId, triggerId, reason) {
  // 1. 记录该工单交回了这个 Trigger（含理由）
  // 2. 若该工单曾是唯一「拥有者」，则重新入队 Eval
  // 3. 返回是否入队
  // 4. 工单保留订阅
}
```

出处：`proto:docs/007-architecture.md` 的 `handback` 行。

**三条关键规则**：

| 规则 | 说明 |
|---|---|
| 每张工单对每个 Trigger 只交回一次 | 防止无限乒乓 |
| 交回保留订阅 | 后续事件仍会投递到该工单 |
| 只有所有拥有者都交回/未接手，才进 Eval | 避免重复建单 |

### 2.4 谁「拥有」一条 Trigger

```ts
followupOwners(trigger, records): string[]
```

出处：`proto:src/core/model.ts#L75`。

拥有 = 该工单应对这条消息负责。判定逻辑：

- Trigger 必须是人发的（机器人的消息无人拥有）
- 工单必须是活的，或已结束但未被人 stop 且消息在等它恢复
- 必须是通过**非 context** Thread 到达的

**只有「无人拥有」时才进 Eval**（`proto:src/core/intake.ts#L58`）。

## 3. 为什么这样设计

### 3.1 为什么订阅不能路由（本次最重要的修正）

文章原文说「已订阅（Fast Path）：同一 Thread 下的后续事件由程序直通已订阅的 Worker」。直觉会理解为「订阅决定消息去哪」。

**原型明确否定了这一点**（`proto:docs/001-domain.md` 的 `Rejected concepts`）：

> `Correlation that routes` → 打回。原因：`Subscriptions route; Correlation only adds context`

以及：

> `Admission checks on Subscriptions` → 打回。原因：`A Subscription covers the whole Thread; the Mandate separates authorization from context`

**为什么必须分离**：

假设订阅能路由并授权。那么：

1. 一个 Thread 被谁看见，取决于谁订阅了它
2. 权限边界会随「谁被拉进了这个讨论」而漂移
3. 讨论范围扩大 = 权限扩大，这是不可接受的

分离后：订阅只决定「谁能看到」，Mandate 决定「谁能做」。讨论任意扩大，授权不变。

### 3.2 为什么扇出不检查发送者

如果扇出时检查发送者（比如只投递白名单用户的消息），会产生两个问题：

1. **CI 结果投不进去** —— CI 没有发送者，但 Executor 必须知道 CI 挂了
2. **需要维护两套判定** —— 投递一套、授权一套，容易不一致

原型的做法：**全部投递，谁该行动由 Executor 自己判断**（它是唯一有完整上下文的角色）。

### 3.3 为什么交回必须保留订阅

如果交回即退订，那么：

- Executor 交回一条超范围的消息
- 该消息进入 Eval，可能开了新工单
- 但原工单再也收不到该 Thread 的后续消息
- 导致两个工单在同一个讨论里互相看不见，冲突无法自解

保留订阅后，两个工单都能看到后续讨论，能自行发现冲突。这正是文章 2.2 节说的「无需点对点通信，也有机会获知彼此的操作」。

### 3.4 为什么需要「交回只一次」的限制

若无限制，会出现乒乓：

```
工单 A 交回 → Eval → 开新工单 B → B 也认为超范围 → 交回 → Eval → ...
```

限制「每工单每 Trigger 只交回一次」后，第二次必须自己处理或结束。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 权限不漂移 | 讨论范围任意扩大，授权不变 |
| CI/机器人可投递 | 不检查发送者，关键信号不丢 |
| 冲突可自解 | 多工单共享 Thread，各自看到全貌 |
| 无乒乓 | 交回限一次 |
| 上下文可扩 | `followForContext` 允许工单拉入相关证据而不获权 |

## 5. 与「直通」的关系（术语澄清）

文章用「订阅直通（Fast Path）」描述机制，容易被误读为「绕过 Router 的路由」。

**准确表述**：

- 后续事件确实**不经过** Main Session（这是省 token 的关键，文章实测省 37%）
- 但省掉的是**「Main Session 转发」这个昂贵的动作**，不是「路由决策」
- 因为**根本不需要决策**：投递给所有订阅者，无需判断

所以更准确的叫法是「**订阅扇出**」而非「订阅直通」。

## 6. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| Thread ↔ Ticket 多对多 | `ideChatThreadEventBus` 的 threadId → sinks | **改造**：加持久化，键改为 threadKey，值改为 ticketId |
| `own` vs `context` | 无 | **新增** |
| dropSubscriptions（人） | 无 | **新增** |
| markUnrelated（Executor） | 无 | **新增** |
| followForContext | 无 | **新增** |
| handback | 子代理有「交回」概念但语义不同 | **新增**，按原型语义实现 |
| followupOwners | 无 | **新增** 纯函数 |

**Yuna 实现要点**：现有 `ideChatThreadEventBus` 是内存 Map，订阅关系非持久化。新方案要求订阅表落 SQLite（见 15-store.md），内存表仅作加速。重启后从 Store 重建。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 订阅语义 | 只投递 | 投递 + 路由 | 路由必须单点，否则权限与顺序失控 |
| 扇出过滤 | 不检查发送者 | 只投白名单 | CI 无发送者，且会分裂出两套判定 |
| 交回后订阅 | 保留 | 解除 | 否则同 Thread 的多工单互相看不见 |
| 交回次数 | 每工单每 Trigger 一次 | 无限 | 防止乒乓 |
| Executor 退订范围 | 不能退自有 Thread | 可退任意 | 否则可逃逸对任务来源的问责 |
