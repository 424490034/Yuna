# 02 Trigger 摄入与扇出

> 覆盖 solution.md：6.2 Thread 键推导、8.1 Trigger 生命周期、8.2 订阅直通
> 原型依据：`proto:src/core/intake.ts`（全文 62 行）

## 1. 采用什么设计

一条 Trigger 进入系统后的**单事务处理序列**，原型 `Intake.receive()` 是全部逻辑的唯一入口：

```
receive(trigger)
  ├─ 1. 时间归一（isOTime）
  ├─ 2. 幂等检查：已存在 → 返回 'duplicate'
  ├─ 3. SourceScope 过滤：未监听 → 存 + 记 'filtered' + 返回
  ├─ 4. 存 Trigger
  ├─ 5. 遍历其每个 Thread：
  │     ├─ 更新 lastAt
  │     ├─ 记录 correlation（与其它 Thread 关联）
  │     └─ 对每个订阅该 Thread 的工单：
  │           ├─ 判断能否「恢复」ended 工单
  │           └─ 收集为 reached（标记是否 context-only）
  ├─ 6. 对每个 reached 工单：addInput
  ├─ 7. 记 disposition（fanout 列表 + context 子集）
  ├─ 8. 若无人「拥有」该 Trigger → queueForEval
  ├─ 9. 对每个 fanout 工单 wake
  └─ 10. emit 'trigger.received'
```

出处：`proto:src/core/intake.ts#L19-L62`。

**关键设计点：扇出与 Eval 是两条并行路径，不是二选一。**

```ts
// 原型原文（L58）
if (!this.owners(trigger).length) this.queueForEval(trigger)
```

即使已经扇出给了工单，只要**没有工单「拥有」它**，它仍会进入 Eval。这样新工作与既有工作的上下文更新可以同时发生。

## 2. 采用什么方案

### 2.1 幂等：靠 id 而非靠去重表

```ts
if (this.repo.triggers.get(trigger.id)) return 'duplicate'
```

- id 由 `key()` 从输入确定性派生（`proto:src/core/ids.ts`）
- 不需要额外的去重窗口或 TTL

出处：`proto:src/core/intake.ts#L23`。

**为什么**：Source 重启会重放事件（拉取窗口重叠、游标回退）。如果 id 是随机 UUID，重放就产生重复工单；确定性 id 让重放天然幂等。

**注意**：原型 `ReceiveResult` 只有 `'stored' | 'duplicate' | 'filtered'` 三值，不抛错。调用方（Source）据此决定是否推进游标。

### 2.2 过滤发生在领域之前

```ts
const filter = this.options.scope.scope(trigger)
if (!filter.listened) {
  this.repo.triggers.save(trigger)
  this.repo.triggers.saveDisposition(trigger.id, { filtered: { code: filter.reason }, fanout: [], at })
  return 'filtered'
}
```

两个设计要点：

1. **仍要落库**：被过滤的 Trigger 也要存，且记录过滤原因码。这是审计与排障的根据（面板 Trigger 页要展示「被过滤」）。
2. **过滤在扇出之前**：未监听的事件不会扇出给任何工单。

出处：`proto:src/core/intake.ts#L25-L29`。

### 2.3 恢复判定：只对人、非 context Thread 生效

```ts
const followed = !!thread.context?.includes(ticketId)
const resumes = trigger.human && ticket?.ended?.by !== 'human' && !followed
if (!ticket || (!liveTicket(ticket) && !resumes)) continue
```

三个条件必须同时成立才能唤醒已结束的工单：

| 条件 | 含义 | 为什么 |
|---|---|---|
| `trigger.human` | 必须是人发的 | 机器人/CI 消息不得唤醒已结束工作 |
| `ended.by !== 'human'` | 不是被人 stop 的 | 人 stop 即撤回授权，不能自恢复 |
| `!followed` | 不是仅用于上下文的 Thread | context-only 订阅不授予恢复能力 |

出处：`proto:src/core/intake.ts#L40-L45`；规则说明见 `proto:docs/001-domain.md` 的 Subscription 行。

