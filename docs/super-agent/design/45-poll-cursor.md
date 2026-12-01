# 45 轮询与游标（Poll）

> 覆盖：Source 轮询骨架、游标重叠安全、轮询地平线
> 原型依据：`proto:src/sources/poll.ts`（全文 40 行）

## 1. 采用什么设计

**四个小工具函数构成所有 Source 的轮询骨架：判断该不该轮询、游标回退防漏、逐 Thread 隔离失败、可中断等待。**

```ts
POLL_HORIZON_MS = 14 天          // 轮询地平线
polled(ctx, thread, now)          // 该 Thread 还值得轮询吗
cursorAt(started)                 // 游标回退 5 秒
pollThreads(ctx, source, ...)     // 逐 Thread 轮询 + 失败隔离
pause(ms, signal)                 // 可中断等待
```

出处：`proto:src/sources/poll.ts`。

## 2. 采用什么方案

### 2.1 轮询地平线：14 天

```ts
/** How long a subscribed Thread with no live Ticket continues to be polled after its last Trigger or Ticket end. */
export const POLL_HORIZON_MS = 14 * 24 * 3600_000

export function polled(ctx, thread, now = Date.now()): boolean {
  const tickets = thread.subscriptions.map(id => ctx.tickets.get(id))
  if (tickets.some(ticket => !!ticket && liveTicket(ticket))) return true   // ① 有活工单 → 一定轮询
  const times = [thread.lastAt ?? thread.createdAt, ...tickets.map(t => t?.ended?.at ?? '')]
    .map(Date.parse).filter(Number.isFinite)
  return now - Math.max(...times) < POLL_HORIZON_MS                        // ② 最近活动在 14 天内
}
```

出处：`proto:src/sources/poll.ts#L5-L14`。

**两个判定**：

| 条件 | 含义 |
|---|---|
| 有活工单订阅 | 必须持续轮询（工单需要最新消息） |
| 最后一次活动在 14 天内 | 即使工单都结束了，也再观察两周 |

**为什么工单结束后还要观察 14 天**：

```
工单结束（PR 已合并）
  ↓
人可能还会在 PR 上评论（"这个还有个问题"）
  ↓
需要轮询才能收到 → 人的消息可恢复该工单
```

**为什么是 14 天**：这是「人可能回来跟进」的经验窗口。超过后，只能靠普通 intake（通知、实时事件）获得消息。

出处：`proto:docs/003-execution.md#Follow-ups and context Threads`：

> Sources poll subscribed Threads while a live Ticket subscribes, and for two weeks after the later of the last Trigger and the subscribing Tickets' end.

### 2.2 游标回退 5 秒（防漏）

```ts
/** Steps a poll start timestamp back by 5 seconds so late-arriving remote events are not missed;
 *  deterministic trigger IDs deduplicate overlaps. */
export const cursorAt = (started: string): string =>
  new Date(Date.parse(started) - 5000).toISOString()
```

出处：`proto:src/sources/poll.ts#L15-L16`。

**机制**：

```
上次轮询开始于 T
  → 本次游标设为 T - 5s
  → 覆盖 [T-5s, now] 区间
  → 迟到的远端事件（写入时间早于 T，但到达晚于 T）也能被读到
```

**为什么可以安全重叠**：确定性 Trigger id（[43-deterministic-ids.md](43-deterministic-ids.md)）保证重复读取不会重复建单。

**这是一个关键的组合设计**：

| 机制 | 作用 |
|---|---|
| 游标回退 | 防漏 |
| 确定性 id | 防重 |

两者配合，才能「宁可重复读，绝不漏」。

### 2.3 逐 Thread 隔离失败

