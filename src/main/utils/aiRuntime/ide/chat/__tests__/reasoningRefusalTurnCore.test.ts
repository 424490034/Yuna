// info reasoningRefusalTurnCore 单测：回合级三段式编排（重采样 / 降档意图 / 终态交接 / 可见产出护栏）
import {
  decideReasoningRefusalTurn,
  type ReasoningRefusalTurnInput,
} from '../reasoningRefusalTurnCore';
import type { ReasoningRefusalRecoveryState } from '../reasoningRefusalRecoveryCore';

/** 基础输入 */
function baseInput(
  overrides: Partial<ReasoningRefusalTurnInput> = {},
): ReasoningRefusalTurnInput {
  return {
    stopDetails: { type: 'refusal', category: 'reasoning_extraction' },
    modelKey: 'anthropic/claude-x',
    hasFallback: false,
    hasVisibleOutput: false,
    ...overrides,
  };
}

/** 已重采样状态 */
function resampled(): ReasoningRefusalRecoveryState {
  return { retriedModel: 'anthropic/claude-x', loweredEffort: false };
}

describe('decideReasoningRefusalTurn', () => {
  it('非推理抽取拒答不进入本恢复链', () => {
    const decision = decideReasoningRefusalTurn(
      baseInput({ stopDetails: { type: 'refusal', category: 'other' } }),
    );
    expect(decision.matched).toBe(false);
    expect(decision.retry).toBe(false);
  });

  it('首次拒答同模型重采样一次并记录状态', () => {
    const decision = decideReasoningRefusalTurn(baseInput());
    expect(decision.matched).toBe(true);
    expect(decision.retry).toBe(true);
    expect(decision.stage).toBe('resample');
    expect(decision.state.retriedModel).toBe('anthropic/claude-x');
  });

  it('再拒且无回退时给出降档意图（默认最低档）', () => {
    const decision = decideReasoningRefusalTurn(baseInput({ state: resampled() }));
    expect(decision.retry).toBe(true);
    expect(decision.stage).toBe('lower-effort');
    expect(decision.firstRequestEffort).toEqual({
      model: 'anthropic/claude-x',
      effort: 'low',
    });
    expect(decision.state.loweredEffort).toBe(true);
  });

  it('再拒但回退链可接管时收终态', () => {
    const decision = decideReasoningRefusalTurn(
      baseInput({ state: resampled(), hasFallback: true }),
    );
    expect(decision.retry).toBe(false);
    expect(decision.stage).toBe('terminal');
    expect(decision.terminalMessage).toContain('本地交接');
  });

  it('已降过 effort 仍拒则终态，不再重试', () => {
    const decision = decideReasoningRefusalTurn(
      baseInput({ state: { retriedModel: 'anthropic/claude-x', loweredEffort: true } }),
    );
    expect(decision.retry).toBe(false);
    expect(decision.stage).toBe('terminal');
  });

  it('已有可见产出不复重放，直接终态并带本地交接提示', () => {
    const decision = decideReasoningRefusalTurn(baseInput({ hasVisibleOutput: true }));
    expect(decision.retry).toBe(false);
    expect(decision.stage).toBe('terminal');
    expect(decision.terminalMessage).toContain('本地交接');
  });

  it('自定义下限档位时降档意图使用该档', () => {
    const decision = decideReasoningRefusalTurn(
      baseInput({ state: resampled(), floorEffort: 'minimal' }),
    );
    expect(decision.firstRequestEffort?.effort).toBe('minimal');
  });

  it('再拒但当前档位已在下限时收终态（降档门不成立）', () => {
    const decision = decideReasoningRefusalTurn(
      baseInput({ state: resampled(), currentEffort: 'low' }),
    );
    expect(decision.retry).toBe(false);
    expect(decision.stage).toBe('terminal');
    expect(decision.terminalMessage).toContain('本地交接');
  });

  it('再拒但思考已关闭时收终态（无降档空间）', () => {
    const decision = decideReasoningRefusalTurn(
      baseInput({ state: resampled(), reasoningEnabled: false }),
    );
    expect(decision.retry).toBe(false);
    expect(decision.stage).toBe('terminal');
  });

  it('三段式状态串联：resample → lower-effort → terminal', () => {
    // info 首拒：同模型重采样并记录状态
    const first = decideReasoningRefusalTurn(baseInput());
    expect(first.stage).toBe('resample');
    // info 再拒：无可用回退时降一次 effort（当前档高于下限才给降档意图）
    const second = decideReasoningRefusalTurn(
      baseInput({ state: first.state, currentEffort: 'high' }),
    );
    expect(second.stage).toBe('lower-effort');
    expect(second.firstRequestEffort).toEqual({ model: 'anthropic/claude-x', effort: 'low' });
    // info 仍拒：收敛终态，不再重试
    const third = decideReasoningRefusalTurn(
      baseInput({ state: second.state, currentEffort: 'low' }),
    );
    expect(third.retry).toBe(false);
    expect(third.stage).toBe('terminal');
  });
});
