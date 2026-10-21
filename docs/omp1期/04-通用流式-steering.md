# 04 — WS-C：通用流式 steering（设计）

> 任务明细见 [01-工作量总表](./01-工作量总表.md#ws-c-通用流式-steering8-任务--65-人日)。

## 1. 目标

让用户在**模型正在流式生成文本期间**输入的指令，能立刻作用于当前轮：中止当次生成、保留已产出内容、把 steer 作为用户消息入历史，下一步立即被模型消费。

## 2. 现状锚点

| 位置 | 现状 | 缺口 |
|---|---|---|
| `ide/chat/steeringInterruptCore.ts` | 工具执行期竞速让位：steer 到达时只读工具让位（结果以标记文本返回），写工具等自然完成，下一 step 注入 | 只覆盖**工具边界**，不覆盖**文本流式期** |
| `ideChatService.ts`（step 循环） | `withSteer` 变量在 step 边界注入 steer 消息 | 注入时机固定在 step 边界 |
| `core/stream/context/*`（`dispatch.steer.test.ts`、`edgeSteerContinuation.ts`） | 已有 steer 相关调度与续跑概念 | 语义分散、未统一建模 |

## 3. 设计

### 3.1 统一 steer 队列（C1）

```ts
// info steer 批次：一次用户输入可携带多条消息
export interface SteerBatch {
  // info 批次唯一标识
  id: string;
  // info 消息内容
  messages: SteerMessage[];
  // info 入队时刻
  queuedAt: number;
  // info 注入来源
  source: 'tool-boundary' | 'stream-phase' | 'idle';
}

// info steer 队列：保证顺序与不丢失
export interface SteerQueue {
  // info 入队
  enqueue(batch: SteerBatch): void;
  // info 取出待注入批次（保持入队顺序）
  take(): SteerBatch | undefined;
  // info 标记批次已被模型消费
  accept(id: string): void;
  // info 标记批次本轮无法注入，转下一轮
  defer(id: string): void;
}
```

**顺序保证规则**（核心不变量）：
1. 队列**先进先出**；同一轮内注入顺序 = 入队顺序
2. 一旦某批次被 `defer`，其后到达的批次**不得**在同一轮注入（否则打乱用户消息顺序）
3. `accept` 后必须写入历史，否则下一轮模型看不到该指令

### 3.2 流式期检测（C2/C3）

- 流式生成期间注册 steer 监听：收到 steer → 置位「需中止」
- 中止当次生成时**保留已产出文本**，并标记该轮为「不完整」（后续摘要与展示需知道）
- 中止后立即把 steer 批次注入下一步的输入

### 3.3 与工具边界 steering 统一（C5）

- 现有 `raceToolExecuteWithSteer` 保留（工具让位机制有效），但改为**消费同一队列**
- 触发源标记区分：`tool-boundary` / `stream-phase` / `idle`
- 两者共用「注入 → 接受/延迟」链路，避免两套语义漂移

### 3.4 历史写入（C4）

steer 消息以用户角色入条目模型，并带**注入标记**（中途注入、非原始用户输入）：
- 渲染时不显示标记
- 摘要时保留「这是用户中途纠偏」的语义
- 与 WS-F 的条目模型对接：steer 是一种 `SteerEntry`

### 3.5 并发与冲突（C6）

| 场景 | 处置 |
|---|---|
| steer 与压缩同时发生 | 先按顺序处理 steer，再执行压缩裁剪；裁剪不得吞掉未消费的 steer |
| 多次 steer 连发 | 合并为一批注入（减少轮次抖动），保持消息内顺序 |
| steer 到达时正在提交工具结果 | 工具结果先落历史，steer 紧随其后 |
| 轮次被 abort | 未消费 steer 回队列（不丢） |

### 3.6 可观测（C7）

三类事件入 trace：`steer-injected` / `steer-deferred` / `steer-interrupted-generation`。

## 4. 关键决策

| 决策 | 选择 | 理由 |
|---|---|---|
| 中止当次生成 vs 等待自然结束 | 中止并保留已产出 | 长生成等待会让用户纠偏延迟数十秒 |
| 已产出文本是否丢弃 | 保留并标记不完整 | 丢弃会浪费已付 token 与上下文信息 |
| 是否做 provider 原生 steer | 否 | 该能力绑定特定厂商 WS 协议，本仓库无对应传输（见 01 排除项） |
| steer 与工具让位是否并存 | 并存，共用队列 | 两种时机都真实存在 |
| 历史中 steer 的角色 | 用户消息 + 注入标记 | 模型侧语义正确，展示侧不污染 |

## 5. 风险与应对

| 风险 | 应对 |
|---|---|
| 中止导致 provider 侧残留计费 | 中止走既有 abort 通道；记录中止时刻用于成本核对 |
| 中止造成 transcript 撕裂（assistant 消息不完整） | 标记 + 摘要阶段显式处理不完整轮次 |
| 队列与既有 `withSteer` 注入路径重复注入 | 统一到单一队列后删除旧路径（WS-F 接线时一并收口） |

## 6. 验收证据

1. 单元测试：FIFO、defer 后禁止同轮注入、accept 后入历史、流式期中止保留产出、abort 不丢批次、并发压缩场景
2. 端到端：流式生成中输入指令 → 当前轮中止 → 下一步首条消息为该指令 → 历史可见
3. 门禁：`npx jest src/main/utils/aiRuntime/ide/chat/streamingSteer` + `pnpm run typecheck`
