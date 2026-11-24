/**
 * 分维压测核心测试：分位/分桶计算、阈值决策、空样本与样本不足、噪声处理。
 */

import {
  buildIndexPerfDimensions,
  buildLspPerfDimensions,
  buildRpcPerfDimensions,
  formatDimensionKey,
} from '../../perfDimensions';
import {
  computeCalibrationStats,
  evaluateCalibration,
  prepareCalibrationSamples,
  roundUpCalibrationLimit,
  sanitizeCalibrationSamples,
  type CalibrationDecision,
  type CalibrationThresholdInput,
} from '../perfCalibrationCore';
import {
  EXCLUDED_CALIBRATION_RULES,
  formatCalibrationReport,
} from '../perfCalibrationReport';

/** 默认阈值输入 */
function threshold(overrides: Partial<CalibrationThresholdInput> = {}): CalibrationThresholdInput {
  return {
    limit: 100,
    mode: 'p95',
    minSamples: 1,
    noiseBandRatio: 0.2,
    raiseSafetyFactor: 1.1,
    ...overrides,
  };
}

/** 构造 1..count 的连续样本 */
function sequence(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 1);
}

describe('分位与样本预处理', () => {
  it('按 nearest-rank 计算 P50/P95/P99', () => {
    const stats = computeCalibrationStats(sequence(100));
    expect(stats.count).toBe(100);
    expect(stats.min).toBe(1);
    expect(stats.max).toBe(100);
    expect(stats.p50).toBe(50);
    expect(stats.p95).toBe(95);
    expect(stats.p99).toBe(99);
    expect(stats.mean).toBe(50.5);
  });

  it('空样本返回全零统计', () => {
    expect(computeCalibrationStats([])).toEqual({
      count: 0,
      min: 0,
      max: 0,
      p50: 0,
      p95: 0,
      p99: 0,
      mean: 0,
    });
  });

  it('清洗非有限值与负值', () => {
    expect(sanitizeCalibrationSamples([1, Number.NaN, -1, Number.POSITIVE_INFINITY, 3])).toEqual([
      1, 3,
    ]);
  });

  it('丢弃预热样本后计算分位', () => {
    const prepared = prepareCalibrationSamples([9_999, 9_998, 10, 20, 30], {
      warmup: 2,
      trimTopRatio: 0,
    });
    expect(prepared).toEqual([10, 20, 30]);
  });

  it('裁剪尾部极端噪声但至少保留一条样本', () => {
    const prepared = prepareCalibrationSamples([10, 11, 12, 13, 10_000], {
      warmup: 0,
      trimTopRatio: 0.5,
    });
    expect(prepared).toEqual([10, 11, 12]);
    const single = prepareCalibrationSamples([10_000], { warmup: 0, trimTopRatio: 0.9 });
    expect(single).toEqual([10_000]);
  });
});

describe('阈值决策', () => {
  it('样本不足时标记 insufficient 且不调整阈值', () => {
    const decision = evaluateCalibration({
      probe: 'index.sync.small',
      metric: 'index',
      dimensionKey: 'index|rootScale=small',
      stats: computeCalibrationStats([500, 600]),
      threshold: threshold({ limit: 1_500, minSamples: 5 }),
    });
    expect(decision.status).toBe('insufficient');
    expect(decision.recommendedLimit).toBe(1_500);
  });

  it('观测低于阈值时保持阈值并给出余量', () => {
    const decision = evaluateCalibration({
      probe: 'rpc.normal',
      metric: 'rpc',
      dimensionKey: 'rpc|routeGroup=ai|ioClass=normal|stream=0',
      stats: computeCalibrationStats(sequence(100)),
      threshold: threshold({ limit: 1_000 }),
    });
    expect(decision.status).toBe('keep');
    expect(decision.recommendedLimit).toBe(1_000);
    expect(decision.headroomRatio).toBeGreaterThan(0.8);
  });

  it('轻微超出落在噪声带宽内时保持阈值', () => {
    const samples = [...Array.from({ length: 90 }, () => 50), ...Array.from({ length: 10 }, () => 115)];
    const decision = evaluateCalibration({
      probe: 'lsp.hover',
      metric: 'lsp',
      dimensionKey: 'lsp|server=typescript|operation=hover|rootScale=small',
      stats: computeCalibrationStats(samples),
      threshold: threshold({ limit: 100, noiseBandRatio: 0.2 }),
    });
    expect(decision.status).toBe('keep');
  });

  it('明显超出且越过噪声带宽时建议上调并向上取整', () => {
    const samples = Array.from({ length: 100 }, (_, index) => (index < 90 ? 50 : 400));
    const decision = evaluateCalibration({
      probe: 'index.sync.large',
      metric: 'index',
      dimensionKey: 'index|rootScale=large',
      stats: computeCalibrationStats(samples),
      threshold: threshold({ limit: 300, raiseSafetyFactor: 1.1 }),
    });
    expect(decision.status).toBe('raise');
    expect(decision.observed).toBe(400);
    expect(decision.recommendedLimit).toBeGreaterThanOrEqual(440);
    expect(decision.recommendedLimit % 10).toBe(0);
    expect(decision.recommendedLimit).toBeGreaterThanOrEqual(decision.limit);
  });

  it('latest 模式按最大值判定', () => {
    const decision = evaluateCalibration({
      probe: 'handles',
      metric: 'handles',
      dimensionKey: '',
      stats: computeCalibrationStats([10, 20, 5_000]),
      threshold: threshold({ limit: 2_048, mode: 'latest' }),
    });
    expect(decision.status).toBe('raise');
    expect(decision.mode).toBe('latest');
  });

  it('建议阈值取整到易读刻度且不会低于当前阈值', () => {
    expect(roundUpCalibrationLimit(1)).toBe(1);
    expect(roundUpCalibrationLimit(123)).toBe(130);
    expect(roundUpCalibrationLimit(1_234)).toBe(1_300);
    expect(roundUpCalibrationLimit(Number.NaN)).toBe(1);
  });
});

