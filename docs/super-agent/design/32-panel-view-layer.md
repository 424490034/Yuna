# 32 面板视图数据层

> 覆盖：Store 读查询 → 视图 DTO → 界面渲染 的中间层设计
> 原型依据：`proto:src/app/views/overview.ts`、`proto:src/app/views/tickets.ts`、`proto:src/app/views/records.ts`

## 1. 采用什么设计

**视图层是「领域对象 → 可渲染 DTO」的纯函数转换；不含业务规则，只做读取、投影与可读化。**

```
Store（SQLite）
   │  领域对象：Ticket / Thread / Decision / Trigger（含 JSON 字段）
   ▼
views/*.ts（纯函数）
   │  ① snapshot：构建一次性的读快照与解析缓存
   │  ② 投影：领域对象 → 行/卡片 DTO
   │  ③ 可读化：内部码 → 结构化事实（basisFacts / reasonText）
   ▼
HTTP 响应（JSON）
   │
   ▼
面板（React）
```

出处：`proto:src/app/views/overview.ts`、`tickets.ts`、`records.ts`。

## 2. 采用什么方案

### 2.1 `snapshot`：一次请求内的解析缓存

```ts
const view = snapshot(host)   // 每个视图函数开头构建一次
```

`Snapshot` 承担：

| 职责 | 说明 |
|---|---|
| 解析 actor | `view.actor(actorRef, human)` → 可读名 + 是否机器人 |
| 解析 rule | `view.rule(id)` → 规则名 |
| 共享 store 引用 | 避免多次取 |

**为什么**：一页可能有 20 张工单卡片，每张都要解析 actor。若每张都重新查一次名册，就是 N 次重复。快照把它们缓存到一次请求内。

### 2.2 问题清单：十种 kind（这是 Overview 的核心）

```ts
const problems = [
  ...(setup ? [{ kind: 'setup', ...setup }] : []),
  ...(running.length ? [] : [{ kind: 'no-source' }]),              // 没有启用的 Source
  ...(anyoneAllowed(settings) ? [] : [{ kind: 'no-allowed' }]),    // 白名单为空
  ...running.flatMap(source => source.health.filter(i => i.state === 'error')
      .map(item => ({ kind: 'source-error', source, health: item }))),
  ...(settings.paused ? [{ kind: 'executor-paused' }] : []),
  ...Object.entries(health).filter(([name, item]) =>
      item.state === 'error' && !sourceParts.has(name)
      && !name.startsWith('sync:') && name !== 'evals')
      .map(([name, item]) => ({ kind: 'runtime-error', name, detail: item.detail })),
  ...evaluating.filter(thread => thread.evaluating!.deadline < now)
      .map(thread => ({ kind: 'eval-overdue', thread: threadSummary(view, thread) })),
  ...unjudged(store, since).map(({ thread, decision }) => ({
      kind: 'eval-unavailable', decisionId: decision.id, thread: threadSummary(view, thread),
      reason: decision.reason, triggerId: decision.triggerIds[0] ?? '' })),
  ...store.read.failingReplies().map(item => ({ kind: 'outgoing', outgoing: { ... } })),
]
```

出处：`proto:src/app/views/overview.ts#L48-L66`。

**十种问题及其含义**：

| kind | 触发条件 | 人能做什么 |
|---|---|---|
| `setup` | 安装/配置未完成 | 去对应设置页修复 |
| `no-source` | 没有启用的 Source | 添加 Source |
| `no-allowed` | 白名单为空（永远不会有工单） | 添加允许的人 |
| `source-error` | 某 Source 健康项报错 | 看 Source 详情 |
| `executor-paused` | 处理被暂停 | 恢复处理 |
| `runtime-error` | 核心组件报错（排除 Source/sync/evals） | 看详情 |
| `eval-overdue` | Eval 超过 deadline | 查看该 Thread |
| `eval-unavailable` | Eval 超时/失败未处理 | 重新评估或忽略 |
| `outgoing` | 外发消息连续失败 3 次 | 看失败原因 |
| （`evals` 健康项） | 由 `eval-unavailable` 逐条列出，不重复 | — |

**关键设计：排除规则**（`#L56-L57`）：

```ts
!sourceParts.has(name)        // 排除 Source 自己的健康项（已由 source-error 覆盖）
&& !name.startsWith('sync:')  // 排除策略同步（已由 source-error 覆盖）
&& name !== 'evals'           // 排除 evals（已由 eval-unavailable 逐条列出）
```

**为什么**：同一问题不能在 Overview 出现两次。这是「一处一个概念」原则在数据层的落实。

### 2.3 `unjudged`：找出「未有效判定」的 Thread

