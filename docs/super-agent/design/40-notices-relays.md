# 40 通知与中继（Notices & Relays）

> 覆盖：领域事件 → Main Session 消息的转换与合并
> 原型依据：`proto:src/app/notices.ts`

## 1. 采用什么设计

**通知是「三元组 `[name, value, summary]`」；`name` 是 Effects 的合并键——同名的新通知会覆盖尚未发出的旧通知。**

```ts
type Notice = readonly [name: string, value: Record<string, unknown>, summary: string]
```

出处：`proto:src/app/notices.ts#L14`。

**核心机制**：Effects 的 `enqueue(kind, key, payload)` 中 `key` 即 `name`。同 key 会 upsert（见 [08-effects.md](08-effects.md) 2.3）。

## 2. 采用什么方案

### 2.1 三类通知的合并策略

| 通知 | name 键 | 合并行为 |
|---|---|---|
| 提示词保存 | `'prompts'` | 同键覆盖（只关心最新版本） |
| 设置保存 | `settings:<block>` | 按块覆盖 |
| 订阅移除 | `subscription:<thread>` | 按 Thread 覆盖 |
| 工单结束 | `receipt:<uuid>` | **不合并**（每次都投递） |
| Trigger 重排队 | `receipt:<uuid>` | **不合并** |

出处：`proto:src/app/notices.ts#L16-L42`。

**为什么分两类**：

| 类型 | 语义 | 键 |
|---|---|---|
| **状态型**（设置改了、提示词改了） | 只关心「最终状态」，中间过程无意义 | 固定键 → 覆盖 |
| **事件型**（工单结束、Trigger 重排队） | 每次都是独立事实，不能丢 | 唯一键 → 不覆盖 |

**关键注释**（`#L12` 原文）：

> a newer notice with the same `name` **overwrites an unsent waiting one**, rather than permanently deduplicating future notices.

即：合并只针对「还没发出的」，不影响未来新通知。

### 2.2 事件型用 UUID 生成唯一键

```ts
export const receiptNotice = (value, summary): Notice =>
  [key('receipt', randomUUID()), value, summary]
```

出处：`proto:src/app/notices.ts#L39`。

**为什么用 UUID 而非时间戳**：同一毫秒可能产生多个事件，时间戳会碰撞。UUID 保证唯一。

### 2.3 `eventNotice`：领域事件 → 通知的映射

```ts
export function eventNotice(event: DomainEvent, ticket: (id) => Ticket | undefined): Notice | undefined {
  const { at } = event
  if (event.type === 'ticket.ended') {
    const { ticketId, by, outcome, reason = outcome } = event.data
    const ended = ticket(ticketId)
    return receiptNotice(
      ended ? { ticket_ended: brief(ended) } : { ticket_ended: ticketId, by, outcome, reason, at },
      `Ticket ${ticketId} ended (${reason})`)
  }
  if (event.type === 'trigger.requeued') { ... }
  if (event.type === 'thread.unsubscribed' && event.data.by === 'person') return subscriptionNotice(...)
  ...
}
```

出处：`proto:src/app/notices.ts#L48-L60`。

**只转换三类事件**（其余返回 `undefined`）：

| 事件 | 通知 |
|---|---|
| `ticket.ended` | 工单结束 |
| `trigger.requeued` | Trigger 重新排队 |
| `thread.unsubscribed`（人发起） | 订阅被移除 |

**为什么只有三类**：其余事件（如 `trigger.received`、`assignment.started`）不需要主 Session 知道——它们要么是内部记账，要么通过别的路径（relay）传达。

### 2.4 `brief`：剥离重复的摘要

```ts
function brief(ticket: Ticket) {
  const { preview: _preview, ...card } = ticketCard(ticket)
  return card
}
```

出处：`proto:src/app/notices.ts#L34-L37`。

**为什么**：relay 已经带了摘要；通知里再放一次就是重复占 token。

### 2.5 `changedPaths`：设置变更的路径列表

```ts
export function changedPaths(before, after, path = ''): string[] {
  if (JSON.stringify(before) === JSON.stringify(after)) return []
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return [path]
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])]
  const at = (value, name) => (value as Record<string, unknown>)[name]
  return keys.flatMap(name => changedPaths(at(before, name), at(after, name), path ? `${path}.${name}` : name)).slice(0, 20)
}
```

