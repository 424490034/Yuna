import {
  computeEventCostCny,
  aggregateThreadUsage,
  aggregateUsageByHour,
  aggregateUsageByDay,
  findModelPrice,
  buildPeakContext,
  isBeijingPeakWith,
  type ThreadUsageSummary,
  type HourBucket,
  type DayBucket,
} from '../petUsageCost';
import type { IdeUsageEvent } from '../../aiRuntime/ide/chat/usageStatsService';
import type { PetSettings } from '../petSettings';

/** 峰谷测试设置工厂（multiplier 模式 ×2、默认时段） */
const peakSettings = (overrides?: Partial<PetSettings>): PetSettings => ({
  skin: 'whale',
  enabled: true,
  soundEnabled: true,
  soundVolume: 60,
  soundDataUrl: '',
  voiceAnnounceEnabled: false,
  voiceAnnounceVolume: 60,
  workOutputBubble: true,
  subagentBubble: true,
  bubbleNotice: true,
  pomodoroEnabled: true,
  pomodoroMinutes: 25,
  nightCareEnabled: true,
  nightCareMinutes: 20,
  theaterEnabled: true,
  size: 260,
  posX: null,
  posY: null,
  clickToIde: true,
  costEnabled: true,
  pricing: [],
  peakMode: 'multiplier',
  peakMultiplier: 2,
  peakHours: [
    { start: 9, end: 12 },
    { start: 14, end: 18 },
  ],
  holidays: [],
  workdays: [],
  ...overrides,
});

/** 固定北京时间事件时刻构造器（北京 hour 点 → UTC 时间戳；dayOffset 从 2026-01-05 周一起算） */
const bj = (day: number, hour: number): number => Date.UTC(2026, 0, day, hour - 8, 0, 0);
/** 2026-01-05 周一 */
const MON = (hour: number): number => bj(5, hour);
/** 2026-01-03 周六 */
const SAT = (hour: number): number => bj(3, hour);
/** 2026-10-01 国庆（内置节假日表内） */
const HOLIDAY = (hour: number): number => Date.UTC(2026, 9, 1, hour - 8, 0, 0);

/** 构造用量事件 */
const ev = (overrides: Partial<IdeUsageEvent>): IdeUsageEvent => ({
  at: Date.now(),
  modelId: 'gpt-x',
  threadId: 't1',
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  purpose: 'turn',
  ...overrides,
});

/** 测试价目表 */
const PRICING = [
  { modelId: 'gpt-x', input: 1, output: 2, cacheRead: 0.1, cacheWrite: 0.5 },
];

