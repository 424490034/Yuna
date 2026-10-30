# IDE 策略钩子系统设计稿（Phase 1+2）

> 状态：设计稿（待评审，未实现）
> 范围：Phase 1 观测事件总线 + Phase 2 五个决策钩子挂载点
> 明确不含：第三方扩展运行时、动态代码加载、热路径挂点（属 Phase 3 及禁区）
> 修订：2026-10-27

---

## 1. 背景与动机

当前 IDE 主进程内多处关键行为由硬编码启发式决定，策略与机制耦合：

| 硬编码点 | 位置 | 现值 |
|---|---|---|
| 缓存预热续接概率/成本下限 | `cacheWarmerCore.ts` | 0.15 / $0.05 |
| auto-thinking 分类失败兜底 | `autoThinkingCore.ts` | high（高预算） |
| 断流可重试正则分类 | `streamErrorHandler.ts` | 固定正则表 |
| 通用续跑原因与轮数上限 | `chatContinuationCore.ts` | 固定 reasons + 上限 |
| 压缩触发阈值 | `yunaCompactionTriggers.ts` | token 阈值 |

问题：每次调整策略都要改动核心逻辑文件并回归大范围用例；缺少统一的可观测面，排障（如本次断流取证、缓存 0 命中定位）依赖人工翻 wire dump 与日志。

目标：引入一个**类型化策略事件总线**，将「机制」与「策略」解耦——

- **Phase 1**：全链路观测事件（只读、fire-and-forget），排障从人肉取证变成事件流；
- **Phase 2**：五个 off-热路径的决策钩子（可覆盖默认决策，2s 超时竞速降级），策略迭代从「改代码发版」变成「换策略模块/配置」。

非目标（本次不做）：

1. 不加载任何用户/第三方代码（决策覆盖仅来自第一方策略模块与声明式配置）；
2. 不在流式热路径（delta 解析、工具分发内环、SSE 处理）挂任何钩子；
3. 不新增设置 UI（Phase 1+2 无终端用户可配项，属 Phase 3）；
4. 不改造 renderer 侧（总线仅存在于 main 进程）。

---

## 2. 总体架构

```
┌───────────────────────────────────────────────────────────┐
│                    main / aiRuntime 机制层                 │
│  ideChatService / cacheWarmerCore / streamErrorHandler …  │
│                          │ 发射事件                         │
│                          ▼                                 │
│              strategyEventBus（类型化总线）                 │
│   emit(event)  ── fire-and-forget（Phase 1 观测）           │
│   dispatch(event, {timeoutMs, fallback})                   │
│        └─ await 竞速：订阅者结果 vs 超时 vs 抛错 → fallback │
│                          ▲                                 │
│                          │ 订阅                             │
│   ┌──────────────────────┴───────────────────────────┐    │
│   │ 第一方策略策略模块（编译期注册，Phase 2 决策覆盖）  │    │
│   │  + 遥测采集器（Phase 1 唯一内置消费者，可选启用）    │    │
│   └──────────────────────────────────────────────────┘    │
└───────────────────────────────────────────────────────────┘
```

设计原则（从 omp 事件契约形状移植，用 TS 类型强化）：

1. **零默认消费者**：总线上没有任何订阅者时，行为与现状 bit-identical；
2. **失败即降级**：任何订阅者抛错/超时/返回非法形状 → 丢弃该订阅者结果，继续走默认决策；
3. **off 热路径**：允许 await 钩子的位置仅限轮前、轮末收口、错误分支、压缩判定；
4. **类型化契约**：事件 payload 与返回值全部走 interface，禁止 any。

---

## 3. 事件契约与总线 API

### 3.1 事件形状

