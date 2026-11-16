/**
 * 逐轮上下文 / 缓存指标测试 — 构造、wire 一致性、聚合回读与展示
 */
import {
  aggregateTurnContextMetrics,
  buildTurnContextMetrics,
  formatTurnContextMetrics,
  isTurnContextMetricsConsistent,
  type TurnContextMetricSample,
} from '../contextReportCore';

/** wire 用量样本（provider 报告原值） */
const WIRE_USAGE = {
  inputTokens: 120_000,
  outputTokens: 2_000,
  cacheReadTokens: 90_000,
  cacheWriteTokens: 12_000,
};

describe('buildTurnContextMetrics', () => {
  it('缓存读写直接取 wire 原值并计算占用占比', () => {
    const metrics = buildTurnContextMetrics({
      usage: WIRE_USAGE,
      contextUsedTokens: 120_000,
      contextWindowTokens: 200_000,
    });
    expect(metrics).toEqual({
      cacheReadTokens: 90_000,
      cacheWriteTokens: 12_000,
      contextUsedTokens: 120_000,
      contextWindowTokens: 200_000,
      contextUsageRatio: 0.6,
      compactionLevel: 'none',
    });
    expect(isTurnContextMetricsConsistent(metrics, WIRE_USAGE)).toBe(true);
  });

  it('压缩轮记录压缩前后与压缩动作', () => {
    const metrics = buildTurnContextMetrics({
      usage: WIRE_USAGE,
      contextUsedTokens: 60_000,
      contextWindowTokens: 200_000,
      preCompactTokens: 180_000,
      compactionLevel: 'summary',
    });
    expect(metrics.preCompactTokens).toBe(180_000);
    expect(metrics.postCompactTokens).toBe(60_000);
    expect(metrics.compactionLevel).toBe('summary');
  });

  it('未压缩轮不写压缩前后字段（避免误读为压缩后等于压缩前）', () => {
    const metrics = buildTurnContextMetrics({
      usage: WIRE_USAGE,
      contextUsedTokens: 100,
      contextWindowTokens: 1_000,
    });
    expect(metrics.preCompactTokens).toBeUndefined();
    expect(metrics.postCompactTokens).toBeUndefined();
  });

  it('窗口未知时占比为 0 且不越界', () => {
    const metrics = buildTurnContextMetrics({
      usage: WIRE_USAGE,
      contextUsedTokens: 500,
      contextWindowTokens: 0,
    });
    expect(metrics.contextUsageRatio).toBe(0);
  });

  it('非法用量归零且指标不含任何文本字段', () => {
    const metrics = buildTurnContextMetrics({
      usage: {
        inputTokens: Number.NaN,
        outputTokens: -1,
        cacheReadTokens: Number.POSITIVE_INFINITY,
        cacheWriteTokens: -5,
      },
      contextUsedTokens: -10,
      contextWindowTokens: -1,
    });
    expect(metrics.cacheReadTokens).toBe(0);
    expect(metrics.cacheWriteTokens).toBe(0);
    expect(metrics.contextUsedTokens).toBe(0);
    // info 隐私门：指标形状只允许数值与枚举字段
    expect(Object.keys(metrics).sort()).toEqual(
      ['cacheReadTokens', 'cacheWriteTokens', 'compactionLevel', 'contextUsedTokens', 'contextUsageRatio', 'contextWindowTokens'].sort(),
    );
  });
});

describe('isTurnContextMetricsConsistent', () => {
  it('缓存读写与 wire 不一致时判定不一致', () => {
    const metrics = buildTurnContextMetrics({
      usage: WIRE_USAGE,
      contextUsedTokens: 10,
      contextWindowTokens: 100,
    });
    expect(isTurnContextMetricsConsistent(metrics, { ...WIRE_USAGE, cacheReadTokens: 1 })).toBe(false);
    expect(isTurnContextMetricsConsistent(metrics, { ...WIRE_USAGE, cacheWriteTokens: 0 })).toBe(false);
  });

  it('占用超过窗口时判定不一致', () => {
    const metrics = buildTurnContextMetrics({
      usage: WIRE_USAGE,
      contextUsedTokens: 200,
      contextWindowTokens: 100,
    });
    expect(isTurnContextMetricsConsistent(metrics, WIRE_USAGE)).toBe(false);
  });

  it('窗口未知时跳过占用越界检查', () => {
    const metrics = buildTurnContextMetrics({
      usage: WIRE_USAGE,
      contextUsedTokens: 999_999,
      contextWindowTokens: 0,
    });
    expect(isTurnContextMetricsConsistent(metrics, WIRE_USAGE)).toBe(true);
  });
});

describe('aggregateTurnContextMetrics', () => {
  /** 构造指标样本 */
  function sample(overrides: Partial<TurnContextMetricSample> = {}): TurnContextMetricSample {
    return {
      at: 1,
      cacheReadTokens: 100,
      cacheWriteTokens: 10,
      contextUsedTokens: 500,
      contextWindowTokens: 1_000,
      contextUsageRatio: 0.5,
      compactionLevel: 'none',
      ...overrides,
    };
  }

  it('聚合缓存合计、平均与最高占比', () => {
    const aggregate = aggregateTurnContextMetrics([
      sample(),
      sample({ cacheReadTokens: 300, cacheWriteTokens: 30, contextUsageRatio: 0.9 }),
    ]);
    expect(aggregate).toMatchObject({
      turns: 2,
      cacheReadTokens: 400,
      cacheWriteTokens: 40,
      averageContextUsageRatio: 0.7,
      peakContextUsageRatio: 0.9,
      compactedTurns: 0,
      averageCompactionFreedTokens: null,
    });
  });

  it('压缩轮按压缩前后差值计入平均释放量', () => {
    const aggregate = aggregateTurnContextMetrics([
      sample({ compactionLevel: 'summary', preCompactTokens: 900, postCompactTokens: 500 }),
      sample({ compactionLevel: 'summary', preCompactTokens: 900, postCompactTokens: 700 }),
    ]);
    expect(aggregate.compactedTurns).toBe(2);
    expect(aggregate.averageCompactionFreedTokens).toBe(300);
  });

  it('无样本时各项回读为空', () => {
    expect(aggregateTurnContextMetrics([])).toEqual({
      turns: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      averageContextUsageRatio: null,
      peakContextUsageRatio: null,
      compactedTurns: 0,
      averageCompactionFreedTokens: null,
    });
  });
});

describe('formatTurnContextMetrics', () => {
  it('无轮次时给出空态文案', () => {
    expect(
      formatTurnContextMetrics(aggregateTurnContextMetrics([])),
    ).toContain('no recorded turns');
  });

  it('有压缩轮时追加释放量行', () => {
    const text = formatTurnContextMetrics(
      aggregateTurnContextMetrics([
        {
          at: 1,
          cacheReadTokens: 100,
          cacheWriteTokens: 10,
          contextUsedTokens: 500,
          contextWindowTokens: 1_000,
          contextUsageRatio: 0.5,
          preCompactTokens: 800,
          postCompactTokens: 500,
          compactionLevel: 'summary',
        },
      ]),
    );
    expect(text).toContain('1 turns');
    expect(text).toContain('cache read 100');
    expect(text).toContain('avg 50.0%');
    expect(text).toContain('avg freed 300 tokens');
  });
});
