# 44 恰好一次消息投递（AgentDelivery）

> 覆盖：跨会话重启的幂等投递
> 原型依据：`proto:src/app/delivery.ts`

## 1. 采用什么设计

**用 requestId 派生的 messageId 作为幂等键，从三个来源（实时事件、持久历史、待收 inbox）收集「已投递」集合，确保重试不重复投递。**

```
Sessions 要投递一条消息
   │  messageId = `dsh-superagent:${requestId}`
   ▼
AgentDelivery.deliver(agent, requestId, content)
   │
   ├─ ① 检查实时 seen 集合（本进程已投递）
   ├─ ② 检查持久历史（重启前已投递）
   ├─ ③ 检查待收 inbox（已排但未消费）
   │
   ├─ 已存在 → 跳过（幂等）
   └─ 不存在 → 投递 + 记入 seen
```

出处：`proto:src/app/delivery.ts`。

## 2. 采用什么方案

### 2.1 幂等键的确定性派生

```ts
/** The id of the message delivered under `requestId`, the same on every retry. */
export const messageId = (requestId: string) => MessageId(`dsh-superagent:${requestId}`)
```

出处：`proto:src/app/delivery.ts#L15-L16`。

**关键**：`requestId` 是调用方给的稳定标识（如 effect 的 key）。同一请求重试多次，`messageId` 恒定。

### 2.2 三个「已投递」来源

```ts
private readonly seen = new WeakMap<Session, Seen>()

constructor(ctx: Context) {
  // ① 实时事件：本进程内新投递的消息
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'user/message') return
    const id = deliveryId(event.data)
    if (id) this.seen.get(session)?.ids.add(id)
  })
}

private async history(agent: Agent): Promise<Seen> {
  // ② 持久历史：重启前已投递的消息
  state.loaded ??= (async () => {
    await this.ctx.sessionPersistence.flush()
    await using handle = await this.ctx.sessionPersistence.open(agent.id, 'read')
    for (let offset = 0; ; ) {
      const { events } = await handle.read(offset, 512)
      if (!events.length) break
      for (const event of events) { ... }
    }
  })()
}
```

出处：`proto:src/app/delivery.ts#L31-L50`。

| 来源 | 覆盖场景 |
|---|---|
| ① 实时 `session/event` | 本进程运行期间 |
| ② 持久历史 | 重启前的投递 |
| ③ 待收 inbox | 已排队但模型还没消费 |

**为什么需要三个**：单看任一来源都会漏。

- 只有实时：重启后丢失记忆 → 重复投递
- 只有历史：正排队未消费的消息不在历史里 → 重复投递
- 只有 inbox：已消费的不在 inbox → 重复投递

### 2.3 来源归属：绝不能伪装成人

```ts
/** 标记为 dsh-superagent 自己的 source，而非用户 RPC，避免被误认为人写的消息 */
```

出处：`proto:src/app/delivery.ts#L28-L29`（类注释）。

```ts
function deliveryId(message: UserMessage): string | undefined {
  const source = message.source
  if (source.kind === 'dsh-superagent'
      || (source.kind === 'plugin' && source.plugin === 'dsh-superagent'))
    return message.id
  if (source.kind === 'user' && 'rpcId' in source && typeof source.rpcId === 'string')
    return messageId(source.rpcId)
}
```

出处：`proto:src/app/delivery.ts#L18-L24`。

**三处设计**：

| 场景 | 处理 |
|---|---|
| 新格式 `kind: 'dsh-superagent'` | 直接取 id |
| 旧格式 `kind: 'plugin', plugin: 'dsh-superagent'` | 兼容 |
| 更老的 user RPC 格式 | 从 `rpcId` 重算 messageId |

**为什么必须区分来源**：

如果插件消息被标成 `user`：

- 领域会把「这条消息」当成人发的 → 可能触发工单恢复、跟进所有权
- 但实际上它是系统注入的通知

**这是权限边界**：来源标签决定是否算「人的消息」，进而决定能否恢复已结束的工单。

### 2.4 历史读取的分页

```ts
for (let offset = 0; ; ) {
  const { events } = await handle.read(offset, 512)   // 每批 512 条
  if (!events.length) break
  ...
}
```

出处：`proto:src/app/delivery.ts#L47-L49`。

**为什么分页**：一个长期会话可能有数万条事件，一次性读入会占大量内存。

### 2.5 用 WeakMap 按 Session 隔离

```ts
private readonly seen = new WeakMap<Session, Seen>()
```

**为什么用 WeakMap**：Session 被销毁后，其 `seen` 记录自动回收。避免内存泄漏。

**注意**：`seen` 里先放一个空对象，等 `history()` 首次调用时才异步填充。

## 3. 为什么这样设计

### 3.1 为什么需要交付层而非直接投递

如果直接 `agent.send(content)`：

- 网络抖动重试 → 重复消息
- 进程重启后重试 → 重复消息
- 模型看到重复内容 → 误解（以为人问了两遍）

交付层用 messageId 做幂等，所有重试路径都安全。

### 3.2 为什么三个来源都要查

见 2.2。核心：任一单一来源都无法覆盖全部场景。

### 3.3 为什么来源标签如此重要

见 2.3。核心：它决定了这条消息是否享有「人的消息」的权限。

| 来源标签 | 领域语义 |
|---|---|
| `dsh-superagent` | 系统注入的通知/上下文 |
| `user` | 人发的消息（可恢复工单、触发跟进所有权） |

**如果标错**：系统通知会被当成人的指令，导致工单被错误恢复。

### 3.4 为什么用 WeakMap 而非 Map

Session 生命周期可能很长，也可能频繁重建。WeakMap 让垃圾回收自动清理，避免手动管理。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 恰好一次 | 三重来源检查 |
| 跨重启安全 | 持久历史参与判定 |
| 权限正确 | 来源标签严格区分 |
| 内存友好 | 分页读 + WeakMap |
| 兼容旧数据 | 三格式来源识别 |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| messageId 派生 | 无 | **新增** |
| 三重来源检查 | 无 | **新增** |
| 来源标签区分 | 有 session entry 的 role | **改造**：加 producer 标识 |
| 历史分页读取 | `sessionJsonlCore` 有读接口 | **复用** |
| WeakMap 隔离 | 无 | **新增** |

**Yuna 关键风险**：project_memory 记录「代码模式：Agent Session CDP 验证正确姿势……若先调 begin-turn 再调 stream/open 会因 entry 已 active 误走 busy→steer 入队分支，消息永久挂起」。这说明 Yuna 的消息投递路径已有既存复杂度。新增 delivery 层必须与现有的 `pendingQueues` 与 turn 派发协调，不能简单叠加。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 幂等实现 | messageId + 三重检查 | 单一去重表 | 覆盖重启/排队/已消费 |
| 历史读取 | 分页 512 条 | 全量读入 | 长期会话事件量大 |
| 会话隔离 | WeakMap | Map + 手动清理 | 自动回收 |
| 来源标签 | 严格区分 producer | 统一标 user | 避免系统消息获得人的权限 |