describe('分桶与维度键', () => {
  it('索引按文件数分桶并生成有界键', () => {
    expect(formatDimensionKey('index', buildIndexPerfDimensions(0))).toBe('index|rootScale=empty');
    expect(formatDimensionKey('index', buildIndexPerfDimensions(100))).toBe('index|rootScale=small');
    expect(formatDimensionKey('index', buildIndexPerfDimensions(600))).toBe('index|rootScale=medium');
    expect(formatDimensionKey('index', buildIndexPerfDimensions(6_000))).toBe('index|rootScale=large');
  });

  it('RPC 区分普通流式与下载 Git 维度', () => {
    expect(formatDimensionKey('rpc', buildRpcPerfDimensions('/ai/sessions/list'))).toBe(
      'rpc|routeGroup=ai|ioClass=normal|stream=0',
    );
    expect(formatDimensionKey('rpc', buildRpcPerfDimensions('/ai/discussion/events'))).toBe(
      'rpc|routeGroup=ai|ioClass=normal|stream=1',
    );
    expect(formatDimensionKey('rpc', buildRpcPerfDimensions('/common/files/download'))).toBe(
      'rpc|routeGroup=common|ioClass=download|stream=0',
    );
    expect(formatDimensionKey('rpc', buildRpcPerfDimensions('/ide/git/rpc'))).toBe(
      'rpc|routeGroup=ide|ioClass=git|stream=0',
    );
  });

  it('LSP 按 server/操作/根规模生成有界键', () => {
    expect(
      formatDimensionKey(
        'lsp',
        buildLspPerfDimensions({
          serverId: 'typescript-language-server',
          method: 'textDocument/references',
          rootScale: 'medium',
        }),
      ),
    ).toBe('lsp|server=typescript|operation=references|rootScale=medium');
  });
});

describe('报告与排除维度', () => {
  it('默认排除下载与批量 Git', () => {
    const ids = EXCLUDED_CALIBRATION_RULES.map((rule) => rule.id);
    expect(ids).toEqual(['rpc.download', 'rpc.git']);
    for (const rule of EXCLUDED_CALIBRATION_RULES) {
      expect(rule.limit).toBeGreaterThan(0);
    }
  });

  it('文本报告包含总览、分维与排除维度分段', () => {
    const decision = evaluateCalibration({
      probe: 'rpc.normal',
      metric: 'rpc',
      dimensionKey: 'rpc|routeGroup=ai|ioClass=normal|stream=0',
      stats: computeCalibrationStats([1, 2, 3, 4, 5]),
      threshold: threshold({ limit: 120 }),
    }) as CalibrationDecision;
    const text = formatCalibrationReport({
      generatedAt: 0,
      profile: 'small',
      nodeVersion: 'v24.15.0',
      platform: 'win32',
      warmup: 2,
      trimTopRatio: 0,
      overall: [{ metric: 'rpc', stats: decision.stats, decision }],
      dimensions: [decision],
      excluded: EXCLUDED_CALIBRATION_RULES,
      notes: ['仅覆盖本地进程内路径'],
    });
    expect(text).toContain('[总览]');
    expect(text).toContain('[分维]');
    expect(text).toContain('[排除维度]');
    expect(text).toContain('rpc.download');
    expect(text).toContain('仅覆盖本地进程内路径');
  });
});
