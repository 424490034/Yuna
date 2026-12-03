/**
 * modelCompactionThresholdCore 测试 — 窗口档位映射 / 短窗阈值不高于长窗 / 缺省回退统一公式 /
 * 可配覆盖（agent.compactionModelThresholds）命中与前缀匹配 / 零漂移
 */
import { computeCompactTokenLimit } from '../../../../../../shared/ai/ideContextWindow';
import {
  MODEL_WINDOW_TIERS,
  MIN_MODEL_COMPACT_THRESHOLD_TOKENS,
  DEFAULT_THRESHOLD_CEILING_TOKENS,
  parseModelCompactionThresholdConfig,
  resolveModelCompactionThreshold,
} from '../modelCompactionThresholdCore';

describe('窗口档位表', () => {
  it('档位随窗口上限递增且比例单调不减（短窗比例不高于长窗）', () => {
    for (let i = 1; i < MODEL_WINDOW_TIERS.length; i++) {
      const prev = MODEL_WINDOW_TIERS[i - 1]!;
      const curr = MODEL_WINDOW_TIERS[i]!;
      expect(curr.maxWindowTokens).toBeGreaterThan(prev.maxWindowTokens);
      expect(curr.ratio).toBeGreaterThanOrEqual(prev.ratio);
    }
  });

  it('各档位边界窗口命中预期档位', () => {
    expect(resolveModelCompactionThreshold(32_000).tierKey).toBe('tiny');
    expect(resolveModelCompactionThreshold(32_001).tierKey).toBe('small');
    expect(resolveModelCompactionThreshold(128_000).tierKey).toBe('small');
    expect(resolveModelCompactionThreshold(128_001).tierKey).toBe('standard');
    expect(resolveModelCompactionThreshold(1_000_000).tierKey).toBe('standard');
  });
});

describe('阈值解析', () => {
  it('短窗模型阈值不高于长窗（token 阈值随窗口单调不减）', () => {
    const windows = [8_000, 16_000, 32_000, 64_000, 128_000, 200_000, 272_000, 512_000, 1_000_000];
    let prev = 0;
    for (const window of windows) {
      const threshold = resolveModelCompactionThreshold(window, 16_384).thresholdTokens;
      expect(threshold).toBeGreaterThanOrEqual(prev);
      prev = threshold;
    }
  });

  it('标准档 200k 窗口按 85% 有效窗口触发', () => {
    expect(resolveModelCompactionThreshold(200_000, 16_384).thresholdTokens).toBe(156_073);
  });

  it('tiny 档 32k 窗口按 70% 有效窗口触发（更早压缩留反弹余量）', () => {
    expect(resolveModelCompactionThreshold(32_000, 16_384).thresholdTokens).toBe(10_931);
  });

  it('极小窗口不低于最小触发下限', () => {
    const result = resolveModelCompactionThreshold(2_048, 16_384);
    expect(result.source).toBe('tier');
    expect(result.thresholdTokens).toBe(MIN_MODEL_COMPACT_THRESHOLD_TOKENS);
  });

  it('窗口未知（非正数）回退统一公式 computeCompactTokenLimit', () => {
    for (const window of [0, -1]) {
      const result = resolveModelCompactionThreshold(window, 16_384);
      expect(result.source).toBe('fallback');
      expect(result.tierKey).toBeNull();
      expect(result.thresholdTokens).toBe(computeCompactTokenLimit(window, 16_384));
    }
  });

  it('来源标记：命中档位为 tier 且携带档位键', () => {
    const result = resolveModelCompactionThreshold(1_000_000, 16_384);
    expect(result.source).toBe('tier');
    expect(result.tierKey).toBe('standard');
    expect(result.thresholdTokens).toBe(DEFAULT_THRESHOLD_CEILING_TOKENS);
    expect(result.ceilingApplied).toBe(true);
  });

  it('宽窗口默认阈值封顶 690K（1M 窗口不再按 85% 触发）', () => {
    const result = resolveModelCompactionThreshold(1_000_000, 16_384);
    expect(result.thresholdTokens).toBe(690_000);
    expect(result.thresholdTokens).toBeLessThan(836_073);
  });

  it('未触及封顶的窗口保持原比例（200K 标准档 85% 不变）', () => {
    const result = resolveModelCompactionThreshold(200_000, 16_384);
    expect(result.thresholdTokens).toBe(156_073);
    expect(result.ceilingApplied).toBeUndefined();
  });
});

