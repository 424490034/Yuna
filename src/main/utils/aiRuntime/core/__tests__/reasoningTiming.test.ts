// info 推理时序元数据测试
// info 验证 withReasoningTimingMetadata 流中间件的时序追踪与 chunk 透传
import {
  createReasoningTimingTracker,
  extractReasoningTiming,
  withReasoningTimingMetadata,
} from '../reasoningTiming';

// info 测试用 chunk 类型
type TestChunk = { type: string; id?: string; delta?: string; toolName?: string };

// info 从数组构造异步迭代器
function fromChunks(chunks: TestChunk[]): AsyncIterable<TestChunk> {
  return {
    [Symbol.asyncIterator]() {
      let i = 0;
      return {
        next(): Promise<IteratorResult<TestChunk>> {
          if (i < chunks.length) {
            return Promise.resolve({ value: chunks[i++], done: false });
          }
          return Promise.resolve({ value: undefined, done: true });
        },
      };
    },
  };
}

// info 消费流并收集所有 chunk
async function consume<T>(stream: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const c of stream) out.push(c);
  return out;
}

describe('withReasoningTimingMetadata', () => {
  // info 无推理 chunk 时 metadata 为空对象
  it('should leave metadata empty when stream has no reasoning chunks', async () => {
    const chunks: TestChunk[] = [
      { type: 'text-delta', delta: 'hello' },
      { type: 'done' },
    ];

    const { stream, metadata } = withReasoningTimingMetadata(fromChunks(chunks));
    await consume(stream);

    expect(metadata.reasoningStartedAt).toBeUndefined();
    expect(metadata.reasoningEndedAt).toBeUndefined();
    expect(metadata.reasoningDurationMs).toBeUndefined();
  });

  // info reasoning-start -> reasoning-end 时记录完整 timing
  it('should record timing for reasoning-start to reasoning-end', async () => {
    const chunks: TestChunk[] = [
      { type: 'reasoning-start', id: 'r1' },
      { type: 'reasoning-delta', id: 'r1', delta: 'thinking' },
      { type: 'reasoning-end', id: 'r1' },
      { type: 'text-delta', delta: 'answer' },
      { type: 'done' },
    ];

    const before = Date.now();
    const { stream, metadata } = withReasoningTimingMetadata(fromChunks(chunks));
    await consume(stream);
    const after = Date.now();

    expect(metadata.reasoningStartedAt).toBeGreaterThanOrEqual(before);
    expect(metadata.reasoningStartedAt).toBeLessThanOrEqual(after);
    expect(metadata.reasoningEndedAt).toBeGreaterThanOrEqual(
      metadata.reasoningStartedAt!,
    );
    expect(metadata.reasoningDurationMs).toBe(
      metadata.reasoningEndedAt! - metadata.reasoningStartedAt!,
    );
  });

  // info 无 reasoning-start 时首个 delta 作为开始
  it('should treat first reasoning-delta as start when no reasoning-start', async () => {
    const chunks: TestChunk[] = [
      { type: 'reasoning-delta', id: 'r1', delta: 'thinking' },
      { type: 'text-delta', delta: 'answer' },
      { type: 'done' },
    ];

    const { stream, metadata } = withReasoningTimingMetadata(fromChunks(chunks));
    await consume(stream);

    expect(metadata.reasoningStartedAt).toBeGreaterThan(0);
    // info 切换到 text-delta 时隐式结束
    expect(metadata.reasoningEndedAt).toBeGreaterThanOrEqual(
      metadata.reasoningStartedAt!,
    );
    expect(metadata.reasoningDurationMs).toBeGreaterThanOrEqual(0);
  });

  // info think chunk -> done 时记录 timing
  it('should record timing for think chunk ending at done', async () => {
    const chunks: TestChunk[] = [
      { type: 'think', delta: 'thought' },
      { type: 'think', delta: ' more' },
      { type: 'done' },
    ];

    const { stream, metadata } = withReasoningTimingMetadata(fromChunks(chunks));
    await consume(stream);

    expect(metadata.reasoningStartedAt).toBeGreaterThan(0);
    expect(metadata.reasoningEndedAt).toBeGreaterThanOrEqual(
      metadata.reasoningStartedAt!,
    );
    expect(metadata.reasoningDurationMs).toBe(
      metadata.reasoningEndedAt! - metadata.reasoningStartedAt!,
    );
  });

  // info 透传所有 chunk 不修改内容
  it('should pass through all chunks unchanged', async () => {
    const chunks: TestChunk[] = [
      { type: 'reasoning-start', id: 'r1' },
      { type: 'reasoning-delta', id: 'r1', delta: 'abc' },
      { type: 'reasoning-end', id: 'r1' },
      { type: 'text-delta', delta: 'def' },
      { type: 'tool-call', toolName: 'x' },
      { type: 'done' },
    ];

    const { stream } = withReasoningTimingMetadata(fromChunks(chunks));
    const out = await consume(stream);

    expect(out).toEqual(chunks);
  });

  // info 流结束兜底：无显式结束信号时用当前时间关闭
  it('should finalize timing at stream end when no end signal', async () => {
    const chunks: TestChunk[] = [
      { type: 'reasoning-start', id: 'r1' },
      { type: 'reasoning-delta', id: 'r1', delta: 'thinking' },
    ];

    const { stream, metadata } = withReasoningTimingMetadata(fromChunks(chunks));
    await consume(stream);

    expect(metadata.reasoningStartedAt).toBeGreaterThan(0);
    expect(metadata.reasoningEndedAt).toBeGreaterThanOrEqual(
      metadata.reasoningStartedAt!,
    );
    expect(metadata.reasoningDurationMs).toBeGreaterThanOrEqual(0);
  });

  // info 多段 reasoning 只记录第一次开始
  it('should only record first reasoning start across multiple segments', async () => {
    const chunks: TestChunk[] = [
      { type: 'reasoning-start', id: 'r1' },
      { type: 'reasoning-delta', id: 'r1', delta: 'first' },
      { type: 'reasoning-end', id: 'r1' },
      { type: 'text-delta', delta: 'middle' },
      { type: 'reasoning-start', id: 'r2' },
      { type: 'reasoning-delta', id: 'r2', delta: 'second' },
      { type: 'reasoning-end', id: 'r2' },
      { type: 'done' },
    ];

    const { stream, metadata } = withReasoningTimingMetadata(fromChunks(chunks));
    await consume(stream);

    // info 第一次开始被记录，第二次不覆盖
    expect(metadata.reasoningStartedAt).toBeGreaterThan(0);
    // info 结束时间在第一段结束时已确定，后续不更新
    expect(metadata.reasoningEndedAt).toBeGreaterThan(0);
    expect(metadata.reasoningDurationMs).toBe(
      metadata.reasoningEndedAt! - metadata.reasoningStartedAt!,
    );
  });

  // info metadata 在流过程中实时更新
  it('should update metadata progressively during stream consumption', async () => {
    const chunks: TestChunk[] = [
      { type: 'reasoning-start', id: 'r1' },
      { type: 'reasoning-end', id: 'r1' },
    ];

    const { stream, metadata } = withReasoningTimingMetadata(fromChunks(chunks));
    const iterator = stream[Symbol.asyncIterator]();

    // info 消费前 metadata 为空
    expect(metadata.reasoningStartedAt).toBeUndefined();

    await iterator.next();
    // info 消费 reasoning-start 后开始时间已记录
    expect(metadata.reasoningStartedAt).toBeGreaterThan(0);
    expect(metadata.reasoningEndedAt).toBeUndefined();

    await iterator.next();
    // info 消费 reasoning-end 后结束时间已记录
    expect(metadata.reasoningEndedAt).toBeGreaterThan(0);
    expect(metadata.reasoningDurationMs).toBeGreaterThanOrEqual(0);

    await iterator.next();
  });
});

