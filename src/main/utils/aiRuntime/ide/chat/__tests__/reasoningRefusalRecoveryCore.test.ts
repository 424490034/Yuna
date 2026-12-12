// info reasoningRefusalRecoveryCore 单测：三段式恢复 / 首请求降 effort 门 / 终态提示 / reasoning 剔除
import {
  buildReasoningRefusalTerminalMessage,
  isReasoningExtractionRefusal,
  planReasoningRefusalRecovery,
  shouldApplyFirstRequestEffort,
  stripReasoningParts,
  type ReasoningRefusalRecoveryInput,
  type ReasoningRefusalRecoveryState,
} from '../reasoningRefusalRecoveryCore';

/** 基础拒答输入 */
function baseInput(
  overrides: Partial<ReasoningRefusalRecoveryInput> = {},
): ReasoningRefusalRecoveryInput {
  return {
    category: 'reasoning_extraction',
    modelKey: 'anthropic/claude-x',
    attempt: 1,
    hasFallback: false,
    reasoningEnabled: true,
    currentEffort: 'high',
    floorEffort: 'low',
    tailUnchanged: true,
    ...overrides,
  };
}

/** 空恢复状态 */
function emptyState(): ReasoningRefusalRecoveryState {
  return { loweredEffort: false };
}

describe('isReasoningExtractionRefusal', () => {
  it('仅 reasoning_extraction 命中', () => {
    expect(isReasoningExtractionRefusal('reasoning_extraction')).toBe(true);
    expect(isReasoningExtractionRefusal(' reasoning_extraction ')).toBe(true);
    expect(isReasoningExtractionRefusal('refusal')).toBe(false);
    expect(isReasoningExtractionRefusal(undefined)).toBe(false);
  });
});

describe('planReasoningRefusalRecovery 三段式', () => {
  it('首次拒答同模型重采样一次', () => {
    const plan = planReasoningRefusalRecovery(emptyState(), baseInput());
    expect(plan.stage).toBe('resample');
    expect(plan.state.retriedModel).toBe('anthropic/claude-x');
  });

  it('再拒无回退时仅首请求降 effort', () => {
    const state: ReasoningRefusalRecoveryState = {
      retriedModel: 'anthropic/claude-x',
      loweredEffort: false,
    };
    const plan = planReasoningRefusalRecovery(
      state,
      baseInput({ attempt: 2, hasFallback: false }),
    );
    expect(plan.stage).toBe('lower-effort');
    expect(plan.firstRequestEffort).toEqual({
      model: 'anthropic/claude-x',
      effort: 'low',
    });
    expect(plan.state.loweredEffort).toBe(true);
  });

  it('再拒但有回退链可接管时收终态', () => {
    const state: ReasoningRefusalRecoveryState = {
      retriedModel: 'anthropic/claude-x',
      loweredEffort: false,
    };
    const plan = planReasoningRefusalRecovery(
      state,
      baseInput({ attempt: 2, hasFallback: true }),
    );
    expect(plan.stage).toBe('terminal');
    expect(plan.reason).toBe('fallback-available');
  });

  it('已降过 effort 仍拒则终态，不再重试', () => {
    const state: ReasoningRefusalRecoveryState = {
      retriedModel: 'anthropic/claude-x',
      loweredEffort: true,
    };
    const plan = planReasoningRefusalRecovery(state, baseInput({ attempt: 3 }));
    expect(plan.stage).toBe('terminal');
    expect(plan.reason).toBe('recovery-exhausted');
  });

  it('非推理抽取拒答直接收终态', () => {
    const plan = planReasoningRefusalRecovery(
      emptyState(),
      baseInput({ category: 'refusal' }),
    );
    expect(plan.stage).toBe('terminal');
    expect(plan.reason).toBe('not-reasoning-extraction');
  });

  it('上下文尾已变时不再降 effort（一次性覆写前提不满足）', () => {
    const state: ReasoningRefusalRecoveryState = {
      retriedModel: 'anthropic/claude-x',
      loweredEffort: false,
    };
    const plan = planReasoningRefusalRecovery(
      state,
      baseInput({ attempt: 2, tailUnchanged: false }),
    );
    expect(plan.stage).toBe('terminal');
  });

  it('思考已禁用或档位已是下限时不降 effort', () => {
    const state: ReasoningRefusalRecoveryState = {
      retriedModel: 'anthropic/claude-x',
      loweredEffort: false,
    };
    expect(
      planReasoningRefusalRecovery(
        state,
        baseInput({ attempt: 2, reasoningEnabled: false }),
      ).stage,
    ).toBe('terminal');
    expect(
      planReasoningRefusalRecovery(
        state,
        baseInput({ attempt: 2, currentEffort: 'low' }),
      ).stage,
    ).toBe('terminal');
  });
});

describe('shouldApplyFirstRequestEffort 门', () => {
  it('模型一致 + 尾未变 + 启用思考才生效', () => {
    expect(
      shouldApplyFirstRequestEffort({
        modelKey: 'm',
        targetModelKey: 'm',
        reasoningEnabled: true,
        tailUnchanged: true,
      }),
    ).toBe(true);
    expect(
      shouldApplyFirstRequestEffort({
        modelKey: 'm',
        targetModelKey: 'other',
        reasoningEnabled: true,
        tailUnchanged: true,
      }),
    ).toBe(false);
    expect(
      shouldApplyFirstRequestEffort({
        modelKey: 'm',
        targetModelKey: 'm',
        reasoningEnabled: false,
        tailUnchanged: true,
      }),
    ).toBe(false);
    expect(
      shouldApplyFirstRequestEffort({
        modelKey: 'm',
        targetModelKey: 'm',
        reasoningEnabled: true,
        tailUnchanged: false,
      }),
    ).toBe(false);
  });
});

describe('buildReasoningRefusalTerminalMessage', () => {
  it('追加本地交接提示', () => {
    const message = buildReasoningRefusalTerminalMessage('provider stopped');
    expect(message.startsWith('provider stopped')).toBe(true);
    expect(message).toContain('本地交接');
  });

  it('原因为空时只返回提示', () => {
    expect(buildReasoningRefusalTerminalMessage('')).toContain('本地交接');
  });
});

describe('stripReasoningParts', () => {
  it('剔除 thinking/redactedThinking/reasoning，保留正文与工具', () => {
    const parts = [
      { type: 'thinking', text: '内部思考' },
      { type: 'redactedThinking', data: 'blob' },
      { type: 'reasoning', text: '推理' },
      { type: 'text', text: '给用户看的正文' },
      { type: 'tool-call', toolName: 'read' },
    ];
    expect(stripReasoningParts(parts).map((part) => part.type)).toEqual([
      'text',
      'tool-call',
    ]);
  });

  it('无 reasoning 时原样内容', () => {
    const parts = [{ type: 'text', text: 'a' }];
    expect(stripReasoningParts(parts)).toEqual(parts);
  });
});