describe('petUsageCost', () => {
  it('单事件费用三桶计算正确', () => {
    const cost = computeEventCostCny(
      ev({ input: 1_000_000, output: 500_000, cacheRead: 2_000_000, cacheWrite: 100_000 }),
      PRICING,
    );
    // info 输入 1 元/百万 × 1 百万 = 1 元；输出 2 × 0.5 = 1 元；缓存读 0.1 × 2 = 0.2；写 0.5 × 0.1 = 0.05
    expect(cost.input).toBeCloseTo(1, 6);
    expect(cost.output).toBeCloseTo(1, 6);
    expect(cost.cacheRead).toBeCloseTo(0.2, 6);
    expect(cost.cacheWrite).toBeCloseTo(0.05, 6);
    expect(cost.total).toBeCloseTo(2.25, 6);
  });

  it('无价目模型费用为零', () => {
    const cost = computeEventCostCny(ev({ modelId: 'unknown' }), PRICING);
    expect(cost.total).toBe(0);
  });

  it('按 modelId 前缀匹配价目', () => {
    const pricing = [{ modelId: 'deepseek/', input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }];
    expect(findModelPrice('deepseek/chat', pricing)).not.toBeNull();
    expect(findModelPrice('deepseek/chat', pricing)?.input).toBe(1);
    expect(findModelPrice('other/chat', pricing)).toBeNull();
  });

  it('按 threadId 聚合 usage 与费用', () => {
    const events = [
      ev({ at: 1000, input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      ev({ at: 2000, input: 0, output: 1_000_000, cacheRead: 0, cacheWrite: 0 }),
      ev({ at: 3000, threadId: 't2', input: 5_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
    ];
    const summary = aggregateThreadUsage(events, 't1', 0, 10_000, PRICING);
    expect(summary.inputTokens).toBe(1_000_000);
    expect(summary.outputTokens).toBe(1_000_000);
    expect(summary.total).toBeCloseTo(3, 6);
    expect(summary.turnCount).toBe(2);
  });

  it('时段过滤（fromMs/toMs 边界含头不含尾）', () => {
    const events = [
      ev({ at: 1000, threadId: 't1', input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      ev({ at: 5000, threadId: 't1', input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
    ];
    const summary = aggregateThreadUsage(events, 't1', 1000, 5000, PRICING);
    expect(summary.inputTokens).toBe(1_000_000);
    expect(summary.turnCount).toBe(1);
  });

  it('purpose=cache-warm 事件计入缓存桶不计输入桶', () => {
    const events = [
      ev({ at: 1000, purpose: 'cache-warm', input: 0, cacheRead: 1_000_000, output: 0, cacheWrite: 0 }),
    ];
    const summary = aggregateThreadUsage(events, 't1', 0, 10_000, PRICING);
    expect(summary.cacheReadTokens).toBe(1_000_000);
    expect(summary.inputTokens).toBe(0);
  });

  it('按北京小时聚合（跨时区用 UTC+8 偏移）', () => {
    // info 2026-01-01 20:00 UTC = 北京 04:00（次日）
    const at = Date.UTC(2026, 0, 1, 20, 0, 0);
    const events = [ev({ at, input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 })];
    const buckets = aggregateUsageByHour(events, at - 1, at + 1, PRICING);
    expect(buckets).toHaveLength(1);
    // info 北京小时键为 4 点
    expect(buckets[0].hourKey).toBe(4);
  });

  it('按北京日聚合', () => {
    const at = Date.UTC(2026, 0, 1, 20, 0, 0);
    const events = [ev({ at, input: 0, output: 1_000_000, cacheRead: 0, cacheWrite: 0 })];
    const buckets = aggregateUsageByDay(events, at - 1, at + 1, PRICING);
    expect(buckets).toHaveLength(1);
    expect(buckets[0].dayKey).toBe('2026-01-02');
    expect(buckets[0].outputTokens).toBe(1_000_000);
  });

  it('小时桶输出结构完整（花费/token/调用数）', () => {
    const at = Date.UTC(2026, 0, 1, 6, 0, 0);
    const events = [
      ev({ at, input: 1_000_000, output: 500_000, cacheRead: 1_000_000, cacheWrite: 100_000 }),
      ev({ at: at + 60_000, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }),
    ];
    const buckets = aggregateUsageByHour(events, at - 1, at + 120_000, PRICING);
    const bucket: HourBucket = buckets[0];
    expect(bucket.hourKey).toBe(14);
    expect(bucket.inputTokens).toBe(1_000_000);
    expect(bucket.outputTokens).toBe(500_000);
    expect(bucket.cacheReadTokens).toBe(1_000_000);
    expect(bucket.cacheWriteTokens).toBe(100_000);
    expect(bucket.turnCount).toBe(2);
    expect(bucket.total).toBeCloseTo(2.15, 6);
    expect(typeof bucket.peak).toBe('number');
  });

  it('日桶结构完整', () => {
    const at = Date.UTC(2026, 0, 1, 6, 0, 0);
    const events = [ev({ at, input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 })];
    const buckets = aggregateUsageByDay(events, at - 1, at + 1, PRICING);
    const bucket: DayBucket = buckets[0];
    expect(bucket.dayKey).toBe('2026-01-01');
    expect(bucket.inputTokens).toBe(1_000_000);
    expect(bucket.turnCount).toBe(1);
    expect(bucket.total).toBeCloseTo(1, 6);
  });

  it('ThreadUsageSummary 形状完整', () => {
    const events = [ev({ at: 1000, input: 1, output: 2, cacheRead: 3, cacheWrite: 4 })];
    const summary: ThreadUsageSummary = aggregateThreadUsage(events, 't1', 0, 2000, PRICING);
    expect(summary.threadId).toBe('t1');
    expect(summary.cacheReadTokens).toBe(3);
    expect(summary.cacheWriteTokens).toBe(4);
  });

  // info —— 峰谷计价（multiplier 模式）——

  it('multiplier 模式：工作日高峰按空闲价×2 计费', () => {
    const ctx = buildPeakContext(peakSettings());
    const cost = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      PRICING,
      ctx,
    );
    expect(cost.input).toBeCloseTo(2, 6);
  });

  it('multiplier 模式：工作日空闲时段按空闲价', () => {
    const ctx = buildPeakContext(peakSettings());
    const cost = computeEventCostCny(
      ev({ at: MON(20), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      PRICING,
      ctx,
    );
    expect(cost.input).toBeCloseTo(1, 6);
  });

  it('周末整天空闲价', () => {
    const ctx = buildPeakContext(peakSettings());
    const cost = computeEventCostCny(
      ev({ at: SAT(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      PRICING,
      ctx,
    );
    expect(cost.input).toBeCloseTo(1, 6);
  });

  it('法定节假日整天空闲价（内置表内国庆）', () => {
    const ctx = buildPeakContext(peakSettings());
    const cost = computeEventCostCny(
      ev({ at: HOLIDAY(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      PRICING,
      ctx,
    );
    expect(cost.input).toBeCloseTo(1, 6);
  });

  it('调休补班日周末按工作日计高峰', () => {
    // info 2026-02-14 周六为内置补班日
    const at = Date.UTC(2026, 1, 14, 10 - 8, 0, 0);
    const ctx = buildPeakContext(peakSettings());
    const cost = computeEventCostCny(
      ev({ at, input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      PRICING,
      ctx,
    );
    expect(cost.input).toBeCloseTo(2, 6);
  });

  it('off 模式全按空闲价', () => {
    const ctx = buildPeakContext(peakSettings({ peakMode: 'off' }));
    const cost = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      PRICING,
      ctx,
    );
    expect(cost.input).toBeCloseTo(1, 6);
  });

  it('explicit 模式：模型双套价生效（peakInput 优先）', () => {
    const ctx = buildPeakContext(peakSettings({ peakMode: 'explicit' }));
    const pricing = [
      {
        modelId: 'gpt-x',
        input: 1,
        output: 2,
        cacheRead: 0.1,
        cacheWrite: 0.5,
        peakInput: 3,
        peakOutput: 6,
      },
    ];
    const cost = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0 }),
      pricing,
      ctx,
    );
    // info 高峰：输入 3 + 输出 6（peakOutput 未录回退空闲 2？——回退空价格 2）
    expect(cost.input).toBeCloseTo(3, 6);
    expect(cost.output).toBeCloseTo(6, 6);
  });

  it('模型独立倍数覆盖全局倍数', () => {
    const ctx = buildPeakContext(peakSettings({ peakMultiplier: 2 }));
    const pricing = [{ modelId: 'gpt-x', input: 1, output: 2, cacheRead: 0.1, cacheWrite: 0.5, peakMultiplier: 3 }];
    const cost = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      pricing,
      ctx,
    );
    expect(cost.input).toBeCloseTo(3, 6);
  });

  it('模型独立时段覆盖全局时段（独立时段外按空闲价）', () => {
    const ctx = buildPeakContext(peakSettings());
    const pricing = [
      {
        modelId: 'gpt-x',
        input: 1,
        output: 2,
        cacheRead: 0.1,
        cacheWrite: 0.5,
        peakHours: [{ start: 20, end: 24 }],
      },
    ];
    // info 北京 10 点不在独立时段 20-24 → 空闲价
    const offPeak = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      pricing,
      ctx,
    );
    expect(offPeak.input).toBeCloseTo(1, 6);
    // info 北京 21 点在独立时段 → 高峰倍数
    const onPeak = computeEventCostCny(
      ev({ at: MON(21), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      pricing,
      ctx,
    );
    expect(onPeak.input).toBeCloseTo(2, 6);
  });

  it('用户自定义节假日合并内置表生效', () => {
    // info 2026-01-05 周一为用户自定义节假日
    const ctx = buildPeakContext(peakSettings({ holidays: ['2026-01-05'] }));
    const cost = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      PRICING,
      ctx,
    );
    expect(cost.input).toBeCloseTo(1, 6);
  });

  it('isBeijingPeakWith 判定：高峰/周末/节假日/补班', () => {
    const ctx = buildPeakContext(peakSettings());
    expect(isBeijingPeakWith(MON(10), ctx)).toBe(true);
    expect(isBeijingPeakWith(MON(20), ctx)).toBe(false);
    expect(isBeijingPeakWith(SAT(10), ctx)).toBe(false);
    expect(isBeijingPeakWith(HOLIDAY(10), ctx)).toBe(false);
    // info 补班日周六 10 点 → 高峰
    expect(isBeijingPeakWith(Date.UTC(2026, 1, 14, 10 - 8, 0, 0), ctx)).toBe(true);
  });

  it('小时桶 peak 标记跟随峰谷上下文', () => {
    const ctx = buildPeakContext(peakSettings());
    const buckets = aggregateUsageByHour(
      [ev({ at: MON(10), input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })],
      MON(9),
      MON(12),
      PRICING,
      ctx,
    );
    expect(buckets[0].peak).toBe(1);
  });

  // info —— 模型级 peakMode 覆盖（优先级最高）——

  it('模型 peakMode=off 覆盖全局 multiplier（全局开峰谷该模型仍全空闲价）', () => {
    const ctx = buildPeakContext(peakSettings());
    const pricing = [
      { modelId: 'gpt-x', input: 1, output: 2, cacheRead: 0.1, cacheWrite: 0.5, peakMode: 'off' as const },
    ];
    const cost = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      pricing,
      ctx,
    );
    expect(cost.input).toBeCloseTo(1, 6);
  });

  it('模型 peakMode=multiplier 覆盖全局 off', () => {
    const ctx = buildPeakContext(peakSettings({ peakMode: 'off' }));
    const pricing = [
      {
        modelId: 'gpt-x',
        input: 1,
        output: 2,
        cacheRead: 0.1,
        cacheWrite: 0.5,
        peakMode: 'multiplier' as const,
        peakMultiplier: 3,
      },
    ];
    const cost = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      pricing,
      ctx,
    );
    expect(cost.input).toBeCloseTo(3, 6);
  });

  it('模型 peakMode=explicit 覆盖全局 multiplier（双套价生效而非倍率）', () => {
    const ctx = buildPeakContext(peakSettings());
    const pricing = [
      {
        modelId: 'gpt-x',
        input: 1,
        output: 2,
        cacheRead: 0.1,
        cacheWrite: 0.5,
        peakMode: 'explicit' as const,
        peakInput: 5,
      },
    ];
    const cost = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0 }),
      pricing,
      ctx,
    );
    // info 高峰输入按双套价 5；输出未录 peak 桶回退空闲价 2（非倍率 4）
    expect(cost.input).toBeCloseTo(5, 6);
    expect(cost.output).toBeCloseTo(2, 6);
  });

  it('无模型 peakMode 时跟随全局模式（回归）', () => {
    const ctx = buildPeakContext(peakSettings({ peakMode: 'explicit' }));
    const pricing = [
      { modelId: 'gpt-x', input: 1, output: 2, cacheRead: 0.1, cacheWrite: 0.5, peakInput: 4 },
    ];
    const cost = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      pricing,
      ctx,
    );
    expect(cost.input).toBeCloseTo(4, 6);
  });
});