describe('extractReasoningTiming', () => {
  // info 从扁平对象提取 timing
  it('should extract timing from flat metadata object', () => {
    const metadata = {
      reasoningStartedAt: 1000,
      reasoningEndedAt: 1500,
      reasoningDurationMs: 500,
    };

    const result = extractReasoningTiming(metadata);

    expect(result).toEqual({
      reasoningStartedAt: 1000,
      reasoningEndedAt: 1500,
      reasoningDurationMs: 500,
    });
  });

  // info 从嵌套 timing 字段提取
  it('should extract timing from nested timing field', () => {
    const metadata = {
      timing: {
        reasoningStartedAt: 2000,
        reasoningEndedAt: 2500,
      },
    };

    const result = extractReasoningTiming(metadata);

    expect(result).toEqual({
      reasoningStartedAt: 2000,
      reasoningEndedAt: 2500,
    });
  });

  // info 部分字段存在时只提取有效字段
  it('should extract only available fields', () => {
    const result = extractReasoningTiming({ reasoningStartedAt: 3000 });

    expect(result).toEqual({ reasoningStartedAt: 3000 });
  });

  // info 无效输入返回 undefined
  it('should return undefined for invalid inputs', () => {
    expect(extractReasoningTiming(undefined)).toBeUndefined();
    expect(extractReasoningTiming(null)).toBeUndefined();
    expect(extractReasoningTiming('string')).toBeUndefined();
    expect(extractReasoningTiming([])).toBeUndefined();
    expect(extractReasoningTiming({})).toBeUndefined();
    expect(extractReasoningTiming({ foo: 'bar' })).toBeUndefined();
  });

  // info 非有限数字字段被过滤
  it('should filter out non-finite number fields', () => {
    const result = extractReasoningTiming({
      reasoningStartedAt: NaN,
      reasoningEndedAt: Infinity,
      reasoningDurationMs: '500',
    });

    expect(result).toBeUndefined();
  });

  // info 从流包装器返回的 metadata 对象提取
  it('should extract timing from withReasoningTimingMetadata result', async () => {
    const chunks: TestChunk[] = [
      { type: 'reasoning-start', id: 'r1' },
      { type: 'reasoning-end', id: 'r1' },
    ];

    const { stream, metadata } = withReasoningTimingMetadata(fromChunks(chunks));
    await consume(stream);

    const extracted = extractReasoningTiming(metadata);

    expect(extracted).toBeDefined();
    expect(extracted!.reasoningStartedAt).toBeGreaterThan(0);
    expect(extracted!.reasoningEndedAt).toBeGreaterThanOrEqual(
      extracted!.reasoningStartedAt!,
    );
    expect(extracted!.reasoningDurationMs).toBeGreaterThanOrEqual(0);
  });
});

