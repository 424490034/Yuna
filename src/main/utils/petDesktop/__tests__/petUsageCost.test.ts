import {
  computeEventCostCny,
  aggregateLastTurnUsage,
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
import type { PetModelPrice, PetSettings } from '../petSettings';

/** 峰谷测试设置工厂（仅节假日/补班日日历仍在用；全局峰谷字段保留但不再参与计价） */
const peakSettings = (overrides?: Partial<PetSettings>): PetSettings => ({
  skin: 'whale',
  enabled: true,
  soundEnabled: true,
  soundVolume: 60,
  soundDataUrl: '',
  voiceAnnounceEnabled: false,
  voiceAnnounceVolume: 60,
  voiceAnnounceSourcePriority: 'cue',
  voiceAnnounceApproval: true,
  voiceAnnounceWorkStart: true,
  voiceAnnounceWorkEnd: true,
  voiceAnnounceSubtask: true,
  voiceAnnounceLongWork: true,
  voiceAnnounceMilestone: true,
  voiceAnnounceInteraction: true,
  workOutputBubble: true,
  subagentBubble: true,
  bubbleNotice: true,
  downloadNotice: false,
  pomodoroEnabled: true,
  pomodoroMinutes: 25,
  nightCareEnabled: true,
  nightCareMinutes: 20,
  theaterEnabled: true,
  size: 260,
  posX: null,
  posY: null,
  clickToIde: true,
  /** 联动启动（默认关闭） */
  launchWithIde: false,
  costEnabled: true,
  pricing: [],
  pricingCurrency: 'USD',
  usdToCny: 6.6693,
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

/** 固定北京时间事件时刻构造器（北京 hour → 对应 UTC 时间戳；day=2026-01） */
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
  providerId: 'prov-a',
  threadId: 't1',
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  purpose: 'turn',
  ...overrides,
});

/** 价目工厂（新口径必填字段默认补齐） */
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

/** 基础价目表 */
const PRICING: PetModelPrice[] = [price()];
/** 单模型峰谷价目（工作日 9-12 / 14-18 高峰 ×2） */
const PEAK_PRICING: PetModelPrice[] = [
  price({
    peakMode: 'multiplier',
    peakMultiplier: 2,
    peakHours: [
      { start: 9, end: 12 },
      { start: 14, end: 18 },
    ],
  }),
];

describe('petUsageCost', () => {
  it('单事件费用三桶计算正确', () => {
    const cost = computeEventCostCny(
      ev({ input: 1_000_000, output: 500_000, cacheRead: 2_000_000, cacheWrite: 100_000 }),
      PRICING,
    );
    expect(cost.input).toBeCloseTo(1, 6);
    expect(cost.output).toBeCloseTo(1, 6);
    expect(cost.cacheRead).toBeCloseTo(0.2, 6);
    expect(cost.cacheWrite).toBeCloseTo(0.05, 6);
    expect(cost.total).toBeCloseTo(2.25, 6);
  });

  it('含缓存总 prompt 的输入桶只计未缓存部分', () => {
    const cost = computeEventCostCny(
      ev({ input: 3_000_000, output: 0, cacheRead: 2_000_000, cacheWrite: 100_000 }),
      PRICING,
    );
    // info 未缓存输入 = 3M - 2M - 0.1M = 0.9M
    expect(cost.input).toBeCloseTo(0.9, 6);
    expect(cost.cacheRead).toBeCloseTo(0.2, 6);
    expect(cost.cacheWrite).toBeCloseTo(0.05, 6);
    expect(cost.total).toBeCloseTo(1.15, 6);
    const summary = aggregateThreadUsage(
      [ev({ at: 1000, input: 3_000_000, output: 0, cacheRead: 2_000_000, cacheWrite: 100_000 })],
      't1',
      0,
      2000,
      PRICING,
    );
    expect(summary.inputTokens).toBe(900_000);
    expect(summary.cacheReadTokens).toBe(2_000_000);
  });

  it('缓存节省 = 全量未缓存 prompt 成本 − 实际四桶 prompt 成本', () => {
    const cost = computeEventCostCny(
      ev({ input: 3_000_000, output: 0, cacheRead: 2_000_000, cacheWrite: 100_000 }),
      PRICING,
    );
    // info 全量未缓存 prompt 成本 = 3M × 1 = 3；实际 prompt = 0.9 + 0.2 + 0.05 = 1.15
    expect(cost.saved).toBeCloseTo(1.85, 6);
  });

  it('最近一轮只取 turn / turn-error，忽略预热与子代理', () => {
    const events = [
      ev({ at: 1000, purpose: 'turn', input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      ev({ at: 2000, purpose: 'cache-warm', input: 5_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      ev({ at: 3000, purpose: 'subagent', input: 3_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      ev({ at: 4000, purpose: 'turn-error', input: 2_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
    ];
    const last = aggregateLastTurnUsage(events, 't1', 0, 5000, PRICING);
    expect(last?.turnCount).toBe(1);
    expect(last?.inputTokens).toBe(2_000_000);
  });

  it('无轮次事件时最近一轮返回 null', () => {
    const events = [
      ev({ at: 1000, purpose: 'cache-warm', input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
    ];
    expect(aggregateLastTurnUsage(events, 't1', 0, 5000, PRICING)).toBeNull();
  });

  it('会话聚合：未命中费用高于命中，但缓存节省仍大于未命中费用', () => {
    const events = [
      ev({ at: 1000, modelId: 'deepseek-v4-flash', input: 137_937, output: 587, cacheRead: 128_512 }),
      ev({ at: 2000, modelId: 'deepseek-v4-flash', input: 189_285, output: 516, cacheRead: 183_808 }),
      ev({ at: 3000, modelId: 'deepseek-v4-flash', input: 206_528, output: 633, cacheRead: 122_752 }),
      ev({ at: 4000, modelId: 'deepseek-v4-flash', input: 86_212, output: 79, cacheRead: 80_128 }),
    ];
    const summary = aggregateThreadUsage(events, 't1', 0, 5000, []);
    expect(summary.inputTokens).toBe(104_762);
    expect(summary.cacheReadTokens).toBe(515_200);
    expect(summary.input).toBeCloseTo(0.0314286, 7);
    expect(summary.cacheRead).toBeCloseTo(0.0030912, 7);
    // info 缓存节省 0.1515 远大于未命中费用 0.0314：命中单价低带来的节省已覆盖未命中支出
    expect(summary.saved).toBeCloseTo(0.1514688, 7);
    expect(summary.saved ?? 0).toBeGreaterThan(summary.input);
  });

  it('目录口径：DeepSeek 命中 token 远多于未命中时，未命中费用仍可能更高（单价差 50 倍）', () => {
    // info 真实样本：input 189285 含 cacheRead 183808，真实未缓存输入仅 5477
    const cost = computeEventCostCny(
      ev({
        modelId: 'deepseek-v4-flash',
        providerId: 'prov-a',
        input: 189_285,
        output: 516,
        cacheRead: 183_808,
        cacheWrite: 0,
      }),
      [],
    );
    expect(cost.input).toBeCloseTo(0.0016431, 8);
    expect(cost.cacheRead).toBeCloseTo(0.001102848, 8);
    expect(cost.output).toBeCloseTo(0.0006192, 8);
    expect(cost.saved).toBeCloseTo(0.054039552, 8);
    // info 命中 token 是未命中的 33 倍，但输入单价是缓存读单价的 50 倍，故未命中费用更高
    expect(cost.input).toBeGreaterThan(cost.cacheRead);
  });

  it('无价目模型费用为 0', () => {
    const cost = computeEventCostCny(ev({ modelId: 'unknown' }), PRICING);
    expect(cost.total).toBe(0);
  });

  it('按 modelId 命名空间前缀匹配价目', () => {
    const pricing = [price({ modelId: 'deepseek/', input: 1, output: 2, cacheRead: 0, cacheWrite: 0 })];
    expect(findModelPrice('deepseek/chat', pricing)).not.toBeNull();
    expect(findModelPrice('deepseek/chat', pricing)?.input).toBe(1);
    expect(findModelPrice('other/chat', pricing)).toBeNull();
  });

  it('同模型 id 跨 provider 开关生效', () => {
    const exact = [price({ providerId: 'prov-a', crossProvider: false })];
    expect(findModelPrice('gpt-x', exact, 'prov-a')).not.toBeNull();
    expect(findModelPrice('gpt-x', exact, 'prov-b')).toBeNull();
    expect(findModelPrice('gpt-x', [price({ crossProvider: true })], 'prov-b')).not.toBeNull();
  });

  it('provider key 归一化 ocp- 前缀后匹配', () => {
    const pricing = [price({ providerId: 'ocp-prov-a', crossProvider: false })];
    expect(findModelPrice('gpt-x', pricing, 'prov-a')).not.toBeNull();
  });

  it('provider 精确匹配优先于跨 provider 继承', () => {
    const pricing = [
      price({ providerId: 'prov-b', crossProvider: true, input: 10 }),
      price({ providerId: 'prov-a', crossProvider: false, input: 1 }),
    ];
    expect(findModelPrice('gpt-x', pricing, 'prov-a')?.input).toBe(1);
    expect(findModelPrice('gpt-x', pricing, 'prov-c')?.input).toBe(10);
  });

  it('人民币价目按全局美元换算', () => {
    const ctx = buildPeakContext(peakSettings());
    const pricing = [price({ currency: 'CNY', input: 6.6693, output: 0, cacheRead: 0, cacheWrite: 0 })];
    const cost = computeEventCostCny(ev({ input: 1_000_000 }), pricing, ctx);
    expect(cost.input).toBeCloseTo(1, 6);
    expect(cost.total).toBeCloseTo(1, 6);
  });

  it('美元价目按全局人民币换算', () => {
    const ctx = buildPeakContext(peakSettings({ pricingCurrency: 'CNY' }));
    const pricing = [price({ currency: 'USD', input: 1, output: 0, cacheRead: 0, cacheWrite: 0 })];
    const cost = computeEventCostCny(ev({ input: 1_000_000 }), pricing, ctx);
    expect(cost.input).toBeCloseTo(6.6693, 6);
  });

  it('未配置汇率时跨币种费用记 0', () => {
    const ctx = buildPeakContext(peakSettings({ usdToCny: 0 }));
    const pricing = [price({ currency: 'CNY', input: 1, output: 0, cacheRead: 0, cacheWrite: 0 })];
    const cost = computeEventCostCny(ev({ input: 1_000_000 }), pricing, ctx);
    expect(cost.total).toBe(0);
  });

  it('未配置价目时回落内置目录（USD）并换算全局币种', () => {
    const ctx = buildPeakContext(peakSettings({ pricingCurrency: 'CNY' }));
    const cost = computeEventCostCny(
      ev({ modelId: 'deepseek-flash', input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      [],
      ctx,
    );
    expect(cost.total).toBeCloseTo(0.3 * 6.6693, 6);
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
    const at = Date.UTC(2026, 0, 1, 20, 0, 0);
    const events = [ev({ at, input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 })];
    const buckets = aggregateUsageByHour(events, at - 1, at + 1, PRICING);
    expect(buckets).toHaveLength(1);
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

  it('百分比加价：基础价上浮 20%', () => {
    const cost = computeEventCostCny(
      ev({ input: 1_000_000 }),
      [price({ markupMode: 'percent', markupValue: 20 })],
    );
    expect(cost.input).toBeCloseTo(1.2, 6);
  });

  it('倍率加价：基础价 ×1.5', () => {
    const cost = computeEventCostCny(
      ev({ input: 1_000_000 }),
      [price({ markupMode: 'multiplier', markupValue: 1.5 })],
    );
    expect(cost.input).toBeCloseTo(1.5, 6);
  });

  it('固定加价：各桶分别加 2 美元/百万 token', () => {
    const cost = computeEventCostCny(
      ev({ input: 1_000_000, output: 1_000_000 }),
      [price({ markupMode: 'fixed', markupValue: 2 })],
    );
    expect(cost.input).toBeCloseTo(3, 6);
    expect(cost.output).toBeCloseTo(4, 6);
  });

  it('加价在峰谷价之后执行', () => {
    const pricing = [
      price({
        peakMode: 'multiplier',
        peakMultiplier: 2,
        peakHours: [{ start: 9, end: 12 }],
        markupMode: 'percent',
        markupValue: 50,
      }),
    ];
    const cost = computeEventCostCny(ev({ at: MON(10), input: 1_000_000 }), pricing, buildPeakContext(peakSettings()));
    expect(cost.input).toBeCloseTo(3, 6);
  });

  it('multiplier 峰谷：工作日高峰按基础价×2 计费', () => {
    const cost = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      PEAK_PRICING,
      buildPeakContext(peakSettings()),
    );
    expect(cost.input).toBeCloseTo(2, 6);
  });

  it('multiplier 峰谷：工作日空闲时段按基础价', () => {
    const cost = computeEventCostCny(
      ev({ at: MON(20), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      PEAK_PRICING,
      buildPeakContext(peakSettings()),
    );
    expect(cost.input).toBeCloseTo(1, 6);
  });

  it('周末整天空闲价', () => {
    const cost = computeEventCostCny(
      ev({ at: SAT(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      PEAK_PRICING,
      buildPeakContext(peakSettings()),
    );
    expect(cost.input).toBeCloseTo(1, 6);
  });

  it('法定节假日整天空闲价（内置表内国庆）', () => {
    const cost = computeEventCostCny(
      ev({ at: HOLIDAY(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      PEAK_PRICING,
      buildPeakContext(peakSettings()),
    );
    expect(cost.input).toBeCloseTo(1, 6);
  });

  it('调休补班日周末按工作日计高峰', () => {
    const at = Date.UTC(2026, 1, 14, 10 - 8, 0, 0);
    const cost = computeEventCostCny(
      ev({ at, input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      PEAK_PRICING,
      buildPeakContext(peakSettings()),
    );
    expect(cost.input).toBeCloseTo(2, 6);
  });

  it('off 模式全按基础价', () => {
    const pricing = [price({ peakMode: 'off', peakMultiplier: 2 })];
    const cost = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      pricing,
      buildPeakContext(peakSettings()),
    );
    expect(cost.input).toBeCloseTo(1, 6);
  });

  it('explicit 模式：模型双套价生效（peakInput 优先）', () => {
    const pricing = [
      price({
        peakMode: 'explicit',
        peakInput: 3,
        peakOutput: 6,
        peakHours: [{ start: 9, end: 12 }],
      }),
    ];
    const cost = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0 }),
      pricing,
      buildPeakContext(peakSettings()),
    );
    expect(cost.input).toBeCloseTo(3, 6);
    expect(cost.output).toBeCloseTo(6, 6);
  });

  it('模型独立倍数生效', () => {
    const pricing = [
      price({ peakMode: 'multiplier', peakMultiplier: 3, peakHours: [{ start: 9, end: 12 }] }),
    ];
    const cost = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      pricing,
      buildPeakContext(peakSettings()),
    );
    expect(cost.input).toBeCloseTo(3, 6);
  });

  it('模型独立时段生效（时段外按基础价）', () => {
    const pricing = [
      price({ peakMode: 'multiplier', peakMultiplier: 2, peakHours: [{ start: 20, end: 24 }] }),
    ];
    const offPeak = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      pricing,
      buildPeakContext(peakSettings()),
    );
    expect(offPeak.input).toBeCloseTo(1, 6);
    const onPeak = computeEventCostCny(
      ev({ at: MON(21), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      pricing,
      buildPeakContext(peakSettings()),
    );
    expect(onPeak.input).toBeCloseTo(2, 6);
  });

  it('模型未配置峰谷时按基础价（不再跟随全局峰谷）', () => {
    const cost = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      PRICING,
      buildPeakContext(peakSettings({ peakMode: 'explicit', peakMultiplier: 2 })),
    );
    expect(cost.input).toBeCloseTo(1, 6);
  });

  it('用户自定义节假日合并内置表生效', () => {
    const cost = computeEventCostCny(
      ev({ at: MON(10), input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }),
      PEAK_PRICING,
      buildPeakContext(peakSettings({ holidays: ['2026-01-05'] })),
    );
    expect(cost.input).toBeCloseTo(1, 6);
  });

  it('isBeijingPeakWith 判定：高峰/周末/节假日/补班', () => {
    const ctx = buildPeakContext(peakSettings());
    expect(isBeijingPeakWith(MON(10), ctx)).toBe(true);
    expect(isBeijingPeakWith(MON(20), ctx)).toBe(false);
    expect(isBeijingPeakWith(SAT(10), ctx)).toBe(false);
    expect(isBeijingPeakWith(HOLIDAY(10), ctx)).toBe(false);
    expect(isBeijingPeakWith(Date.UTC(2026, 1, 14, 10 - 8, 0, 0), ctx)).toBe(true);
  });

  it('小时桶 peak 标记跟随单模型峰谷', () => {
    const buckets = aggregateUsageByHour(
      [ev({ at: MON(10), input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })],
      MON(9),
      MON(12),
      PEAK_PRICING,
      buildPeakContext(peakSettings()),
    );
    expect(buckets[0].peak).toBe(1);
  });
});
