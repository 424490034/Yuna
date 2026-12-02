# 42 模型预算重试健康（RetryHealth）

> 覆盖：会话级模型预算耗尽的观测与聚合
> 原型依据：`proto:src/app/retry-health.ts`

## 1. 采用什么设计

**只观测、不干预：从会话事件流中投影出「哪些会话正卡在模型预算重试」，聚合到 `models` 健康项。**

```
Session 事件流（只读）
   │  budget_exceeded 失败 → 进入重试链
   │  request 成功 → 结算
   ▼
RetryHealth（状态投影）
   │  按 sessionId 维护：seq / turn / step / ended / settled / active chain
   ▼
models 健康项 + 工单卡片上的重试状态
```

出处：`proto:src/app/retry-health.ts#L25-L28`。

## 2. 采用什么方案

### 2.1 严格的「只观测」定位

```ts
/** Projects active model budget retry waits from session event streams **without modifying retry policy or logs**. */
```

出处：`proto:src/app/retry-health.ts#L1`。

**为什么强调「不修改」**：重试策略属于 Sessions 的职责。如果 RetryHealth 也决定「是否重试」，就会出现两处策略、可能冲突。

只观测后：策略唯一（Sessions），观测唯一（RetryHealth）。

### 2.2 预算耗尽的识别（三层判定）

```ts
function budgetFailure(value: unknown): boolean {
  const failure = record(value)
  if (!failure) return false

  // ① 明确的非预算错误，直接排除
  if ([401, 403, 429].includes(Number(failure.status))
      || typeof failure.code === 'string' && /AUTH|RATE_LIMIT|CONTEXT|TOKEN_LIMIT/i.test(failure.code))
    return false

  // ② 结构化字段命中
  if (failure.type === 'budget_exceeded' || failure.code === 'budget_exceeded') return true

  // ③ 消息体里是 JSON → 解析后再找 budget_exceeded
  if (typeof failure.message !== 'string') return false
  const message = failure.message.slice(0, 8192)
  try {
    const body = record(JSON.parse(message.slice(message.indexOf('{'))))
    const error = record(body?.error) ?? body
    if (error?.type === 'budget_exceeded' || error?.code === 'budget_exceeded') return true
  } catch { /* 有些 provider 只给纯文本 */ }

  // ④ 纯文本兜底
  return /\bBudget has been exceeded(?:!|[.:]|$)/i.test(message)
}
```

出处：`proto:src/app/retry-health.ts#L9-L23`。

**四层渐进的识别策略**：

| 层 | 条件 | 说明 |
|---|---|---|
| ① 排除 | 401/403/429 或 AUTH/RATE_LIMIT/CONTEXT/TOKEN_LIMIT 码 | 这些是**别的**错误，不是预算耗尽 |
| ② 结构化 | `type` / `code` === `budget_exceeded` | 最可靠 |
| ③ 嵌套 JSON | 从 message 里找 `{...}` 解析 | 有些 provider 把错误塞在 message 字符串里 |
| ④ 纯文本 | 正则匹配「Budget has been exceeded」 | 最后的兜底 |

**为什么排除 401/403/429**：

- 401/403 是鉴权失败
- 429 是限流
- `CONTEXT` / `TOKEN_LIMIT` 是上下文超限

这些都不是「预算耗尽」，如果误判，会产生错误的健康告警。

**为什么要有 ③ 层**：某些 provider 返回形如：

```json
{ "message": "{\"error\":{\"type\":\"budget_exceeded\"}}" }
```

`message` 字段本身是 JSON 字符串。需要二次解析。

**为什么要有 ④ 层**：有些 provider 只返回纯文本 `Budget has been exceeded.`。

### 2.3 状态结构

```ts
type State = {
  seq: number       // 事件序号水位（防乱序）
  turn: number      // 当前轮次
  step: number      // 当前步
  ended: boolean    // 本轮是否已结束
  settled: boolean  // 是否已结算
  active?: Chain    // 活跃的重试链
}
type Chain = { id: string; provider: string; status: BudgetRetryStatus }
```

出处：`proto:src/app/retry-health.ts#L4-L5`。

**两个水位**：`seq`（事件水位）与 `turn`/`step`（推理水位）。

**为什么需要 `seq` 防乱序**：

```ts
/** Clear active retry status while preserving the sequence watermark against out-of-order events. */
clear(sessionId: string): void {
  const state = this.sessions.get(sessionId)
  ...
}
```

