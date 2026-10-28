/**
 * modelCompactionThresholdCore 测试 — 窗口档位映射 / 短窗阈值不高于长窗 / 缺省回退统一公式
 */
import { computeCompactTokenLimit } from '../../../../../../shared/ai/ideContextWindow';
import {
  MODEL_WINDOW_TIERS,
  MIN_MODEL_COMPACT_THRESHOLD_TOKENS,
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
    expect(result.thresholdTokens).toBe(836_073);
  });
});