```ts
export async function pollThreads(ctx, source, stopped, poll, skip = () => false) {
  for (const thread of ctx.threads.subscribed(source)) {
    if (stopped()) return                                    // 可中断
    if (skip(thread) || !polled(ctx, thread)) continue       // 跳过
    try {
      await poll(thread)
      ctx.threads.patch(thread.key, { pollError: undefined })  // 成功 → 清错
    } catch (error) {
      if (stopped()) return
      ctx.threads.patch(thread.key, { pollError: String(error) })  // 失败 → 记在 Thread 上
    }
  }
}
```

出处：`proto:src/sources/poll.ts#L17-L31`。

**三个设计点**：

| 点 | 作用 |
|---|---|
| 单 Thread 失败不中断整体 | 一个 Thread 报错不影响其它 |
| 错误记在 Thread 上 | 面板可看到「这个 Thread 读取失败」 |
| 成功清除错误 | 自愈 |

**为什么错误记在 Thread 而非 Source**：一个 Source 可能订阅几十个 Thread，某一个失败不代表整个 Source 坏。记在 Thread 上更精确。

### 2.4 可中断等待（测试友好）

```ts
/** Waits `ms` or until `signal` aborts using global `setTimeout` so test fake timers can drive polling loops. */
export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    if (signal.aborted) { resolve(); return }
    const stop = () => { clearTimeout(timer); resolve() }
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve() }, ms)
    signal.addEventListener('abort', stop, { once: true })
  })
}
```

出处：`proto:src/sources/poll.ts#L32-L39`。

**两个要点**：

1. **用全局 `setTimeout`**（非 `timers/promises`）—— 这样测试的 fake timers 能驱动它
2. **可中断** —— abort 时立即 resolve，不等到点

**为什么注释强调「test fake timers」**：轮询循环是长生命周期代码，必须有可测性。用全局 setTimeout 是最容易被 fake timer 拦截的方式。

## 3. 为什么这样设计

### 3.1 为什么游标要回退而不是精确对齐

远端系统的时间戳不可靠：

- 写入时间与服务端时钟可能有偏移
- 事件可能在写入后延迟到达
- 跨时区、夏令时

回退 5 秒后，覆盖这些不确定性。代价是可能重复读到已读事件——但确定性 id 让它无害。

### 3.2 为什么用「地平线」而非永久轮询

如果永久轮询所有订阅过的 Thread：

- 一个长期运行的实例会订阅数百个 Thread
- 每轮轮询数百次 API 调用
- 大部分是已结束工作的死 Thread

14 天后的 Thread 只靠普通 intake（通知/实时事件），大幅降低轮询量。

### 3.3 为什么错误记在 Thread 上

见 2.3。核心：精确到失败的那个 Thread。

### 3.4 为什么用全局 setTimeout

见 2.4。核心：可测性。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 不漏事件 | 游标回退 5 秒 |
| 不重复建单 | 确定性 id 配合 |
| 轮询量可控 | 14 天地平线 |
| 故障隔离 | 单 Thread 失败不影响整体 |
| 可自愈 | 成功清除错误 |
| 可测试 | 全局 setTimeout + 可中断 |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| 轮询地平线 | 渠道有轮询，无地平线概念 | **新增** 14 天策略 |
| 游标回退 | 渠道有内部游标 | **新增** 回退 5 秒 |
| 逐 Thread 隔离 | 无 | **新增** |
| Thread 级错误 | 无 | **新增** |
| 可中断等待 | 无 | **新增** |

**Yuna 可复用**：现有渠道适配器（Feishu 用官方 SDK 长连接、GitHub 用轮询）已有各自的循环。新的 poll 骨架应作为统一层，让各 Source 只实现 `poll(thread)` 单个函数。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 游标精度 | 回退 5 秒 | 精确对齐 | 远端时间戳不可靠 |
| 重复读 | 允许 | 严格去重 | 确定性 id 让重复无害 |
| 轮询范围 | 14 天地平线 | 永久 | 控制 API 调用量 |
| 错误粒度 | 记在 Thread | 记在 Source | 更精确 |
| 等待实现 | 全局 setTimeout | timers/promises | 测试可驱动 |