出处：`proto:src/app/notices.ts#L26-L32`。

**输出示例**：`['eval.mode', 'policy.rules.1.enabled']`

**三个设计点**：

| 点 | 作用 |
|---|---|
| 递归到叶子 | 精确定位改了什么 |
| 上限 20 条 | 防止大改时列表爆炸 |
| 点分隔路径 | 与 `orchestrator_read settings/<block>` 的路径一致 |

**为什么需要**：主 Session 收到「设置保存了」时，需要知道**具体改了什么**才能判断是否影响进行中的工单。

### 2.6 relay 与 notice 的区别

| 类型 | 是否唤醒 Main Session | 用途 |
|---|---|---|
| **relay** | **是**（steer 进轮次） | 需要模型立即处理 |
| **notice** | **否**（注入但不唤醒） | 只需模型「知道」，不必立即行动 |

出处：`proto:docs/007-architecture.md#Notices`。

**四个 relay 入口**：

| 函数 | 内容 |
|---|---|
| `reportRelay` | worker 的报告/提问 |
| `followupRelay` | 人的跟进 |
| `resultRelay` | 结果就绪 |
| （提问优先） | 立即转发，不等排队 |

**关键规则**（`proto:docs/007-architecture.md#Notices` 原文）：

> `reportRelay` forwards questions immediately, keeps ordinary progress on its Ticket, and relays other reports.

即：

| 内容 | 行为 |
|---|---|
| 提问（attention） | **立即**转发 |
| 普通进展（progress） | 留在工单上，不转发 |
| 其它报告（ready/blocked/failed） | 转发 |

## 3. 为什么这样设计

### 3.1 为什么通知要合并

如果不合并，改 10 次设置会产生 10 条通知。主 Session 读到 10 条「设置已保存」，其中 9 条是过时的。

合并后：只保留最新状态。**这正是「副作用先存后做」的红利**——队列里的 key 天然去重。

### 3.2 为什么事件型不能合并

「工单 A 结束」和「工单 B 结束」是两个独立事实。如果合并，B 结束会把 A 结束的通知覆盖掉，人永远不知道 A 结束了。

所以事件型必须用唯一键。

### 3.3 为什么 notice 不唤醒而 relay 唤醒

唤醒 Main Session = 一次模型调用 = 一次成本。

- **需要立即行动**（人的跟进、提问）→ relay（唤醒）
- **只需知道**（设置改了、工单结束了）→ notice（不唤醒，下次轮次自然看到）

这直接降低「无意义的模型调用」。

### 3.4 为什么提问要立即转发而进展不留

提问是「阻塞点」——不回答就无法继续。进展是「信息」——工单上已经有了，不必打扰。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 无冗余 | 同名通知合并 |
| 事件不丢 | 唯一键保证每次都投递 |
| 成本可控 | notice 不唤醒模型 |
| 关键优先 | 提问立即转发 |
| 精确 | 设置变更精确到路径 |
| 省 token | `brief` 剥离重复摘要 |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| Notice 三元组 | 无 | **新增** |
| 合并键语义 | 有 `pendingQueues` 去重 | **新增** 按 name 合并 |
| `eventNotice` 三事件 | 有领域事件但无消费者 | **新增** |
| relay vs notice | 有 `dispatchTurn` vs 静默注入 | **改造**：显式区分 |
| `changedPaths` | 无 | **新增** |
| 提问立即转发 | 无 | **新增** |

**Yuna 可复用**：现有 `pushIdeChatEvent` 与 `ideChatThreadEventBus` 已能投递事件，但缺少「合并」与「唤醒/不唤醒」的区分。需在投递层之上加一层通知构造。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 通知键 | 状态型固定 / 事件型 UUID | 全部固定或全部唯一 | 两类语义不同 |
| 设置变更 | 精确到路径 | 只说「改了」 | 主 Session 需知道影响面 |
| 唤醒策略 | notice 不唤醒 | 全部唤醒 | 降低无意义模型调用 |
| 提问转发 | 立即 | 排队 | 它是阻塞点 |
| 摘要 | `brief` 剥离 | 重复携带 | 省 token |