```ts
// strategy-events/sharedEvents.ts

/** 决策事件：带返回值，允许订阅者覆盖默认决策 */
export interface StrategyDecisionEvent<
  TType extends string,
  TData,
  TResult,
> {
  /** 事件类型判别 */
  type: TType;
  /** 机制层产生的默认决策（订阅者可原样返回以「不干预」） */
  data: TData;
  /** 调用上下文 */
  context: StrategyEventContext;
}

/** 观测事件：无返回值 */
export interface StrategyObserveEvent<TType extends string, TData> {
  type: TType;
  data: TData;
  context: StrategyEventContext;
}

/** 公共上下文 */
export interface StrategyEventContext {
  /** 会话标识 */
  sessionId?: string;
  /** 线程标识 */
  threadId?: string;
  /** 发射时间戳（epoch ms） */
  ts: number;
}
```

### 3.2 总线 API（`strategy-events/strategyEventBus.ts`）

```ts
/** 订阅选项 */
export interface StrategySubscribeOptions {
  /** 订阅者标识（日志/去重） */
  source: string;
  /** 优先级，越大越先执行；缺省 0 */
  priority?: number;
}

/** 订阅决策事件：handler 返回覆盖决策，或返回 data 原样表示不干预 */
export function subscribeDecision<T extends StrategyDecisionEvent<string, unknown, unknown>>(
  type: T['type'],
  handler: (event: T) => Promise<T['data'] | null | undefined> | T['data'] | null | undefined,
  options: StrategySubscribeOptions,
): () => void;

/** 订阅观测事件：返回值被忽略，抛错被吞 */
export function subscribeObserve<T extends StrategyObserveEvent<string, unknown>>(
  type: T['type'],
  handler: (event: T) => Promise<void> | void,
  options: StrategySubscribeOptions,
): () => void;

/**
 * 派发决策事件（竞速语义）
 * - 依 priority 从高到低依次调用（串行，与 omp 一致：避免并发写同一决策）
 * - 单个 handler await 上限 timeoutMs（默认 2000）
 * - 超时/抛错/返回 null|undefined → 视为「不干预」，继续下一个 handler
 * - 全部 handler 不干预 → 返回 fallback（机制层默认决策）
 * - 无任何订阅者 → 立即返回 fallback（零开销快路径）
 */
export function dispatchDecision<T>(
  type: string,
  data: T,
  context: Omit<StrategyEventContext, 'ts'>,
  options?: { timeoutMs?: number },
): Promise<T>;

/** 派发观测事件（fire-and-forget，不 await、吞错） */
export function emitObserve(
  type: string,
  data: unknown,
  context: Omit<StrategyEventContext, 'ts'>,
): void;

/** 仅测试用：清空全部订阅 */
export function resetStrategyBusForTest(): void;
```

关键语义与 omp 对齐点：

| 语义 | omp 对应 | 本设计 |
|---|---|---|
| 事件携带「默认决策 + 覆盖」 | `CacheWarmingDecisionEvent.data: CacheWarmingState` | `data` 字段即默认决策 |
| 订阅者返回 null = 不干预 | handler `?? event.data` 习惯用法 | 返回 null/undefined/data 三者等价于不干预 |
| 超时竞速 | `CacheWarmingDecisionTimeoutMs = 2000` | 全局默认 2000ms，`dispatchDecision` 可 per-call 覆盖 |
| 吞错降级 | dispatch 层 try/catch | 同左，日志降为 DEBUG 级 |

---

## 4. Phase 1：观测事件清单（B 级）

全部走 `emitObserve`（fire-and-forget、零 await），发射点为薄调用（每处 3~8 行）。