```ts
function unjudged(store: Store, since: string): { thread: Thread; decision: Decision }[] {
  const seen = new Set<string>()
  return store.read.decisionsOfKinds(['unavailable'], 200).filter(decision => decision.at >= since).flatMap(decision => {
    if (seen.has(decision.threadKey)) return []                                    // 每个 Thread 只取最新一条
    seen.add(decision.threadKey)
    const thread = store.threads.get(decision.threadKey)
    if (!thread || thread.evaluating || awaitingEval(queue, thread).length
        || decision.dismissed) return []                                           // 排除：评估中/排队中/已忽略
    if (store.decisions.byThread(thread.key).at(-1)?.id !== decision.id) return []  // 必须是该 Thread 最新决策
    return [{ thread, decision }]
  })
}
```

出处：`proto:src/app/views/overview.ts#L13-L24`。

**五个过滤条件**（缺一不可）：

| 条件 | 排除什么 |
|---|---|
| 未见过该 threadKey | 同一 Thread 的多条 unavailable 只报最新 |
| thread 存在 | 已删除的 Thread |
| 未在评估中 | 正在重新评估（很快就会好） |
| 无排队 Trigger | 已有后续 Trigger 会触发新 Eval |
| 未被 dismiss | 人已手动忽略 |
| 是该 Thread 最新决策 | 后续已有新判定（问题已解） |

**为什么这么严**：只有「真正悬而未决」的才值得占人注意力。任一条件放宽都会产生假阳性。

### 2.4 统计口径：`triggerStats` 与 `flow`

```ts
const stats = Object.values(store.read.triggerStats(since))
const received = stats.reduce((sum, item) => sum + item.received, 0)
const filtered = stats.reduce((sum, item) => sum + item.filtered, 0)
const judgement = store.read.flow(since)

return {
  flow: {
    received,                          // 收到总数
    filtered,                          // 被过滤数
    triggers: received - filtered,     // 进入领域的数
    judged: judgement.judged,          // 已判定数
    accepted: judgement.accepted,      // 已接单数
    evaluating: evaluating.length,     // 正在评估
    dropped: store.read.droppedSince(since),  // 丢弃的消息数
  },
}
```

出处：`proto:src/app/views/overview.ts#L67-L77`。

**这组数字构成一条漏斗**：

```
received（收到）→ filtered（被过滤）→ triggers（进入领域）
   → judged（已判定）→ accepted（接单）
```

**为什么用漏斗而不是单个计数**：单看「收到 100 条」没意义；看到「收到 100 → 过滤 80 → 判定 15 → 接单 3」才知道系统在正常工作。

### 2.5 Mandate 依据的可读化（`basisFacts`）

这是最精巧的一处。Mandate 的 `basis` 是结构化数据，但界面要显示「这条为什么被批准」。

```ts
export function basisFacts(basis: MandateBasis, rule): { facts: BasisFact[]; legacy: boolean } {
  const facts: BasisFact[] = []
  if (basis.sender) facts.push({ name: 'sender', value: basis.sender })
  if (basis.via === 'bot') facts.push({ name: 'bot' })
  if (basis.via !== 'followup' && basis.addressed) facts.push({ name: 'addressed', value: basis.addressed })
  if (basis.via === 'followup' && !basis.authority) facts.push({ name: 'followup' })
  if (basis.via === 'admission') facts.push({ name: 'admission', value: basis.cell })
  const observation = ... // 观察模式相关
  if (observation?.mode) facts.push({ name: 'mode', value: observation.mode })
  if (basis.rules?.length) facts.push({ name: 'rules', value: basis.rules.map(rule) })
  const authority = ...
  if (authority) facts.push({ name: 'legacyAuthority', value: authority })
  return { facts, legacy: authority !== undefined }
}
```

出处：`proto:src/app/views/tickets.ts#L18-L34`。

**输出是一串有序「事实」**，界面按顺序渲染为一行可读文本：

```
由 alice 发送 · 直接寻址 · admission: unlistedAddressed · 模式: auto · 命中规则: copy
```

**两个设计要点**：

1. **按阅读顺序输出**：sender → 触发方式 → 准入依据 → 模式 → 规则。符合人理解「为什么批准」的思维顺序。
2. **`legacy` 标记**：旧记录只有 `authority` 字段，标注出来以便界面区别展示。

### 2.6 行投影：领域对象 → 列表行

```ts
export function ticketRow(view: Snapshot, ticket: Ticket) {
  const line = ticketLine(view, ticket)
  const channel = ticket.channels[0]
  const reply = line.stage === 'person' && channel ? channelLink(view, channel) : undefined
  return { ...line, ...reply ? { reply } : {} }
}
```

出处：`proto:src/app/views/tickets.ts#L44-L49`。

**关键规则**：只有 `stage === 'person'` 时才附带 `reply` 链接。

**为什么**：只有需要人动作的工单才需要「去原会话回复」的链接。进行中的工单给这个链接会误导人以为要介入。

### 2.7 分页与排序

