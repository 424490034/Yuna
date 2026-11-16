/**
 * @jest-environment node
 */
/**
 * compactionPhaseCore 测试 — 相位标记、嵌套记账、事件循环让出与分相阻塞上限
 */
import {
  COMPACTION_SNAPCOMPACT_PHASE,
  SESSION_REWRITE_PHASE,
  beginLoopPhase,
  currentLoopPhase,
  endLoopPhase,
  loopPhaseDurationPercentile,
  readLoopPhaseRecords,
  resetLoopPhaseRecordsForTest,
  runLoopPhasedChunks,
  summarizeLoopPhaseRecords,
  withLoopPhase,
  withLoopPhaseAsync,
  yieldToEventLoop,
} from '../compactionPhaseCore';

beforeEach(() => {
  resetLoopPhaseRecordsForTest();
});

describe('相位标记与记账', () => {
  it('同步相位结束后记录名称与耗时', () => {
    withLoopPhase(COMPACTION_SNAPCOMPACT_PHASE, () => undefined);
    const records = readLoopPhaseRecords();
    expect(records).toHaveLength(1);
    expect(records[0].name).toBe(COMPACTION_SNAPCOMPACT_PHASE);
    expect(records[0].durationMs).toBeGreaterThanOrEqual(0);
  });

  it('嵌套相位按深度记账且内层不覆盖外层', () => {
    withLoopPhase(SESSION_REWRITE_PHASE, () => {
      expect(currentLoopPhase()).toBe(SESSION_REWRITE_PHASE);
      withLoopPhase(COMPACTION_SNAPCOMPACT_PHASE, () => {
        expect(currentLoopPhase()).toBe(COMPACTION_SNAPCOMPACT_PHASE);
      });
      expect(currentLoopPhase()).toBe(SESSION_REWRITE_PHASE);
    });
    const records = readLoopPhaseRecords();
    expect(records.map((record) => record.name)).toEqual([
      COMPACTION_SNAPCOMPACT_PHASE,
      SESSION_REWRITE_PHASE,
    ]);
    expect(records[0].depth).toBe(1);
    expect(records[1].depth).toBe(0);
  });

  it('异常路径仍结束相位并记账', () => {
    expect(() =>
      withLoopPhase(COMPACTION_SNAPCOMPACT_PHASE, () => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(currentLoopPhase()).toBeUndefined();
    expect(readLoopPhaseRecords()).toHaveLength(1);
  });

  it('异步相位在 await 期间保持当前相位，结束后记账', async () => {
    await withLoopPhaseAsync(SESSION_REWRITE_PHASE, async () => {
      await yieldToEventLoop();
      expect(currentLoopPhase()).toBe(SESSION_REWRITE_PHASE);
    });
    expect(currentLoopPhase()).toBeUndefined();
    expect(readLoopPhaseRecords()[0].name).toBe(SESSION_REWRITE_PHASE);
  });

  it('手动句柄与聚合统计可用', () => {
    const first = beginLoopPhase(SESSION_REWRITE_PHASE);
    endLoopPhase(first);
    withLoopPhase(SESSION_REWRITE_PHASE, () => undefined);
    const summaries = summarizeLoopPhaseRecords();
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({ name: SESSION_REWRITE_PHASE, count: 2 });
  });
});

describe('事件循环让出', () => {
  it('让出后待处理的 immediate 先于后续同步段执行', async () => {
    const order: string[] = [];
    setImmediate(() => order.push('queued'));
    order.push('sync-before');
    await yieldToEventLoop();
    order.push('sync-after');
    expect(order).toEqual(['sync-before', 'queued', 'sync-after']);
  });

  it('分相执行在每块之后让出事件循环', async () => {
    const order: string[] = [];
    const chunks = [
      () => order.push('chunk-1'),
      () => order.push('chunk-2'),
    ];
    // info 先排队一个 immediate：分相让出后它应先于下一块执行
    setImmediate(() => order.push('immediate-between'));
    await runLoopPhasedChunks(COMPACTION_SNAPCOMPACT_PHASE, chunks);
    expect(order).toEqual(['chunk-1', 'immediate-between', 'chunk-2']);
  });
});

describe('分相阻塞上限', () => {
  /** 采样事件循环延迟（毫秒） */
  async function sampleEventLoopP95(work: () => Promise<void>): Promise<number> {
    const delays: number[] = [];
    let running = true;
    let last = Date.now();
    const tick = (): void => {
      const now = Date.now();
      delays.push(now - last);
      last = now;
      if (running) {
        setImmediate(tick);
      }
    };
    setImmediate(tick);
    await work();
    running = false;
    await yieldToEventLoop();
    delays.sort((left, right) => left - right);
    const index = Math.min(delays.length - 1, Math.ceil(delays.length * 0.95) - 1);
    return delays[Math.max(0, index)] ?? 0;
  }

  /** 生成固定耗时的同步任务（毫秒） */
  function busyChunk(durationMs: number): () => void {
    return () => {
      const start = Date.now();
      while (Date.now() - start < durationMs) {
        // info 模拟长会话压缩的同步估算段
      }
    };
  }

  it('把长任务拆为薄片后事件循环 p95 不超过 20ms', async () => {
    const chunks = Array.from({ length: 8 }, () => busyChunk(4));
    const p95 = await sampleEventLoopP95(() =>
      runLoopPhasedChunks(COMPACTION_SNAPCOMPACT_PHASE, chunks),
    );
    expect(p95).toBeLessThanOrEqual(20);
    // info 每块均被标记归入归档压缩相位
    expect(readLoopPhaseRecords()).toHaveLength(chunks.length);
  });

  it('单相位耗时记录可按分位读取', () => {
    const records = [
      { name: SESSION_REWRITE_PHASE, startedAt: 0, durationMs: 1, depth: 0 },
      { name: SESSION_REWRITE_PHASE, startedAt: 0, durationMs: 5, depth: 0 },
      { name: SESSION_REWRITE_PHASE, startedAt: 0, durationMs: 100, depth: 0 },
    ];
    expect(loopPhaseDurationPercentile(records, 0.5)).toBe(5);
    expect(loopPhaseDurationPercentile(records, 1)).toBe(100);
    expect(loopPhaseDurationPercentile([], 0.95)).toBe(0);
  });
});
