// info 用量事件分类接线测试：标题副调用不入主轮、后台任务与前台子代理分列
import {
  aggregateThreadCacheMetrics,
  type IdeUsageEvent,
} from '../usageStatsService';

/** 构造主线程事件 */
const event = (overrides: Partial<IdeUsageEvent> = {}): IdeUsageEvent => ({
  at: 1,
  modelId: 'm',
  threadId: 't1',
  input: 1000,
  cacheRead: 500,
  ...overrides,
});

describe('usageStatsService 用量事件分类一致性', () => {
  it('标题副调用归类 step，不污染主轮次数与命中率', () => {
    const metrics = aggregateThreadCacheMetrics(
      [
        event({ purpose: 'turn' }),
        event({ at: 2, purpose: 'title', input: 4000, cacheRead: 0 }),
      ],
      't1',
    );
    expect(metrics.turns).toBe(1);
    expect(metrics.inputTokens).toBe(1000);
    expect(metrics.hitRate).toBe(50);
  });

  it('后台任务单列，不计入前台子代理与主轮', () => {
    const metrics = aggregateThreadCacheMetrics(
      [
        event({ purpose: 'turn' }),
        event({ at: 2, purpose: 'subagent', input: 200, cacheRead: 100 }),
        event({ at: 3, purpose: 'subagent', background: true, input: 300, cacheRead: 150 }),
      ],
      't1',
    );
    expect(metrics.turns).toBe(1);
    expect(metrics.subagentTurns).toBe(1);
    expect(metrics.subagentInputTokens).toBe(200);
    expect(metrics.backgroundTurns).toBe(1);
    expect(metrics.backgroundInputTokens).toBe(300);
    expect(metrics.backgroundHitRate).toBe(50);
  });

  it('团队轮保持单列口径', () => {
    const metrics = aggregateThreadCacheMetrics(
      [event({ purpose: 'team', input: 800, cacheRead: 200 })],
      't1',
    );
    expect(metrics.teamTurns).toBe(1);
    expect(metrics.teamInputTokens).toBe(800);
    expect(metrics.teamHitRate).toBe(25);
    expect(metrics.backgroundTurns).toBe(0);
  });

  it('后台用途与后台标记等价归类', () => {
    const metrics = aggregateThreadCacheMetrics(
      [event({ purpose: 'background', input: 100, cacheRead: 10 })],
      't1',
    );
    expect(metrics.backgroundTurns).toBe(1);
    expect(metrics.subagentTurns).toBe(0);
  });
});