出处：`proto:src/app/retry-health.ts#L38-L39`。

会话事件可能乱序到达（异步流）。用 `seq` 记录已处理的最大序号，只接受更新的。

### 2.4 快照重放（重启恢复）

```ts
/** Replay an ordered native event snapshot; the caller must clear idle or disposed agents afterwards. */
restore(sessionId: string, events: readonly RetryHealthEvent[]): void {
  this.sessions.delete(sessionId)
  for (const event of events) this.observe(sessionId, event)
}
```

出处：`proto:src/app/retry-health.ts#L32-L36`。

**为什么用重放而非持久化**：

| 方案 | 问题 |
|---|---|
| 持久化 RetryHealth 自身状态 | 需自己维护存储与迁移 |
| **重放会话事件** | 状态可从事件流重建，无需额外存储 |

**关键**：RetryHealth 的状态是**派生数据**，可以从「会话事件流」这个权威源重建。所以不必持久化。

**注意**：调用方在重放后必须清理已空闲/已销毁的 agent（否则会有幽灵状态）。

### 2.5 聚合到健康项

```
Sessions 把会话事件喂给 RetryHealth
RetryHealth 聚合出「哪些会话在重试」
Sessions 把聚合结果镜像到 models 健康项
```

出处：`proto:src/app/retry-health.ts#L26-L27`。

**为什么由 Sessions 镜像**：Sessions 是健康项 `models` 的认领者（见 [34-health-board.md](34-health-board.md)）。RetryHealth 只算，不写健康项。

**这符合单写者原则**：`models` 健康项只有 Sessions 能写；RetryHealth 只提供计算结果。

### 2.6 工单卡片上的重试状态

```
resources 与 views 把每会话的重试状态附加到工单卡片上
```

**效果**：面板的工单详情能看到「该会话正在重试，已尝试 3 次，自 14:23 起」。

**为什么挂在工单上**：人看工单时最关心「为什么它不动了」。重试状态直接解释了原因。

## 3. 为什么这样设计

### 3.1 为什么只观测不改策略

见 2.1。核心：避免两处策略冲突。

### 3.2 为什么识别要四层

不同 provider 的错误格式差异巨大。单层识别会漏掉大半。四层渐进覆盖：

```
结构化字段（最可靠）> 嵌套 JSON > 纯文本正则
```

同时用「排除层」先剔除非预算错误，避免误判。

### 3.3 为什么用事件重放而非持久化

见 2.4。核心：派生数据可从权威源重建，不必重复存储。

**这也呼应了 Store 的设计**（[15-store.md](15-store.md)）：领域状态持久化，派生态按需重算。

### 3.4 为什么重试状态要挂在工单上

人看到工单「卡住」时的第一反应是「为什么」。重试状态直接回答：不是卡死，是在等模型预算恢复。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 策略唯一 | 只观测，不改重试决策 |
| 识别准确 | 四层渐进 + 排除层 |
| 无需存储 | 事件重放重建 |
| 防乱序 | seq 水位 |
| 可解释 | 工单上直接显示重试原因 |
| 符合单写者 | 只算不写健康项 |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| 预算耗尽识别 | project_memory 记录有「溢出检测通过 contextWindow + usage 双证据」 | **新增** 预算耗尽专项识别 |
| 四层渐进 | 无 | **新增** |
| 事件重放恢复 | 无 | **新增** |
| seq 防乱序 | 无 | **新增** |
| 挂到工单卡片 | 无 | **新增** |

**Yuna 已有强相关资产**（project_memory）：

- 「DSH 会话溢出错误需通过 24 条 provider 溢出签名表归类（含 cause 链遍历、防环）」
- 「溢出检测需通过 contextWindow 元数据和 usage > contextWindow 双证据识别，绝不静默截断」

**建议**：把 budget_exceeded 识别作为**第 25 类签名**加入现有的 24 条签名表，而不是新建一套识别逻辑。这样复用现有的 cause 链遍历与防环机制。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 职责 | 只观测 | 也决定重试 | 避免策略冲突 |
| 识别方式 | 四层渐进 | 单一判定 | 各 provider 格式差异大 |
| 状态存储 | 事件重放 | 持久化派生状态 | 可从权威源重建 |
| 乱序处理 | seq 水位 | 信任到达顺序 | 异步流会乱序 |
| 健康项写入 | 由 Sessions 镜像 | RetryHealth 直写 | 单写者原则 |