```ts
export function ticketList(host: ViewHost, stage: 'open' | TicketStage['stage'], offset: number, limit: number) {
  const shown = (ticket: Ticket) => stage === 'open' ? liveTicket(ticket) : ticketStage(ticket).stage === stage
  const tickets = (stage === 'ended' ? store.tickets.list() : store.tickets.open()).filter(shown).sort(newestFirst)
  const result = page(tickets, offset, limit)
  return { ...result, items: result.items.map(ticket => ticketRow(view, ticket)) }
}
```

出处：`proto:src/app/views/tickets.ts#L35-L42`。

**三个要点**：

| 要点 | 实现 |
|---|---|
| 筛选 | 用 `ticketStage` 纯函数，不查库 |
| 数据源 | `ended` 用全量，其余用 `open()` 索引 |
| 排序 | `newestFirst` 统一 |

**为什么 `ended` 要单独用全量**：已结束的工单不在 `open()` 索引里，但面板需要能查看历史。

### 2.8 Executor 负载

```ts
export interface ExecutorLoad { running: number; queued: number }

export function executorLoad(store: Store, running: number): ExecutorLoad {
  const queued = (ticket: Ticket) => {
    const stage = ticketStage(ticket)
    return stage.stage === 'working' && stage.action === 'queued'
  }
  return { running, queued: store.tickets.open().filter(queued).length }
}
```

出处：`proto:src/app/views/tickets.ts#L51-L55`。

**`running` 从外部传入**（DshExecutor 的 `activeCount`），**`queued` 从 Store 算**。

**为什么**：「正在跑几个」只有执行器自己知道（它持有槽位）；「排队几个」是领域状态，可从工单阶段算。

## 3. 为什么这样设计

### 3.1 为什么视图层是纯函数

视图函数只接收 `(host, 参数)`，返回 DTO，**不写任何状态**。

好处：

- 可独立单测（不需要起 HTTP 服务）
- 同一份数据可被多个视图复用（`ticketRow` 被 Overview 和 Execution 共用）
- 视图逻辑改动不影响领域

原文约束（`proto:docs/007-architecture.md#Store`）：

> `read` serves views, tools and Source polls through methods such as `threadTriggers`, `triggerStats`, `search` and `droppedReplies`. **These methods never write.**

### 3.2 为什么问题清单要穷举十种

如果只笼统报「系统有问题」，人不知道做什么。

十种 kind 每一种都对应**一个明确的下一步动作**。这直接落实面板原则第 6 条「Problems must be actionable」。

### 3.3 为什么统计要成漏斗

单点数字无法判断系统健康。漏斗能让人一眼看出卡在哪一层：

- `received` 高、`filtered` 高 → 正常（噪音被过滤）
- `triggers` 高、`judged` 低 → 评估跟不上（瓶颈）
- `judged` 高、`accepted` 低 → 判得太严（或确实没事可做）

### 3.4 为什么 Mandate 依据要转成「事实列表」

直接显示 JSON 人看不懂。转成有序事实后：

- 人能快速判断「这次授权是否合理」
- 能看出「是因为直达寻址还是因为观察模式」
- `legacy` 标记让人知道「这条是旧格式」

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 问题可行动 | 十种 kind 各对应明确动作 |
| 无重复告警 | 排除规则防止同一问题出现两次 |
| 数字有意义 | 漏斗形态能判断瓶颈层 |
| 授权可审计 | 结构化依据转可读事实 |
| 视图可测 | 纯函数，无需起服务 |
| 索引高效 | 用 `open()` 索引而非全表扫 |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| 视图纯函数层 | 无（RPC 直接返回领域对象） | **新增** `superagent/views/*.ts` |
| `snapshot` 解析缓存 | 无 | **新增** |
| 十种问题 kind | 无 | **新增** |
| 统计漏斗 | 无 | **新增** `read.triggerStats` |
| `basisFacts` 可读化 | 无 | **新增** |
| 分页 + 排序 | 有 `usePageRequest` | **复用**前端，后端需新增分页查询 |
| Executor 负载 | 有 `asyncJobManagerCore` 的统计 | **改造**：区分 running/queued |

**Yuna 实现要点**：

1. 视图层应放在 `src/main/utils/aiRuntime/superagent/views/`，与 Engine 同层但只读。
2. 项目规则要求「每个文件 ≤250 行」，`tickets.ts` 若过长需按「列表 / 详情 / 负载」拆三个文件。
3. 视图的 DTO 类型必须与前端共享（放 `src/shared/ide/superagent/`），避免两端漂移。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 视图层职责 | 纯读 + 投影 | 含业务规则 | 可测、可复用、不影响领域 |
| 问题呈现 | 十种 kind 穷举 | 笼统「有问题」 | 每种对应明确动作 |
| 统计形式 | 漏斗 | 单点计数 | 能判断瓶颈在哪层 |
| 授权展示 | 有序事实列表 | 原始 JSON | 人能快速判断合理性 |
| running 来源 | 执行器传入 | 从 Store 算 | 槽位只有执行器知道 |