| 事件类型 | payload | 发射点 | 语义 |
|---|---|---|---|
| `turn_started` | `{ messageId, model, provider }` | ideChatService 发送请求前 | 轮次开始 |
| `turn_finished` | `{ durationMs, usage, costUsd, finishReason }` | ideChatService 成功/失败收口 | 轮次结束（含成本） |
| `salvage_round` | `{ roundIndex, action, ageMs, maxBytes, error? }` | ideChatService 损坏工具事件 salvage 循环内 | 每次抢救轮 |
| `warm_schedule` / `warm_hit` / `warm_miss` / `warm_abort` | `{ phase: 'streaming'/'idle', promptTokens, costUsd, reason? }` | cacheWarmerCore 执行/放弃路径 | 预热调度与结果 |
| `error_classified` | `{ phase, action, retryable, truncated, transport, cont, reason }` | ideChatService 调用 classify* 之后 | 错误分类结果流 |
| `prefix_miss` | `{ fingerprint, cacheReadTokens, model, provider }` | ideXdevCore prefix-watch（已有日志处升级为事件） | 前缀命中观测 |
| `continuation_round` | `{ reasons, round, remainingMs }` | ideChatService 通用续跑循环每轮 | 续跑取证 |
| `difficulty_classified` | `{ raw, level, latencyMs, fallbackUsed }` | ideChatService auto-thinking 分类后 | 分类器判定流（含恒判 high 之类病态可观测） |
| `compaction_evaluated` | `{ tokenRatio, wouldTrigger, reasons }` | yunaCompactionTriggers 判定后 | 压缩触发评估流 |

内置消费者（Phase 1 仅一个，可选）：`telemetryCollector` — 将观测事件按现有 recordUsageEvent 同级的 DEBUG 通道落日志，供 wire dump 对照。默认不启用额外落盘。

---

## 5. Phase 2：决策钩子清单（A 级）

五个挂载点，全部 off-热路径；机制层先算出默认决策，再 `dispatchDecision`，用返回值覆盖。

### A1 缓存预热决策

- 事件类型：`cache_warming_decision`
- 挂载文件：`cacheWarmerCore.ts` — `getMode()` 入口（ideChatService 轮末收口调用前）
- `data`（默认决策）：`{ mode: 'off' | 'on' | 'auto', shouldWarm: boolean, reason: string }`
  - 默认由现有配置态 + auto 概率闸 + idle/streaming 双相位 + TTL 跟随计算得出
- 订阅者可覆盖：`shouldWarm`（端点黑名单、学习型概率、成本预算）
- 超时：2000ms；降级 → 默认决策
- 收益：omp `cache_warming_decision` 原位对齐；学习型续接概率/端点冷却策略可独立迭代

### A2 auto-thinking 分类决策

- 事件类型：`difficulty_classified_decision`
- 挂载文件：`ideChatService.ts` — 分类完成 → `difficultyToLevel` 映射前
- `data`（默认决策）：`{ level: 'auto' | 'high' | 'minimal', raw: string, fallbackUsed: boolean }`
- 订阅者可覆盖：`level`（企业可禁自动降档；审计场景强制 high）
- 超时：2000ms（追加在既有 15s 分类预算之外，失败不加重试）
- 收益：判定审计流 + 档位策略独立于分类算法演进

### A3 轮末通用续跑决策

- 事件类型：`continuation_decision`
- 挂载文件：`ideChatService.ts` — 通用续跑循环判定点（`continuationBudgetRemaining` 检查处）
- `data`（默认决策）：`{ shouldContinue: boolean, reasons, round, remainingMs }`
  - reasons = `stream-drop | unexpected-stop | malformed-call | salvage-rounds` 并集
- 订阅者可覆盖：`shouldContinue`（合规环境可否决无人值守自动续发）
- 超时：2000ms；降级 → 默认决策（不改变现有续写行为）
- 收益：合规否决点；续跑原因组合策略可调

### A4 错误分类决策

- 事件类型：`error_classification_decision`
- 挂载文件：`ideChatService.ts` — 调用 `classifyStreamDrop` / `classifyCallFailure` 之后、执行动作之前
- `data`（默认决策）：`{ action: 'abort' | 'continue' | 'drop-tool', retryable: boolean, truncated: boolean }`
- 订阅者可覆盖：`action`（灰度环境可强制 continue 采集证据；审计环境可强制 abort）
- 超时：2000ms（错误路径本已处于用户等待中，2s 可接受）
- 注意：`error_classified` 观测事件仍独立发射，决策事件与观测解耦

### A5 压缩触发决策

- 事件类型：`compaction_decision`
- 挂载文件：`yunaCompactionTriggers.ts` — 阈值判定产出后
- `data`（默认决策）：`{ shouldCompact: boolean, tokenRatio, reasons }`
- 订阅者可覆盖：`shouldCompact`（按会话价值/预算决定压不压）
- 超时：2000ms；降级 → 默认阈值判定