describe('可配覆盖解析（parseModelCompactionThresholdConfig）', () => {
  it('非对象/缺省值解析为关闭（enabled=false 空条目）', () => {
    for (const raw of [undefined, null, 'text', 42, [], { entries: [] }, { enabled: false, entries: [{ match: 'm', fixedTokens: 1 }] }]) {
      const config = parseModelCompactionThresholdConfig(raw);
      expect(config.enabled).toBe(false);
      expect(config.entries).toEqual([]);
    }
  });

  it('enabled=true 时保留合法条目，非法条目剔除', () => {
    const config = parseModelCompactionThresholdConfig({
      enabled: true,
      entries: [
        { match: 'glm-4.7', fixedTokens: 200_000 },
        { match: '', fixedTokens: 1 },
        { match: 'no-value' },
        { match: 'bad-threshold', threshold: -5 },
        { match: 'nan', threshold: Number.NaN },
        'not-object',
        null,
      ],
    });
    expect(config.enabled).toBe(true);
    expect(config.entries).toEqual([{ match: 'glm-4.7', fixedTokens: 200_000 }]);
  });
});

describe('可配覆盖接入（resolveModelCompactionThreshold 第三参）', () => {
  const config = (entries: unknown): unknown => ({ enabled: true, entries });

  it('fixedTokens 精确命中：直用为触发阈值且来源 config 携带命中键', () => {
    const result = resolveModelCompactionThreshold(200_000, 16_384, {
      config: config([{ match: 'glm-4.7', fixedTokens: 120_000 }]),
      model: { provider: 'zhipu', id: 'glm-4.7' },
    });
    expect(result.source).toBe('config');
    expect(result.tierKey).toBeNull();
    expect(result.thresholdTokens).toBe(120_000);
  });

  it('provider/id 复合键精确命中', () => {
    const result = resolveModelCompactionThreshold(200_000, 16_384, {
      config: config([{ match: 'zhipu/glm-4.7', fixedTokens: 90_000 }]),
      model: { provider: 'zhipu', id: 'glm-4.7' },
    });
    expect(result.source).toBe('config');
    expect(result.thresholdTokens).toBe(90_000);
  });

  it('前缀匹配（* 结尾）命中且最长前缀胜出', () => {
    const result = resolveModelCompactionThreshold(200_000, 16_384, {
      config: config([
        { match: 'glm*', fixedTokens: 60_000 },
        { match: 'glm-4*', fixedTokens: 70_000 },
      ]),
      model: { provider: 'zhipu', id: 'glm-4.7' },
    });
    expect(result.source).toBe('config');
    expect(result.thresholdTokens).toBe(70_000);
  });

  it('精确命中优先于前缀命中', () => {
    const result = resolveModelCompactionThreshold(200_000, 16_384, {
      config: config([
        { match: 'glm-4.7*', fixedTokens: 60_000 },
        { match: 'glm-4.7', fixedTokens: 90_000 },
      ]),
      model: { id: 'glm-4.7' },
    });
    expect(result.thresholdTokens).toBe(90_000);
  });

  it('threshold 按窗口折算（基础窗口走档位表口径）', () => {
    const result = resolveModelCompactionThreshold(200_000, 16_384, {
      config: config([{ match: 'glm-4.7', threshold: 100_000 }]),
      model: { id: 'glm-4.7' },
    });
    const expected = resolveModelCompactionThreshold(100_000, 16_384);
    expect(result.source).toBe('config');
    expect(result.thresholdTokens).toBe(expected.thresholdTokens);
  });

  it('fixedTokens 超过模型窗口时回退统一公式并标记 fallback', () => {
    const result = resolveModelCompactionThreshold(200_000, 16_384, {
      config: config([{ match: '*', fixedTokens: 1_000_000 }]),
      model: { id: 'deepseek-v4.1-flash' },
    });
    const safeLimit = computeCompactTokenLimit(200_000, 16_384);
    expect(result.source).toBe('fallback');
    expect(result.thresholdTokens).toBe(safeLimit);
    expect(result.thresholdTokens).toBeLessThan(1_000_000);
  });

  it('fixedTokens 未超过模型窗口时保持原值', () => {
    const result = resolveModelCompactionThreshold(200_000, 16_384, {
      config: config([{ match: '*', fixedTokens: 120_000 }]),
      model: { id: 'deepseek-v4.1-flash' },
    });
    expect(result.thresholdTokens).toBe(120_000);
  });

  it('显式 fixedTokens 高于 690K 不受默认封顶（显式配置优先）', () => {
    const result = resolveModelCompactionThreshold(1_000_000, 16_384, {
      config: config([{ match: '*', fixedTokens: 800_000 }]),
      model: { id: 'wide-context-model' },
    });
    expect(result.source).toBe('config');
    expect(result.thresholdTokens).toBe(800_000);
    expect(result.ceilingApplied).toBeUndefined();
  });

  it('threshold 基础窗口超过模型窗口时按模型窗口钳制', () => {
    const result = resolveModelCompactionThreshold(200_000, 16_384, {
      config: config([{ match: '*', threshold: 400_000 }]),
      model: { id: 'deepseek-v4.1-flash' },
    });
    const baseline = resolveModelCompactionThreshold(200_000, 16_384);
    expect(result.source).toBe('config');
    expect(result.thresholdTokens).toBe(baseline.thresholdTokens);
  });

  it('fixedTokens 与 threshold 同条目并存时 fixedTokens 优先', () => {
    const result = resolveModelCompactionThreshold(200_000, 16_384, {
      config: config([{ match: 'glm-4.7', threshold: 400_000, fixedTokens: 88_000 }]),
      model: { id: 'glm-4.7' },
    });
    expect(result.thresholdTokens).toBe(88_000);
  });

  it('fixedTokens 极小值钳制最小触发下限', () => {
    const result = resolveModelCompactionThreshold(200_000, 16_384, {
      config: config([{ match: 'tiny', fixedTokens: 16 }]),
      model: { id: 'tiny' },
    });
    expect(result.thresholdTokens).toBe(MIN_MODEL_COMPACT_THRESHOLD_TOKENS);
  });

  it('enabled=false 零漂移（走既有档位表）', () => {
    const baseline = resolveModelCompactionThreshold(200_000, 16_384);
    const result = resolveModelCompactionThreshold(200_000, 16_384, {
      config: { enabled: false, entries: [{ match: 'glm-4.7', fixedTokens: 90_000 }] },
      model: { id: 'glm-4.7' },
    });
    expect(result.source).toBe(baseline.source);
    expect(result.tierKey).toBe(baseline.tierKey);
    expect(result.thresholdTokens).toBe(baseline.thresholdTokens);
  });

  it('无命中/无配置/无模型零漂移', () => {
    const baseline = resolveModelCompactionThreshold(200_000, 16_384);
    const cases: Array<{ config: unknown; model?: { id: string } }> = [
      { config: config([{ match: 'other*', fixedTokens: 90_000 }]), model: { id: 'glm-4.7' } },
      { config: config([{ match: 'glm-4.7', fixedTokens: 90_000 }]) },
      { config: undefined, model: { id: 'glm-4.7' } },
    ];
    for (const overrides of cases) {
      const result = resolveModelCompactionThreshold(200_000, 16_384, overrides);
      expect(result.source).toBe(baseline.source);
      expect(result.tierKey).toBe(baseline.tierKey);
      expect(result.thresholdTokens).toBe(baseline.thresholdTokens);
    }
  });
});

