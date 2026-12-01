# 34 健康项系统（HealthBoard）

> 覆盖：跨模块的健康上报与单写者认领机制
> 原型依据：`proto:src/infra/health.ts`（全文 35 行）、`proto:src/app/views/overview.ts#L26-L33`

## 1. 采用什么设计

**一个集中注册表，每个健康项名只能被一个模块认领；所有模块通过认领得到的句柄上报，无人能覆盖他人。**

```ts
export class HealthBoard {
  private readonly entries: Record<string, Health> = {}
  private readonly claimed = new Set<string>()

  claim(name: string, initial?: Health): HealthEntry {
    if (this.claimed.has(name)) throw new Error(`The health entry ${name} is reported by another part`)
    this.claimed.add(name)
    ...
  }

  get all(): Readonly<Record<string, Health>> { return this.entries }
}
```

出处：`proto:src/infra/health.ts`。

## 2. 采用什么方案

### 2.1 句柄式认领

```ts
export interface HealthEntry {
  get(): Health | undefined
  set(health: Health): void
  /** 从注册表注销（如 Source kind 被卸载）；此后 set 变成 no-op */
  release(): void
}
```

出处：`proto:src/infra/health.ts#L4-L9`。

**三个方法**：

| 方法 | 作用 |
|---|---|
| `get` | 读当前健康 |
| `set` | 写健康 |
| `release` | 注销（之后 `set` 无效） |

**为什么用句柄而非直接 `set(name, health)`**：

```ts
// 危险：任何人能改任何健康项
board.set('worker', { state: 'ready' })   // ← 谁都能覆盖

// 安全：只有认领者持有句柄
const entry = board.claim('worker')
entry.set({ state: 'ready' })             // ← 只有持有者能改
```

句柄是能力（capability）的载体。没拿到句柄就改不了。

### 2.2 重复认领直接抛错

```ts
if (this.claimed.has(name)) throw new Error(`The health entry ${name} is reported by another part`)
```

**为什么抛错而非静默覆盖**：两个模块报同一个健康项会互相覆盖，无法判断是谁的问题。启动时抛错能让问题**立即暴露**，而不是运行时出现诡异的健康状态。

### 2.3 `release` 后 `set` 变 no-op

```ts
release: () => {
  if (!held) return
  held = false
  this.claimed.delete(name)
  delete this.entries[name]
}
```

配合 `set` 内的 `if (held)` 检查。

**为什么需要**：Source kind 可能被卸载。卸载后若有残留异步回调调 `set`，不应重新创建该健康项（否则会「幽灵复活」）。

### 2.4 健康项清单（谁认领什么）

| 健康项名 | 认领者 | 上报内容 |
|---|---|---|
| `runtime` | Runtime | 启动/停止状态、pass 失败 |
| `evals` | Runtime（每次 pass 后） | 未解决的 unavailable Decision |
| `models` | Sessions | 模型可用性 |
| `assessment` / `launch` / `delivery` / `relay` / `notice` / `reply` | Effects（每个 kind 一个） | 该 kind 连续失败 |
| `worker` | DshExecutor | worker 槽位/执行异常 |
| `<source kind>` 的项 | SourceRegistry | 该 Source 的错误 |
| `sync:<id>` | Settings | 策略同步状态 |

出处：`proto:docs/007-architecture.md` 的「健康项」表。

**`sync:` 前缀是保留名**：Source 注册时不能用这个前缀（`proto:docs/007-architecture.md#Sources`）。

## 3. 健康项的两个消费方

### 3.1 Overview 的问题清单

```ts
// 排除 Source 自己的、sync: 前缀的、evals（单独逐条列出）
...Object.entries(health).filter(([name, item]) =>
    item.state === 'error'
    && !sourceParts.has(name)
    && !name.startsWith('sync:')
    && name !== 'evals')
    .map(([name, item]) => ({ kind: 'runtime-error', name, detail: item.detail }))
```

出处：`proto:src/app/views/overview.ts#L56-L58`。

**分组消费**：不同来源的健康项在面板上归属不同区域。

### 3.2 `evals` 健康项的特殊逻辑

```ts
/** 最近一小时内存在未 dismiss 的 unavailable Eval，且无更新决策、无活跃 Eval 时，报 error */
export function evalsHealth(store: Store, now = Date.now()): Health {
  const since = new Date(now - 3_600_000).toISOString()
  const open = unjudged(store, since)
  if (!open.length) return { state: 'ready', detail: 'No unavailable Eval in the last hour' }
  const latest = open[0]!.decision
  return { state: 'error', at: latest.at,
    detail: `${open.length} Eval(s) unavailable in the last hour without a later judgement; ...` }
}
```

出处：`proto:src/app/views/overview.ts#L26-L33`。

**为什么这是「派生健康项」**：它的值不来自某个模块的上报，而是**从数据查询算出**。每次 pass 后重新计算。

**为什么需要它**：`unavailable` 是「评估没完成」，如果无人处理，系统就卡在「该判的没判」。这是一个跨工单的聚合问题，用健康项表达最合适。

## 4. 为什么这样设计

### 4.1 为什么集中注册而非各模块自己暴露

如果每个模块自己暴露健康：

- 面板要遍历所有模块（耦合）
- 无法保证「同一问题不重复」
- 无法统一 `release` 语义

集中后：面板只读一个 `board.all`。

### 4.2 为什么用抛错而非覆盖

见 2.2。核心：**启动期暴露配置错误，而不是运行期产生诡异状态**。

### 4.3 为什么 `evals` 要独立算

`evals` 不是某个模块的运行时状态，而是「跨工单的业务积压」。它需要查询 Store 聚合，不能靠模块上报。

## 5. 有何好处

| 好处 | 体现 |
|---|---|
| 无覆盖 | 句柄 + 认领，单写者保证 |
| 错误早暴露 | 重复认领启动即抛错 |
| 可注销 | `release` 防幽灵复活 |
| 统一读取 | 面板读 `all` 一处 |
| 可分组 | 按名前缀/清单分组展示 |

## 6. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| `HealthBoard` | 有 `perfWatchdog`（仅性能） | **新增** 通用健康项注册表 |
| 句柄式认领 | 无 | **新增** |
| `evals` 派生健康 | 无 | **新增** |
| 排除规则 | 无 | **新增** |
| 面板消费 | 无 | **新增**（32 篇的问题清单） |

**Yuna 已有可复用**：project_memory 记录 `perfWatchdogCore.ts` 已有性能看门狗。新的 HealthBoard 应作为**更通用的层**，perfWatchdog 可作为其中一个健康项认领者。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 上报方式 | 句柄认领 | 直接按名写 | 能力约束，防覆盖 |
| 重复认领 | 抛错 | 静默覆盖 | 启动期暴露错误 |
| 注销后行为 | no-op | 报错或复活 | 防幽灵健康项 |
| 聚合健康 | 从数据算 | 模块上报 | 跨工单积压无法单模块上报 |
