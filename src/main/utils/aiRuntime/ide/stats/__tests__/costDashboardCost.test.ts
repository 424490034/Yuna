// info 消耗看板用途分组、模型单价、token 分项与去重测试
import { buildCostDashboard } from '../costDashboardCore';
import type { IdeUsageEvent } from '../../chat/usageStatsService';
import type { PeakPricingContext } from '../../../../petDesktop/petUsageCost';
import type { PetModelPrice } from '../../../../petDesktop/petSettings';

/** 全局 USD 计费上下文 */
const ctxUsd: PeakPricingContext = {
  mode: 'off',
  globalMultiplier: 1,
  globalHours: [],
  holidays: [],
  workdays: [],
  currency: 'USD',
  usdToCny: 7,
};

/** 设置价目（每百万 token） */
const price = (overrides: Partial<PetModelPrice> = {}): PetModelPrice => ({
  currency: 'USD',
  providerId: 'prov-a',
  modelId: 'gpt-x',
  crossProvider: true,
  markupMode: 'none',
  markupValue: 0,
  input: 1,
  output: 2,
  cacheRead: 0.1,
  cacheWrite: 0.5,
  ...overrides,
});

/** 本地时间构造 */
const at = (day: number, hour = 10): number => new Date(2026, 0, day, hour, 0, 0, 0).getTime();

/** 事件构造 */
const event = (overrides: Partial<IdeUsageEvent> = {}): IdeUsageEvent => ({
  at: at(5),
  modelId: 'gpt-x',
  providerId: 'prov-a',
  threadId: 't1',
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  purpose: 'turn',
  ...overrides,
});

/** 区间 2026-01-01 ~ 2026-01-31 */
const fromMs = new Date(2026, 0, 1, 0, 0, 0, 0).getTime();
const toMs = new Date(2026, 0, 31, 23, 59, 59, 999).getTime();

describe('costDashboardCore 用途分组', () => {
  it('标题/预热归 step，后台任务归 background，且分组金额合计等于总量', () => {
    const result = buildCostDashboard({
      events: [
        event({ at: at(5), input: 1_000_000 }),
        event({ at: at(6), purpose: 'title', input: 1_000_000 }),
        event({ at: at(7), purpose: 'subagent', background: true, input: 1_000_000 }),
        event({ at: at(8), purpose: 'subagent', input: 1_000_000 }),
      ],
      fromMs,
      toMs,
      pricing: [price()],
      ctx: ctxUsd,
    });
    const kinds = result.byKind.map((row) => row.kind).sort();
    expect(kinds).toEqual(['background', 'step', 'subagent', 'turn']);
    /** 求分组金额合计 */
    const sum = (rows: Array<{ total: number }>): number =>
      rows.reduce((acc, row) => acc + row.total, 0);
    expect(sum(result.byKind)).toBeCloseTo(result.totals.total, 9);
    expect(sum(result.byPurpose)).toBeCloseTo(result.totals.total, 9);
  });
});

describe('costDashboardCore 单价与 token 分项', () => {
  it('设置价目暴露模型单价与币种', () => {
    const result = buildCostDashboard({
      events: [event({ input: 1_000_000 })],
      fromMs,
      toMs,
      pricing: [price()],
      ctx: ctxUsd,
    });
    expect(result.pricing).toHaveLength(1);
    expect(result.pricing[0]).toMatchObject({
      providerId: 'prov-a',
      modelId: 'gpt-x',
      currency: 'USD',
      inputPerMillion: 1,
      outputPerMillion: 2,
      cacheReadPerMillion: 0.1,
      cacheWritePerMillion: 0.5,
      source: 'settings',
    });
  });

  it('内建目录命中时按 USD 单价暴露', () => {
    const result = buildCostDashboard({
      events: [event({ modelId: 'glm-4.7', providerId: 'prov-a' })],
      fromMs,
      toMs,
      pricing: [],
      ctx: ctxUsd,
    });
    expect(result.pricing[0]).toMatchObject({
      modelId: 'glm-4.7',
      currency: 'USD',
      inputPerMillion: 0.6,
      outputPerMillion: 2.2,
      source: 'catalog',
    });
  });

  it('token 分项：输入按未缓存口径，四腿合计等于 total', () => {
    const result = buildCostDashboard({
      events: [
        event({ input: 1_000_000, output: 200_000, cacheRead: 300_000, cacheWrite: 100_000 }),
      ],
      fromMs,
      toMs,
      pricing: [price()],
      ctx: ctxUsd,
    });
    expect(result.totals.tokens.input).toBe(600_000);
    expect(result.totals.tokens.output).toBe(200_000);
    expect(result.totals.tokens.cacheRead).toBe(300_000);
    expect(result.totals.tokens.cacheWrite).toBe(100_000);
    expect(result.totals.tokens.total).toBe(1_200_000);
  });
});

describe('costDashboardCore 去重防重复计费', () => {
  it('同一 usageKey 重复事件只计一次并报告跳过数', () => {
    const base = event({ input: 1_000_000, usageKey: 'turn:1' });
    const result = buildCostDashboard({
      events: [base, { ...base, at: base.at + 1 }],
      fromMs,
      toMs,
      pricing: [price()],
      ctx: ctxUsd,
    });
    expect(result.totals.turnCount).toBe(1);
    expect(result.totals.total).toBeCloseTo(1, 9);
    expect(result.duplicatesSkipped).toBe(1);
  });

  it('无 usageKey 的不同时刻事件按次数统计', () => {
    const result = buildCostDashboard({
      events: [event({ at: at(5) }), event({ at: at(6) })],
      fromMs,
      toMs,
      pricing: [price()],
      ctx: ctxUsd,
    });
    expect(result.totals.turnCount).toBe(2);
    expect(result.duplicatesSkipped).toBe(0);
  });
});
