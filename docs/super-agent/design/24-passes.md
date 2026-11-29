# 24 Passes 调度与批处理

> 覆盖 solution.md：8.3 批处理合并
> 原型依据：`proto:src/app/passes.ts`（全文 68 行）

## 1. 采用什么设计

**一个 2 秒心跳的「pass」循环：先推进 Effects，再让 Engine 评估到期项；并发调用自动合并为一次后续 pass。**

```
setInterval(2000)
    │
    ▼
 request() ──> pump()
                 │
                 ├─ 已有 pump 在跑？
                 │    是 → 登记一次「再来一轮」（pumpAgain）
                 │    否 → 执行 pumpOnce()
                 │
                 └─ pumpOnce():
                       1. effects.kick()        ← 推进到期副作用
                       2. engine.evaluateDue()  ← 评估到期 Trigger 批次
```

出处：`proto:src/app/passes.ts#L28`、`#L56-L68`。

## 2. 采用什么方案

### 2.1 合并并发调用（coalescing）

```ts
async pump(): Promise<void> {
  if (!this.host.configured() || this.host.closing()) return
  if (!this.pumping) return this.pumping = this.pumpOnce().finally(() => { this.pumping = undefined })
  const next = () => { this.pumpAgain = undefined; return this.pump() }
  return this.pumpAgain ??= this.pumping.then(next, next)
}
```

出处：`proto:src/app/passes.ts#L56-L62`。

**两种状态**：

| 状态 | 含义 |
|---|---|
| `pumping` | 当前有一轮在跑 |
| `pumpAgain` | 已登记「跑完再来一轮」 |

**关键**：`pumpAgain ??= ...` —— 多次并发请求只登记**一次**后续轮，不排队 N 轮。

**为什么**：如果 10 个 Trigger 在 1 秒内到达，各触发一次 request，不应该跑 10 轮 pass。合并后：1 轮处理当前积压 + 1 轮处理期间新增的。

### 2.2 触发来源（三类）

| 来源 | 触发方式 |
|---|---|
| 定时 | `setInterval(2000)` |
| Trigger 到达 | `receive()` 返回 `stored` 时调 `request()` |
| 状态变化 | Source / 工具 / Settings / HTTP 路由主动调 `request()` |

出处：`proto:src/app/passes.ts#L17-L20`（类注释）、`#L34-L39`。

### 2.3 健康上报

```ts
request(): void {
  const { health } = this.host
  this.pump().then(() => {
    if (health.get()?.state !== 'error' || this.host.lifetime.aborted) return
    health.set({ state: 'ready', detail: 'Orchestrator is ready', at: now() })
  }, (error: unknown) => {
    health.set({ state: 'error', detail: `A pass failed: ${String(error)}`, at: now() })
  })
}
```

出处：`proto:src/app/passes.ts#L40-L46`。

**行为**：

- 失败 → 健康项设 error
- 后续成功 → 恢复 ready（只要之前是 error）
- 已 aborted → 不再改健康项

### 2.4 前置门：未配置 / 正在关闭时不跑

```ts
// 原型注释原文
// Do not assess, dispatch, or send while waiting for setup;
// queued work waits for the restart that completes setup.
if (!this.host.configured() || this.host.closing()) return
```

出处：`proto:src/app/passes.ts#L57-L58`。

**为什么**：setup 未完成时，环境变量、命令 shim 都未就绪。此时派发会失败并污染状态。让排队的工作等 setup 完成后的重启。

### 2.5 `idle()`：等待完全空闲

```ts
async idle(): Promise<void> {
  for (;;) {
    await Promise.allSettled([this.pumping, this.pumpAgain])
    await this.host.effects.idle()
    if (!this.pumping && !this.pumpAgain) return
  }
}
```

出处：`proto:src/app/passes.ts#L48-L54`。

**用途**：测试与优雅关停时，等待所有进行中的 pass 与 effect 都结束。

**循环而不是单次等待的原因**：等待期间可能有新的 pass 被登记，必须再次检查。

### 2.6 暂停时的行为

```ts
private async pumpOnce(): Promise<void> {
  this.host.effects.kick()
  if (this.host.closing()) return
  // 处理暂停时，Engine 只把暂停记录到活跃 Eval 上，使其不过期
  this.host.engine.evaluateDue()
}
```

出处：`proto:src/app/passes.ts#L63-L68`。

**暂停不是「不跑 pass」**，而是：
- Effects 的各类 handler 自己 `limit: () => 0`（暂停时返回 0，不执行）
- `evaluateDue` 内部判断暂停，只更新 deadline 不评估

即：**暂停的粒度在 effect 与 engine 内部，不在 pass 层**。

## 3. 批处理合并是怎么发生的

