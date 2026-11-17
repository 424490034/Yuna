/**
 * usageStatsService 用量去重与团队轮归集测试
 * 依赖 jest 全局 moduleNameMapper 的 electron-store 内存 mock，
 * 用例前通过 clearIdeUsageStore 重置存储与去重账本。
 */

import {
  aggregateThreadCacheMetrics,
  clearIdeUsageStore,
  overrideUsageSettingReaderForTest,
  readIdeUsageEvents,
  recordUsageEvent,
  type IdeUsageEvent,
} from '../usageStatsService';

describe('usageStatsService 同一 usage 不重复入账', () => {
  beforeEach(() => {
    overrideUsageSettingReaderForTest(() => ({ enabled: true, dataDir: '' }));
    clearIdeUsageStore();
  });

  it('同一 usageKey 重复提交只落一条事件', () => {
    const at = Date.now();
    const event: IdeUsageEvent = {
      at,
      modelId: 'm',
      threadId: 'thread-1',
      purpose: 'subagent',
      usageKey: 'subagent:ta-1#round-1',
      input: 1000,
      output: 100,
      cacheRead: 800,
    };
    recordUsageEvent(event);
    recordUsageEvent({ ...event, at: at + 1 });
    const events = readIdeUsageEvents();
    expect(events).toHaveLength(1);
    expect(events[0].at).toBe(at);
    expect(events[0].input).toBe(1000);
  });

  it('不同 usageKey 各自入账（失败补账与新轮互不影响）', () => {
    recordUsageEvent({
      at: Date.now(),
      modelId: 'm',
      threadId: 'thread-1',
      purpose: 'subagent',
      usageKey: 'subagent:ta-1#round-1',
      input: 1000,
      output: 100,
    });
    recordUsageEvent({
      at: Date.now() + 1,
      modelId: 'm',
      threadId: 'thread-1',
      purpose: 'subagent',
      usageKey: 'subagent:ta-1#round-2',
      input: 500,
      output: 50,
    });
    expect(readIdeUsageEvents()).toHaveLength(2);
  });

  it('无 usageKey 的旧形态事件保持既有追加行为', () => {
    recordUsageEvent({ at: Date.now(), modelId: 'm', input: 10, output: 1 });
    recordUsageEvent({ at: Date.now() + 1, modelId: 'm', input: 10, output: 1 });
    expect(readIdeUsageEvents()).toHaveLength(2);
  });

  it('清空存储后同一 usageKey 可重新入账（重置语义）', () => {
    const event: IdeUsageEvent = {
      at: Date.now(),
      modelId: 'm',
      usageKey: 'team:thread-1#turn-1',
      input: 10,
      output: 1,
    };
    recordUsageEvent(event);
    clearIdeUsageStore();
    recordUsageEvent(event);
    expect(readIdeUsageEvents()).toHaveLength(1);
  });
});

describe('aggregateThreadCacheMetrics 团队轮按父会话归集', () => {
  it('团队轮单列统计，不污染主会话缓存命中率', () => {
    const events: IdeUsageEvent[] = [
      { at: 1, modelId: 'm', threadId: 'a', input: 1000, cacheRead: 800 },
      {
        at: 2,
        modelId: 'm',
        threadId: 'a',
        purpose: 'team',
        input: 500,
        cacheRead: 100,
      },
    ];
    const metrics = aggregateThreadCacheMetrics(events, 'a');
    expect(metrics.turns).toBe(1);
    expect(metrics.inputTokens).toBe(1000);
    expect(metrics.hitRate).toBe(80);
    expect(metrics.teamTurns).toBe(1);
    expect(metrics.teamInputTokens).toBe(500);
    expect(metrics.teamCacheReadTokens).toBe(100);
    expect(metrics.teamHitRate).toBe(20);
  });

  it('团队轮按自身线程过滤，不串到其他会话', () => {
    const events: IdeUsageEvent[] = [
      { at: 1, modelId: 'm', threadId: 'a', purpose: 'team', input: 500, cacheRead: 100 },
    ];
    const metrics = aggregateThreadCacheMetrics(events, 'b');
    expect(metrics.teamTurns).toBe(0);
    expect(metrics.teamHitRate).toBeNull();
  });
});
