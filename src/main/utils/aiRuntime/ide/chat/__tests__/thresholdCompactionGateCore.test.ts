/**
 * 阈值压缩统一预闸测试 — 固定上下文超恢复带与上轮未降两条抑制路径。
 */

import {
  evaluateThresholdCompactionGate,
  evaluateThresholdCompactionGateAndConsume,
} from '../thresholdCompactionGateCore';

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

  it('小窗冷却期内跳过本轮且不阻断续跑', () => {
    const decision = evaluateThresholdCompactionGate({
      fixedContextTokens: 10_000,
      thresholdTokens: 100_000,
      currentContextTokens: 130_000,
      smallWindowCooldown: true,
    });
    expect(decision.action).toBe('skip');
    if (decision.action !== 'skip') {
      throw new Error('应命中冷却抑制');
    }
    expect(decision.reason).toBe('small-window-cooldown');
    expect(decision.blockAutoContinue).toBe(false);
  });

  it('固定上下文死路优先于小窗冷却', () => {
    const decision = evaluateThresholdCompactionGate({
      fixedContextTokens: 90_000,
      thresholdTokens: 100_000,
      currentContextTokens: 130_000,
      smallWindowCooldown: true,
    });
    expect(decision.action).toBe('skip');
    if (decision.action !== 'skip') {
      throw new Error('应命中固定上下文死路');
    }
    expect(decision.reason).toBe('fixed-context-dead-end');
  });

  it('冷却期内不消费上轮未降记录（冷却结束后仍可命中抑制）', () => {
    let consumed = 0;
    const decision = evaluateThresholdCompactionGateAndConsume(
      {
        fixedContextTokens: 10_000,
        thresholdTokens: 100_000,
        currentContextTokens: 130_000,
        lastCompactionTokensAfter: 120_000,
        smallWindowCooldown: true,
      },
      () => {
        consumed += 1;
      },
    );
    expect(decision.action).toBe('skip');
    if (decision.action !== 'skip') {
      throw new Error('应命中冷却抑制');
    }
    expect(decision.reason).toBe('small-window-cooldown');
    expect(consumed).toBe(0);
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

describe('evaluateThresholdCompactionGateAndConsume 上轮未降一次性消费', () => {
  it('连续两轮都未降时第二轮恢复允许压缩', () => {
    // info 模拟进程级残余记录：首轮命中后按消费语义清除
    let storedTokensAfter: number | undefined = 120_000;
    const consume = (): void => {
      storedTokensAfter = undefined;
    };
    const evaluateRound = () =>
      evaluateThresholdCompactionGateAndConsume(
        {
          fixedContextTokens: 10_000,
          thresholdTokens: 100_000,
          currentContextTokens: 130_000,
          ...(storedTokensAfter !== undefined
            ? { lastCompactionTokensAfter: storedTokensAfter }
            : {}),
        },
        consume,
      );

    // info 第一轮：残余仍不低于阈值，跳过本轮并消费记录
    const first = evaluateRound();
    expect(first.action).toBe('skip');
    if (first.action !== 'skip') {
      throw new Error('首轮应命中上轮未降抑制');
    }
    expect(first.reason).toBe('last-pass-no-progress');
    expect(storedTokensAfter).toBeUndefined();

    // info 第二轮：记录已消费，即便历史仍未下降也必须恢复允许压缩
    const second = evaluateRound();
    expect(second.action).toBe('allow');
  });

  it('固定上下文死路不消费上轮未降记录', () => {
    let consumed = 0;
    const decision = evaluateThresholdCompactionGateAndConsume(
      {
        fixedContextTokens: 90_000,
        thresholdTokens: 100_000,
        lastCompactionTokensAfter: 110_000,
      },
      () => {
        consumed += 1;
      },
    );
    expect(decision.action).toBe('skip');
    if (decision.action !== 'skip') {
      throw new Error('应命中固定上下文死路');
    }
    expect(decision.reason).toBe('fixed-context-dead-end');
    expect(consumed).toBe(0);
  });

  it('放行时不消费上轮未降记录', () => {
    let consumed = 0;
    const decision = evaluateThresholdCompactionGateAndConsume(
      {
        fixedContextTokens: 10_000,
        thresholdTokens: 100_000,
        lastCompactionTokensAfter: 99_999,
      },
      () => {
        consumed += 1;
      },
    );
    expect(decision.action).toBe('allow');
    expect(consumed).toBe(0);
  });
});