solution.md 8.3 描述的「上一轮推理期间到达的 Trigger 自动积压，下一轮一次性注入」，在原型中的落点是：

```
时间线：
t0   Trigger A 到达 → request() → pump 开始 → 生成候选卡 A（steer 进 Main Session）
t1   Trigger B 到达 → request() → 发现 pumping 中 → 登记 pumpAgain
t2   Trigger C 到达 → request() → 已有 pumpAgain → 不重复登记
t3   Main Session 处理完 A（一轮模型调用）
t4   pump 完成 → pumpAgain 触发 → 新的一轮
     → 此时 B 与 C 都在「待评估」列表中
     → 生成候选卡 B 与 C（可合并为一次 steer）
```

**关键机制**：

| 机制 | 位置 | 作用 |
|---|---|---|
| `pumpAgain` 去重 | passes.ts | 期间多次请求只跑一轮后续 |
| `evaluateDue` 批次 | engine/evals.ts | 同一 Thread 的多个 Trigger 合并为一个 Eval |
| steer 合并 | Sessions / inbox | 多个候选在一次 steer 中进 Main Session |

**与文章实测的对应**（文章 7.2 节）：

> 平均 batch 大小从 1.0 升至 2.8，而单次请求耗时仅从 2.5 秒增至 3.9 秒……单个决定分摊的推理时间从 6.4 秒降至 1.6 秒

即：批处理大小增加，单次耗时增长慢于批处理大小，因此**分摊成本下降**。

## 4. 为什么这样设计

### 4.1 为什么是 2 秒而非 100ms

太频繁：

- 大量空跑（没有到期项）
- 与「批处理」目标相反（间隔太短来不及积累）

太稀疏：

- 交互延迟明显（用户发消息后要等很久才有反应）

2 秒是「人感知不到明显延迟」与「能积累一批」的平衡点。

**注意**：这不是模型调用间隔，而是**检查间隔**。Trigger 到达会立即 `request()` 触发，不必等 2 秒。

### 4.2 为什么要合并并发请求

如果不合并：

```
100 个 Trigger 在 200ms 内到达
→ 100 次 request()
→ 100 次 pump
→ 每次都扫一遍 Effects + 到期项
→ 大量重复工作
```

合并后：最多 2 轮（当前 + 后续）。

### 4.3 为什么暂停的粒度在内部而非外层

如果 pass 层判断暂停后直接 `return`：

- 已在进行中的 effect 不会被处理
- Eval 的 deadline 不会顺延（导致暂停后集中过期）

把粒度下推到 effect 与 engine 后，每类副作用可以有自己的暂停语义（如「reply 暂停但 notice 不暂停」）。

### 4.4 为什么要在 setup 未完成时停跑

setup 未完成意味着：命令 shim 未写、环境变量未注册、账号未验证。此时：

- 派发 Executor 会失败
- 发送消息会失败
- 评估可能拿到不完整上下文

原型选择：**排队等待**，而不是失败重试。setup 完成后由重启触发。

## 5. 有何好处

| 好处 | 体现 |
|---|---|
| 无空跑堆积 | 并发请求合并 |
| 低延迟 | Trigger 到达立即触发，不等心跳 |
| 批处理 | 期间积累的 Trigger 合并处理 |
| 健康可观测 | pass 失败上报 |
| 暂停语义细 | 各类副作用独立控制 |
| 启动安全 | setup 未完成不派发 |

## 6. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| 2 秒 pass 心跳 | `IdeSchedulerService` 30 秒 tick | **改造**：新建 superagent passes（2s），与 scheduler 并存 |
| 并发合并（pumpAgain） | 无 | **新增** |
| 健康上报 | 有 `perfWatchdog` | **新增** pass 健康项 |
| idle 等待 | 无 | **新增**，用于测试与关停 |
| setup 门 | 无 | **新增** |

**Yuna 需要注意**：`IdeSchedulerService` 是 30 秒 tick，用于用户配置的定时任务（cron）。新的 passes 是 2 秒 tick，用于系统内部推进。**两者职责完全不同，必须分开**，不要复用同一个定时器。

**实现建议**：passes 的定时器在 Runtime 启动时创建、关闭时清理，与 scheduler 生命周期独立。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 心跳间隔 | 2 秒 | 100ms / 30 秒 | 平衡延迟与批处理 |
| 并发请求 | 合并为一次后续 | 全部排队 | 避免重复扫 |
| 暂停实现 | 下推到 effect/engine | pass 层 return | 各类副作用语义不同 |
| setup 未完成 | 排队等待 | 失败重试 | 重试只会重复失败 |
| 定时器 | 独立于 scheduler | 复用 scheduler | 职责不同，周期不同 |