### 2.4 Correlation：只加上下文，不做路由

```ts
thread.correlated = [...new Set([...thread.correlated, ...keys.filter(other => other !== thread.key)])]
```

一个 Trigger 可属多个 Thread（如同一 PR 既属「PR Thread」又属「CI Thread」）。原型把这种关系记为 `correlated`，作用是：

- 让 Eval 能看到「相关的另一个 Thread 上的证据」
- **不产生任何额外的投递或派发**

出处：`proto:src/core/intake.ts#L37`；`proto:docs/001-domain.md` 的 `Rejected concepts`：`Correlation that routes → Subscriptions route; Correlation only adds context`。

### 2.5 上下文子集的单独记录

```ts
const fanout = [...reached.keys()]
const context = fanout.filter(id => reached.get(id)!.context)
const disposition = { fanout, ...context.length ? { context } : {}, at }
```

`disposition` 同时记录「扇出给了谁」和「其中谁是仅上下文的」。面板需要区分这两类，因为 context-only 的投递不产生跟进责任。

## 3. 为什么这样设计

### 3.1 为什么扇出与 Eval 并行

如果二选一（有工单就不 Eval），那么：一个 Thread 上已有工单时，新出现的**超出原工单范围**的请求就永远进不了 Eval。而工单的 Executor 只能「交回」（handback），交回是异步的、可能被拒。

并行后，即使扇出了，Eval 仍会独立评估「这是否值得开新工单」。这对应原型 `docs/002-authorization.md` 的规则：人类消息在交给 Eval 之前会先看有没有工单拥有它。

### 3.2 为什么过滤也要落库

若只丢弃不留痕，运维无法回答「用户说发了消息但 Agent 没反应」这类问题。落库 + 原因码让面板能直接展示「该消息因未在监听范围被过滤」。

### 3.3 为什么幂等靠 id 不靠表

去重表需要维护窗口与清理策略，且窗口边界总有漏洞。确定性 id 把幂等下推到数据模型，零维护。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 重放安全 | Source 重启、游标回退都不会重复建单 |
| 审计完整 | 每条事件（含被过滤的）都有落库记录与去向 |
| 并发安全 | 整个 receive 在一个事务内完成 |
| 关联可追溯 | Correlation 让跨 Thread 证据可见而不引入路由复杂度 |
| 恢复可控 | 三个条件精确限定「什么能唤醒已结束工作」 |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| `Intake.receive` 单入口 | 各渠道各自 `dispatchTurn` | **新增** `superagent/intakeCore.ts`，所有入口先转 Trigger |
| 确定性 id 幂等 | 无 | 新增 `key()` 派生（可参考 `src/core/ids.ts` 的 hash 思路） |
| SourceScope 过滤 | 渠道有 8 秒批处理去重 | **改造**：从「渠道内去重」升级为「领域前过滤 + 落库记录」 |
| Correlation | 无 | 新增，先只存不消费 |
| 扇出 | `ideChatThreadEventBus` 广播 | **改造**：从「事件广播」改为「按工单订阅表扇出 + addInput」 |

**Yuna 特有注意**：现有 `ChannelIngressCore` 已有 8 秒批处理 + 去重 + 串行队列。新方案要求**批处理保留在 Source 层**（这是 Source 自己的噪声抑制），**幂等交给 Trigger id**。两者不冲突，但需明确边界：批处理合并多条消息为一条 Trigger，还是各成一条 Trigger？原型倾向后者（每条消息一条 Trigger），批处理只用于减少轮询频率。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 扇出与 Eval | 并行两条路径 | 二选一 | 否则超出范围的请求永远进不了 Eval |
| 幂等实现 | 确定性 id | 去重表 + TTL | 零维护，无窗口漏洞 |
| 过滤事件 | 落库留痕 | 直接丢弃 | 否则无法排查「用户说发了但没反应」 |
| Correlation | 只存不用 | 用于路由 | 路由必须单点，否则权限与顺序失控 |
