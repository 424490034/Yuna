/** 基线指标纯函数单测：归一、差分、分位与工具计数。 */
import {
  aggregateCacheTurns,
  aggregateLatencyTurns,
  countToolCalls,
  diffLatencyTurns,
  diffUsageFacts,
  percentile,
  readLatencyTurns,
  readThreadCacheMetrics,
  readUsageFacts,
  type LatencyTurn,
} from '../metrics';

/** 构造一轮延迟摘要。 */
function makeTurn(turnId: string, durationMs: number, ttftMs: number | null): LatencyTurn {
  return {
    turnId,
    startedAt: 1,
    endedAt: 2,
    durationMs,
    ttftMs,
    streamMs: durationMs,
    inputTokens: 100,
    outputTokens: 10,
    cacheReadTokens: 60,
    cacheWriteTokens: 0,
    hitRate: 0.6,
    outcome: 'completed',
  };
}

/** 构造指定 token 口径的缓存轮次。 */
function makeCacheTurn(
  turnId: string,
  inputTokens: number,
  cacheReadTokens: number,
): LatencyTurn {
  return {
    ...makeTurn(turnId, 100, 50),
    inputTokens,
    cacheReadTokens,
    hitRate: inputTokens > 0 ? cacheReadTokens / inputTokens : null,
  };
}

describe('omp-baseline metrics', () => {
  it('读取 usageStats:range 事实并兼容嵌套 facts', () => {
    const facts = readUsageFacts({
      ok: true,
      facts: {
        requests: 2,
        failed: 1,
        inputTokens: 100,
        outputTokens: 20,
        cacheReadTokens: 60,
        cacheWriteTokens: 5,
        totalTokens: 120,
        costTotal: 0.01,
      },
    });
    expect(facts).toMatchObject({
      requests: 2,
      failed: 1,
      inputTokens: 100,
      cacheReadTokens: 60,
      costTotal: 0.01,
    });
  });

  it('读取线程指标与延迟轮次，缺失字段归零', () => {
    const thread = readThreadCacheMetrics({ ok: true, metrics: { turns: 3, hitRate: 88.5 } });
    expect(thread.turns).toBe(3);
    expect(thread.hitRate).toBe(88.5);
    expect(thread.subagentTurns).toBe(0);
    const turns = readLatencyTurns({
      ok: true,
      recent: [{ turnId: 't1', durationMs: 100, usage: { inputTokens: 10, cacheReadTokens: 5 } }],
    });
    expect(turns).toHaveLength(1);
    expect(turns[0]).toMatchObject({ turnId: 't1', inputTokens: 10, cacheReadTokens: 5 });
  });

  it('计算用量与延迟轮次增量', () => {
    const before = readUsageFacts({ requests: 1, inputTokens: 10, outputTokens: 1 });
    const after = readUsageFacts({ requests: 3, inputTokens: 40, outputTokens: 5 });
    expect(diffUsageFacts(before, after)).toMatchObject({
      requests: 2,
      inputTokens: 30,
      outputTokens: 4,
    });
    const newTurns = diffLatencyTurns(
      [makeTurn('t1', 100, 50)],
      [makeTurn('t1', 100, 50), makeTurn('t2', 300, 100)],
    );
    expect(newTurns.map((turn) => turn.turnId)).toEqual(['t2']);
  });

  it('聚合分位、缓存命中率与吞吐', () => {
    const aggregate = aggregateLatencyTurns([
      makeTurn('t1', 100, 50),
      makeTurn('t2', 300, 100),
      makeTurn('t3', 200, 80),
    ]);
    expect(percentile([100, 200, 300], 0.5)).toBe(200);
    expect(percentile([100, 200, 300], 0.95)).toBe(300);
    expect(aggregate).toMatchObject({
      turns: 3,
      completed: 3,
      durationP50Ms: 200,
      durationP95Ms: 300,
      ttftP50Ms: 80,
      inputTokens: 300,
      cacheReadTokens: 180,
      hitRate: 60,
    });
    expect(aggregate.tokensPerSecond).toBe(50);
  });

  it('区分冷轮、热轮与稳态缓存命中率', () => {
    const cache = aggregateCacheTurns([
      makeCacheTurn('cold', 100, 0),
      makeCacheTurn('warm-1', 100, 90),
      makeCacheTurn('warm-2', 100, 95),
      makeCacheTurn('empty', 0, 0),
    ]);
    expect(cache.coldTurns).toBe(1);
    expect(cache.warmTurns).toBe(2);
    expect(cache.unmeasuredTurns).toBe(1);
    expect(cache.blendedHitRate).toBe(61.67);
    expect(cache.steadyStateHitRate).toBe(92.5);
    expect(cache.turns.map((turn) => turn.hitRate)).toEqual([0, 90, 95, null]);
    expect(cache.turns[0]).toMatchObject({ cold: true, warm: false });
    expect(cache.turns[1]).toMatchObject({ cold: false, warm: true });
    // info 逐轮 ttft/duration 必须保留，冷热轮延迟判定依赖该字段
    expect(cache.turns[0]).toMatchObject({ ttftMs: 50, durationMs: 100 });
  });

  it('递归统计结构化工具调用片段', () => {
    const counts = countToolCalls([
      {
        role: 'assistant',
        content: JSON.stringify({
          parts: [
            { type: 'tool', name: 'read_file' },
            { type: 'tool', name: 'read_file' },
            { type: 'tool', name: 'TaskCreate' },
            { type: 'text', text: '完成' },
          ],
        }),
      },
      { type: 'tool-call', toolName: 'grep' },
    ]);
    expect(counts).toEqual({ read_file: 2, TaskCreate: 1, grep: 1 });
  });
});
