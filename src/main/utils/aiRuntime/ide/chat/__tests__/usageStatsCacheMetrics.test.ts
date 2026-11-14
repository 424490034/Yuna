/**
 * usageStatsService 逐会话缓存效果聚合测试。
 * 覆盖：turn/warm 事件分类、命中率分母口径（inputTokens 为总量）、无输入 null。
 */
import { aggregateThreadCacheMetrics, type IdeUsageEvent } from '../usageStatsService';

describe('aggregateThreadCacheMetrics', () => {
  it('按 threadId 过滤并分类 turn/warm，计算命中率', () => {
    const events: IdeUsageEvent[] = [
      { at: 1, modelId: 'm', threadId: 'a', input: 1000, cacheRead: 800, cacheWrite: 100 },
      { at: 2, modelId: 'm', threadId: 'a', input: 1000, cacheRead: 900, cacheWrite: 0 },
      { at: 3, modelId: 'm', threadId: 'a', purpose: 'cache-warm', input: 1000, cacheRead: 950 },
      { at: 4, modelId: 'm', threadId: 'b', input: 500, cacheRead: 100 },
    ];
    const metrics = aggregateThreadCacheMetrics(events, 'a');
    expect(metrics.turns).toBe(2);
    expect(metrics.inputTokens).toBe(2000);
    expect(metrics.cacheReadTokens).toBe(1700);
    expect(metrics.cacheWriteTokens).toBe(100);
    // 命中率 = 1700/2000 = 85%
    expect(metrics.hitRate).toBe(85);
    expect(metrics.warmRequests).toBe(1);
    expect(metrics.warmCacheReadTokens).toBe(950);
  });

  it('无输入时命中率 null', () => {
    const metrics = aggregateThreadCacheMetrics([{ at: 1, modelId: 'm', threadId: 'a' }], 'a');
    expect(metrics.turns).toBe(1);
    expect(metrics.hitRate).toBeNull();
  });

  it('turn-error 事件不计入缓存效果指标（失败轮遥测非完整轮次样本）', () => {
    const events: IdeUsageEvent[] = [
      { at: 1, modelId: 'm', threadId: 'a', input: 1000, cacheRead: 800 },
      {
        at: 2,
        modelId: 'm',
        threadId: 'a',
        purpose: 'turn-error',
        input: 500,
        cacheRead: 400,
      },
    ];
    const metrics = aggregateThreadCacheMetrics(events, 'a');
    expect(metrics.turns).toBe(1);
    expect(metrics.inputTokens).toBe(1000);
    expect(metrics.cacheReadTokens).toBe(800);
  });

  it('subagent 事件单列统计，不拉低主会话命中率', () => {
    const events: IdeUsageEvent[] = [
      { at: 1, modelId: 'm', threadId: 'a', input: 1000, cacheRead: 950 },
      { at: 2, modelId: 'm', threadId: 'a', purpose: 'subagent', input: 1000, cacheRead: 100 },
    ];
    const metrics = aggregateThreadCacheMetrics(events, 'a');
    expect(metrics.turns).toBe(1);
    expect(metrics.hitRate).toBe(95);
    expect(metrics.subagentTurns).toBe(1);
    expect(metrics.subagentInputTokens).toBe(1000);
    expect(metrics.subagentCacheReadTokens).toBe(100);
    expect(metrics.subagentHitRate).toBe(10);
  });

  it('无匹配线程返回空指标', () => {
    const metrics = aggregateThreadCacheMetrics([{ at: 1, modelId: 'm', threadId: 'a', input: 10 }], 'z');
    expect(metrics.turns).toBe(0);
    expect(metrics.hitRate).toBeNull();
  });
});
