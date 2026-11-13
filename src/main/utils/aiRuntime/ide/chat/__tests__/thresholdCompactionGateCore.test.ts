/**
 * 阈值压缩统一预闸测试 — 固定上下文超恢复带与上轮未降两条抑制路径。
 */

import { evaluateThresholdCompactionGate } from '../thresholdCompactionGateCore';

describe('evaluateThresholdCompactionGate 阈值压缩预闸', () => {
  it('固定上下文超出恢复带时跳过并阻断自动续跑', () => {
    const decision = evaluateThresholdCompactionGate({
      fixedContextTokens: 85_000,
      thresholdTokens: 100_000,
    });
    expect(decision.action).toBe('skip');
    if (decision.action !== 'skip') {
      throw new Error('应命中固定上下文死路');
    }
    expect(decision.reason).toBe('fixed-context-dead-end');
    expect(decision.blockAutoContinue).toBe(true);
    expect(decision.recoveryBandTokens).toBe(80_000);
  });

  it('固定上下文恰好等于恢复带时仍允许压缩', () => {
    const decision = evaluateThresholdCompactionGate({
      fixedContextTokens: 80_000,
      thresholdTokens: 100_000,
    });
    expect(decision.action).toBe('allow');
  });

  it('上轮压缩后残余不低于阈值时跳过本轮且不阻断续跑', () => {
    const decision = evaluateThresholdCompactionGate({
      fixedContextTokens: 10_000,
      thresholdTokens: 100_000,
      lastCompactionTokensAfter: 100_000,
    });
    expect(decision.action).toBe('skip');
    if (decision.action !== 'skip') {
      throw new Error('应命中上轮未降抑制');
    }
    expect(decision.reason).toBe('last-pass-no-progress');
    expect(decision.blockAutoContinue).toBe(false);
  });

  it('上轮压缩后残余低于阈值时允许压缩', () => {
    const decision = evaluateThresholdCompactionGate({
      fixedContextTokens: 10_000,
      thresholdTokens: 100_000,
      lastCompactionTokensAfter: 99_999,
    });
    expect(decision.action).toBe('allow');
  });

  it('当前上下文未超阈值时即便固定上下文越带也放行', () => {
    const decision = evaluateThresholdCompactionGate({
      fixedContextTokens: 90_000,
      thresholdTokens: 100_000,
      currentContextTokens: 100_000,
      lastCompactionTokensAfter: 120_000,
    });
    expect(decision.action).toBe('allow');
  });

  it('手动或显式豁免时允许压缩', () => {
    const decision = evaluateThresholdCompactionGate({
      fixedContextTokens: 90_000,
      thresholdTokens: 100_000,
      lastCompactionTokensAfter: 120_000,
      exempt: true,
    });
    expect(decision.action).toBe('allow');
  });

  it('阈值未知或非正时不做抑制', () => {
    expect(
      evaluateThresholdCompactionGate({
        fixedContextTokens: 90_000,
        thresholdTokens: 0,
        lastCompactionTokensAfter: 120_000,
      }).action,
    ).toBe('allow');
    expect(
      evaluateThresholdCompactionGate({
        fixedContextTokens: 90_000,
        thresholdTokens: Number.NaN,
      }).action,
    ).toBe('allow');
  });

  it('固定上下文死路优先于上轮未降判定', () => {
    const decision = evaluateThresholdCompactionGate({
      fixedContextTokens: 90_000,
      thresholdTokens: 100_000,
      lastCompactionTokensAfter: 110_000,
    });
    expect(decision.action).toBe('skip');
    if (decision.action !== 'skip') {
      throw new Error('应命中固定上下文死路');
    }
    expect(decision.reason).toBe('fixed-context-dead-end');
    expect(decision.blockAutoContinue).toBe(true);
  });
});