---

## 6. 安全边界

| 边界 | 措施 |
|---|---|
| 无动态代码 | Phase 1+2 订阅者仅编译期注册的第一方模块；总线不导出给 renderer |
| 决策污染 | 全部 handler 结果经运行时形状校验（typeof/object 检查），非法形状视为不干预 |
| 故障隔离 | 每个 handler 独立 try/catch + 超时；单点故障不影响轮次 |
| 可观测 | 每次覆盖发生时打一条 INFO 日志：`策略覆盖：<type> via <source>：默认 → 覆盖值` |
| 审批 | Phase 1+2 无需审批（无外部代码、无可配 UI）；Phase 3 引入外部加载时复用 `.yuna/hooks.json` 首执审批门 |

---

## 7. 性能边界

1. **禁止挂点的文件（热路径黑名单）**：SSE/stream 解析、delta 处理、工具调用内环、`buildMessagesForProvider` 主体、`executeProviderCallCore` 成功路径；
2. `dispatchDecision` 无订阅者快路径开销 ≤ 一次 Map 查找 + Promise resolve（微秒级）；
3. `emitObserve` 不返回 Promise、不 await、不阻塞发射方；
4. 五个 A 级点各自最坏额外延迟 = 2000ms ×（订阅者数），设计约定每事件订阅者 ≤ 2。

---

## 8. 代码落位

```
src/main/utils/aiRuntime/core/strategy-events/
├── sharedEvents.ts            # 契约类型（3.1）
├── strategyEventBus.ts        # 总线实现（3.2）
├── eventTypes.ts              # 各事件 type 常量与 payload 类型（4/5 章清单）
└── __tests__/
    ├── strategyEventBus.test.ts    # 总线语义：竞速/超时/吞错/优先级/无订阅者
    └── decisionHooks.test.ts       # 五个决策点默认=现状回归 + 覆盖路径 + 降级路径
```

机制层挂载改动（每处薄接线）：

| 文件 | 改动 |
|---|---|
| `ideChatService.ts` | A2/A3/A4 dispatch + B 级 7 个 emit（turn/salvage/continuation/difficulty/error） |
| `cacheWarmerCore.ts` | A1 dispatch + warm_* 4 个 emit |
| `yunaCompactionTriggers.ts` | A5 dispatch + compaction_evaluated emit |
| `ideXdevCore.ts` | prefix_miss emit |

---

## 9. 落地顺序

1. **步骤一**：总线 + 契约类型 + 总线单测（不接任何机制层，风险为零）；
2. **步骤二**：Phase 1 观测事件全量接线 + 回归（验证 bit-identical：无订阅者时行为不变）；
3. **步骤三**：A1→A5 逐点接决策钩子，每点独立提交 + 该点回归用例（默认路径 = 现状用例重跑全绿）；
4. **步骤四**：INFO 覆盖日志 + 内置 telemetryCollector（可选）。

---

## 10. 验收标准

- [ ] `pnpm run lint` / `typecheck`（main）0 错误
- [ ] 总线单测覆盖：竞速、超时降级、抛错降级、非法形状降级、优先级序、无订阅者快路径
- [ ] 五个决策点各含三类用例：默认路径 bit-identical（重跑既有相关用例）、覆盖路径生效、降级路径回退默认
- [ ] Phase 1 观测事件：既有用例全绿（无行为变化）+ 每个事件至少一条发射断言
- [ ] 热路径黑名单文件 grep 无 `strategy-events` import
- [ ] 本次四问题修复的既有验收项（lint/typecheck/相关 jest）不回退

---

## 11. Phase 3 展望（不在本次范围）

- 声明式策略配置面（settings 域 + 设置 UI：端点预热黑名单、禁自动降档、禁自动续发等）
- 工作区 `.yuna/hooks.json` 审批门接入外部策略
- 第三方扩展加载运行时（动态 import + 审批 + 生命周期），届时事件契约即为公开 API，需版本化承诺