describe('配置阈值与不可裁剪前缀的有效性校验', () => {
  /** 构造已启用的阈值覆盖设置域 */
  const config = (entries: unknown): unknown => ({ enabled: true, entries });

  it('配置阈值不高于前缀时忽略覆盖，回落窗口档位阈值', () => {
    const baseline = resolveModelCompactionThreshold(200_000, 16_384);
    const result = resolveModelCompactionThreshold(200_000, 16_384, {
      config: config([{ match: '*', fixedTokens: 2_048 }]),
      model: { id: 'glm-5.3-flash' },
      immutablePrefixTokens: 18_000,
    });
    expect(result.source).toBe(baseline.source);
    expect(result.thresholdTokens).toBe(baseline.thresholdTokens);
  });

  it('配置阈值高于前缀时照常生效', () => {
    const result = resolveModelCompactionThreshold(200_000, 16_384, {
      config: config([{ match: '*', fixedTokens: 60_000 }]),
      model: { id: 'glm-5.3-flash' },
      immutablePrefixTokens: 18_000,
    });
    expect(result.source).toBe('config');
    expect(result.thresholdTokens).toBe(60_000);
  });

  it('未提供前缀时保持既有配置语义（零漂移）', () => {
    const result = resolveModelCompactionThreshold(200_000, 16_384, {
      config: config([{ match: '*', fixedTokens: 2_048 }]),
      model: { id: 'glm-5.3-flash' },
    });
    expect(result.source).toBe('config');
    expect(result.thresholdTokens).toBe(MIN_MODEL_COMPACT_THRESHOLD_TOKENS);
  });
});
