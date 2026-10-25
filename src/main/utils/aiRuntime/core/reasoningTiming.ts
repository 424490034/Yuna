// info 推理时序元数据 - 在流消费过程中追踪 reasoning 开始/结束时间
// info 解决：reasoning 段缺少时序元数据（开始时间、结束时间、持续时间）
// info
// info 设计要点：
// info   - 包装异步迭代器，透传所有 chunk 不修改内容
// info   - 检测第一个 reasoning/thinking chunk 记录开始时间
// info   - 检测 reasoning 结束（reasoning-end 或切换到 text-delta/done）记录结束时间
// info   - 通过返回的 metadata 对象暴露时序信息，供下游持久化/UI 使用
// info   - 与 PersistenceListener 的语义时间追踪互补（本模块为流中间件，PersistenceListener 为监听器）

// info 推理时序元数据
export interface ReasoningTimingMetadata {
  // info 推理开始时间戳（epoch ms）
  reasoningStartedAt?: number;
  // info 推理结束时间戳（epoch ms）
  reasoningEndedAt?: number;
  // info 推理持续毫秒数
  reasoningDurationMs?: number;
}

// info 带时序追踪的流包装结果
export interface ReasoningTimedStream<T> {
  // info 包装后的流（透传所有 chunk）
  stream: AsyncIterable<T>;
  // info 时序元数据（流处理过程中持续更新，流结束后可读取最终值）
  metadata: ReasoningTimingMetadata;
}

// info 判断 chunk 是否为推理开始信号
function isReasoningStart(type: string): boolean {
  return type === 'reasoning-start';
}

// info 判断 chunk 是否为推理内容（delta/think）
function isReasoningDelta(type: string): boolean {
  return type === 'reasoning-delta' || type === 'think';
}

// info 判断 chunk 是否为推理显式结束信号
function isReasoningEnd(type: string): boolean {
  return type === 'reasoning-end';
}

// info 判断 chunk 是否暗示推理结束（切换到文本或完成）
function isReasoningImplicitEnd(type: string): boolean {
  return type === 'text-delta' || type === 'done' || type === 'finish';
}

// info 包装异步迭代器，在流消费过程中追踪推理时序元数据
// info 透传所有 chunk 不修改内容，时序信息写入返回的 metadata 对象
export function withReasoningTimingMetadata<T extends { type: string }>(
  source: AsyncIterable<T>,
): ReasoningTimedStream<T> {
  // info 复用逐事件追踪器，保证与监听器路径同一判据
  const tracker = createReasoningTimingTracker();

  // info 包装为 async generator
  async function* wrapped(): AsyncIterable<T> {
    for await (const chunk of source) {
      tracker.observe(chunk.type);
      yield chunk;
    }
    // info 流结束时若推理仍未关闭，用当前时间兜底
    tracker.finalize();
  }

  return {
    stream: wrapped(),
    metadata: tracker.metadata,
  };
}

// info 结束推理计时并计算持续时长
function finalizeReasoning(metadata: ReasoningTimingMetadata, now: number = Date.now()): void {
  if (metadata.reasoningStartedAt === undefined) return;

  metadata.reasoningEndedAt = now;
  metadata.reasoningDurationMs =
    metadata.reasoningEndedAt - metadata.reasoningStartedAt;
}

// info 逐事件推理时序追踪器（供监听器/执行器在逐 chunk 路径复用同一判据）
export interface ReasoningTimingTracker {
  // info 当前时序元数据（实时更新）
  readonly metadata: ReasoningTimingMetadata;
  // info 观察一个流事件类型
  observe(type: string, now?: number): void;
  // info 强制结束计时（幂等）
  finalize(now?: number): void;
  // info 重置（新一轮/重试复用）
  reset(): void;
}

// info 创建时序追踪器
export function createReasoningTimingTracker(): ReasoningTimingTracker {
  const metadata: ReasoningTimingMetadata = {};
  return {
    metadata,
    observe(type: string, now: number = Date.now()): void {
      if (
        (isReasoningStart(type) || isReasoningDelta(type)) &&
        metadata.reasoningStartedAt === undefined
      ) {
        metadata.reasoningStartedAt = now;
      }
      if (
        (isReasoningEnd(type) || isReasoningImplicitEnd(type)) &&
        metadata.reasoningStartedAt !== undefined &&
        metadata.reasoningEndedAt === undefined
      ) {
        finalizeReasoning(metadata, now);
      }
    },
    finalize(now: number = Date.now()): void {
      if (metadata.reasoningEndedAt === undefined) {
        finalizeReasoning(metadata, now);
      }
    },
    reset(): void {
      delete metadata.reasoningStartedAt;
      delete metadata.reasoningEndedAt;
      delete metadata.reasoningDurationMs;
    },
  };
}

// info 从未知对象中安全提取推理时序元数据
// info 支持从 ReasoningTimingMetadata 对象、chunk providerMetadata 等结构提取
export function extractReasoningTiming(
  metadata: unknown,
): ReasoningTimingMetadata | undefined {
  if (!isRecord(metadata)) return undefined;

  // info 从嵌套的 timing 字段提取（兼容 chunk providerMetadata.timing 结构）
  const nestedTiming = metadata.timing;
  const source = isRecord(nestedTiming) ? nestedTiming : metadata;

  const startedAt = source.reasoningStartedAt;
  const endedAt = source.reasoningEndedAt;
  const durationMs = source.reasoningDurationMs;

  // info 无任何有效字段时返回 undefined
  if (
    !isFiniteNumber(startedAt) &&
    !isFiniteNumber(endedAt) &&
    !isFiniteNumber(durationMs)
  ) {
    return undefined;
  }

  const result: ReasoningTimingMetadata = {};
  if (isFiniteNumber(startedAt)) result.reasoningStartedAt = startedAt;
  if (isFiniteNumber(endedAt)) result.reasoningEndedAt = endedAt;
  if (isFiniteNumber(durationMs)) result.reasoningDurationMs = durationMs;

  return result;
}

// info 判断值是否为普通对象（非数组、非 null）
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 判断值是否为有限数字
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