describe('createReasoningTimingTracker', () => {
  // info 与流包装器同判据：reasoning-start 开始、text-delta 隐式结束
  it('should observe start and implicit end from chunk types', () => {
    const tracker = createReasoningTimingTracker();
    tracker.observe('reasoning-start', 1000);
    expect(tracker.metadata.reasoningStartedAt).toBe(1000);
    expect(tracker.metadata.reasoningEndedAt).toBeUndefined();

    tracker.observe('text-delta', 1400);
    expect(tracker.metadata.reasoningEndedAt).toBe(1400);
    expect(tracker.metadata.reasoningDurationMs).toBe(400);
  });

  // info finalize 幂等，不覆盖已记录的结束时间
  it('should finalize only once', () => {
    const tracker = createReasoningTimingTracker();
    tracker.observe('reasoning-delta', 2000);
    tracker.finalize(2500);
    tracker.finalize(3000);
    expect(tracker.metadata.reasoningEndedAt).toBe(2500);
  });

  // info reset 后可复用新一轮
  it('should clear metadata on reset', () => {
    const tracker = createReasoningTimingTracker();
    tracker.observe('reasoning-start', 1000);
    tracker.finalize(1200);
    tracker.reset();
    expect(tracker.metadata.reasoningStartedAt).toBeUndefined();
    expect(tracker.metadata.reasoningEndedAt).toBeUndefined();
    expect(tracker.metadata.reasoningDurationMs).toBeUndefined();
  });
});
