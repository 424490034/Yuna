/**
 * @jest-environment node
 */
// info 压缩摘要预算与 handoff 超时解析单测（compaction.summaryMaxTokens / handoffTimeoutSeconds）
import {
  COMPACTION_RECOVERY_BAND,
  MAX_SUMMARY_TOKENS,
  resolveHandoffTimeoutMs,
  resolveSummaryMaxTokens,
} from '../compactionSettings';

describe('resolveSummaryMaxTokens', () => {
  it('未设置时沿用 min(0.8×reserve, 16384)', () => {
    expect(resolveSummaryMaxTokens({ reserveTokens: 16384 })).toBe(
      Math.floor(COMPACTION_RECOVERY_BAND * 16384),
    );
    expect(resolveSummaryMaxTokens({ reserveTokens: 16384 })).toBe(13107);
    expect(resolveSummaryMaxTokens({ reserveTokens: 1_000_000 })).toBe(MAX_SUMMARY_TOKENS);
  });

  it('reserve 非正时回退默认预留', () => {
    expect(resolveSummaryMaxTokens({ reserveTokens: 0 })).toBe(13107);
    expect(resolveSummaryMaxTokens({ reserveTokens: -1 })).toBe(13107);
  });

  it('显式配置直接采用，并 clamp 到摘要模型 maxTokens', () => {
    expect(resolveSummaryMaxTokens({ reserveTokens: 16384, configured: 8000 })).toBe(8000);
    expect(
      resolveSummaryMaxTokens({ reserveTokens: 16384, configured: 8000, modelMaxTokens: 4000 }),
    ).toBe(4000);
  });

  it('显式配置不套默认 16384 硬上限（尊重调参）', () => {
    expect(resolveSummaryMaxTokens({ reserveTokens: 16384, configured: 32000 })).toBe(32000);
  });

  it('非正/非法配置回退默认派生', () => {
    expect(resolveSummaryMaxTokens({ reserveTokens: 16384, configured: 0 })).toBe(13107);
    expect(resolveSummaryMaxTokens({ reserveTokens: 16384, configured: -5 })).toBe(13107);
    expect(resolveSummaryMaxTokens({ reserveTokens: 16384, configured: Number.NaN })).toBe(13107);
  });
});

describe('resolveHandoffTimeoutMs', () => {
  it('0 / undefined / 非法 → 关闭（0）', () => {
    expect(resolveHandoffTimeoutMs()).toBe(0);
    expect(resolveHandoffTimeoutMs(0)).toBe(0);
    expect(resolveHandoffTimeoutMs(-1)).toBe(0);
    expect(resolveHandoffTimeoutMs(Number.NaN)).toBe(0);
  });

  it('正有限秒数换算毫秒', () => {
    expect(resolveHandoffTimeoutMs(300)).toBe(300_000);
    expect(resolveHandoffTimeoutMs(1.5)).toBe(1_500);
  });
});
