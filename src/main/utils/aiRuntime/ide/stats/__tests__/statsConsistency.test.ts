/**
 * @jest-environment node
 */
// info 统计一致性集成：主轮/子代理/后台/团队/步骤在核对、用途分组、成本看板与缓存指标间对账

import { buildCostDashboard } from '../costDashboardCore';
import { groupUsageByPurpose } from '../usageEventClassCore';
import { buildMetricsAudit } from '../metricsAuditCore';
import { aggregateThreadCacheMetrics } from '../../chat/usageStatsService';
import type { IdeUsageEvent } from '../../chat/usageStatsService';
import type { PeakPricingContext } from '../../../../petDesktop/petUsageCost';

/** 事件构造 */
function event(overrides: Partial<IdeUsageEvent>): IdeUsageEvent {
  return {
    at: new Date(2026, 0, 5, 10, 0, 0).getTime(),
    modelId: 'gpt-x',
    providerId: 'prov-a',
    threadId: 't-consistency',
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    ...overrides,
  };
}

/** 全局币种上下文 */
const ctx: PeakPricingContext = {
  mode: 'off',
  globalMultiplier: 1,
  globalHours: [],
  holidays: [],
  workdays: [],
  currency: 'USD',
  usdToCny: 7,
};

/** 全量事件：主轮 2 + 子代理 1 + 后台 1 + 团队 1 + 步骤/标题/预热/失败各 1 */
const events: IdeUsageEvent[] = [
  event({ at: 1, input: 100, output: 10, cacheRead: 50 }),
  event({ at: 2, purpose: 'turn', input: 200, output: 20, cacheRead: 150 }),
  event({ at: 3, purpose: 'subagent', input: 30, output: 5, cacheRead: 10 }),
  event({ at: 4, purpose: 'subagent', background: true, input: 40, output: 8, cacheRead: 20 }),
  event({ at: 5, purpose: 'team', input: 25, output: 4, cacheRead: 5 }),
  event({ at: 6, purpose: 'step', input: 12, output: 1 }),
  event({ at: 7, purpose: 'title', input: 3, output: 0 }),
  event({ at: 8, purpose: 'cache-warm', input: 10, output: 0, cacheRead: 8 }),
  event({ at: 9, purpose: 'turn-error', errorMessage: 'boom', input: 5, output: 0, cacheRead: 2 }),
  event({ at: 10, threadId: 't-other', input: 999, output: 999 }),
];

describe('统计一致性（主轮/子代理/后台/团队）', () => {
  it('核对拆分与用途归类逐类对齐', () => {
    const scoped = events.filter((item) => item.threadId === 't-consistency');
    const report = buildMetricsAudit({
      threadId: 't-consistency',
      usageEvents: scoped,
      latencyTurns: [
        { turnId: 'm1', inputTokens: 100, outputTokens: 10, cacheReadTokens: 50, cacheWriteTokens: 0 },
        { turnId: 'm2', inputTokens: 200, outputTokens: 20, cacheReadTokens: 150, cacheWriteTokens: 0 },
      ],
    });
    expect(report.ok).toBe(true);
    expect(report.summary).toMatchObject({
      usageEvents: 9,
      mainTurns: 2,
      subagentTurns: 1,
      backgroundTurns: 1,
      teamTurns: 1,
      warmRequests: 1,
      errorTurns: 1,
      stepCalls: 2,
    });

    const grouped = groupUsageByPurpose(scoped);
    const kindRequests = new Map(grouped.byKind.map((row) => [row.kind, row.requests]));
    // info 核对口径与成本归类口径一一映射：主轮含失败轮，子代理含团队，步骤含预热/标题
    expect(kindRequests.get('turn')).toBe(report.summary.mainTurns + report.summary.errorTurns);
    expect(kindRequests.get('subagent')).toBe(report.summary.subagentTurns + report.summary.teamTurns);
    expect(kindRequests.get('background')).toBe(report.summary.backgroundTurns);
    expect(kindRequests.get('step')).toBe(
      report.summary.warmRequests + report.summary.stepCalls,
    );
  });

  it('成本看板归类与用途分组 token 完全对账', () => {
    const scoped = events.filter((item) => item.threadId === 't-consistency');
    const grouped = groupUsageByPurpose(scoped);
    const dashboard = buildCostDashboard({
      events: scoped,
      fromMs: 0,
      toMs: Number.MAX_SAFE_INTEGER,
      pricing: [],
      ctx,
    });
    expect(dashboard.totals.turnCount).toBe(scoped.length);
    for (const row of dashboard.byKind) {
      const source = grouped.byKind.find((item) => item.kind === row.kind);
      expect(source).toBeDefined();
      expect(row.turnCount).toBe(source?.requests);
      // info 看板 input 为未缓存输入，四腿中三项之和还原 provider 输入口径
      expect(row.tokens.input + row.tokens.cacheRead + row.tokens.cacheWrite).toBe(
        source?.inputTokens,
      );
      expect(row.tokens.output).toBe(source?.outputTokens);
      expect(row.tokens.cacheRead).toBe(source?.cacheReadTokens);
      expect(row.tokens.cacheWrite).toBe(source?.cacheWriteTokens);
    }
  });

  it('会话缓存指标与核对拆分一致且不重复计入主轮', () => {
    const scoped = events.filter((item) => item.threadId === 't-consistency');
    const report = buildMetricsAudit({
      threadId: 't-consistency',
      usageEvents: scoped,
      latencyTurns: [
        { turnId: 'm1', inputTokens: 100, outputTokens: 10, cacheReadTokens: 50, cacheWriteTokens: 0 },
        { turnId: 'm2', inputTokens: 200, outputTokens: 20, cacheReadTokens: 150, cacheWriteTokens: 0 },
      ],
    });
    const metrics = aggregateThreadCacheMetrics(scoped, 't-consistency');
    expect(metrics.turns).toBe(report.summary.mainTurns);
    expect(metrics.subagentTurns).toBe(report.summary.subagentTurns);
    expect(metrics.backgroundTurns).toBe(report.summary.backgroundTurns);
    expect(metrics.teamTurns).toBe(report.summary.teamTurns);
    expect(metrics.warmRequests).toBe(report.summary.warmRequests);
    // info 主轮输入仅含两条主轮，子代理/后台/团队/步骤均单列
    expect(metrics.inputTokens).toBe(300);
    expect(metrics.subagentInputTokens).toBe(30);
    expect(metrics.backgroundInputTokens).toBe(40);
    expect(metrics.teamInputTokens).toBe(25);
  });

  it('后台标记优先归类：带子代理用途的后台事件只入后台', () => {
    const grouped = groupUsageByPurpose([
      event({ at: 1, purpose: 'subagent', background: true, input: 10 }),
      event({ at: 2, purpose: 'subagent', input: 20 }),
    ]);
    expect(grouped.byKind.find((row) => row.kind === 'background')?.requests).toBe(1);
    expect(grouped.byKind.find((row) => row.kind === 'subagent')?.requests).toBe(1);
  });
});
