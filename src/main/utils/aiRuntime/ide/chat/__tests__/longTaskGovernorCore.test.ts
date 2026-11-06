// info longTaskGovernorCore 单测：无进展、空停、stall、模型回退与重置。
import {
  createLongTaskProgressState,
  LONG_TASK_EMPTY_STOP_LIMIT,
  LONG_TASK_NO_PROGRESS_LIMIT,
  LONG_TASK_STALL_LIMIT,
  LONG_TASK_TEXT_GROWTH_MIN_CHARS,
  observeLongTaskRound,
  resetLongTaskProgressState,
  type LongTaskRoundObservation,
} from '../longTaskGovernorCore';

/** 构造一轮默认观测。 */
function observation(overrides: Partial<LongTaskRoundObservation> = {}): LongTaskRoundObservation {
  return {
    completion: 'tool-loop-end',
    hadToolCalls: true,
    toolCallCount: 1,
    toolCallSignature: 'read:{"path":"a.ts"}',
    assistantText: '',
    finishReason: 'stop',
    stallCount: 0,
    ...overrides,
  };
}

describe('observeLongTaskRound 进展判定', () => {
  it('工具签名变化视为有进展', () => {
    const state = createLongTaskProgressState();
    const first = observeLongTaskRound(state, observation());
    const second = observeLongTaskRound(
      state,
      observation({ toolCallSignature: 'read:{"path":"b.ts"}' }),
    );
    expect(first.action).toBe('continue');
    expect(second.action).toBe('continue');
    expect(state.noProgressRounds).toBe(0);
  });

  it('正文增长达到阈值视为有进展', () => {
    const state = createLongTaskProgressState();
    const first = observeLongTaskRound(state, observation({ toolCallCount: 0, toolCallSignature: undefined, assistantText: '' }));
    const second = observeLongTaskRound(
      state,
      observation({
        completion: 'text-stop',
        hadToolCalls: false,
        toolCallCount: 0,
        toolCallSignature: undefined,
        assistantText: 'x'.repeat(LONG_TASK_TEXT_GROWTH_MIN_CHARS),
      }),
    );
    expect(first.action).toBe('continue');
    expect(second.action).toBe('continue');
  });

  it('连续相同工具与空白正文达到上限后停止', () => {
    const state = createLongTaskProgressState();
    const same = observation({ toolCallSignature: 'read:{"path":"a.ts"}', assistantText: '' });
    for (let index = 0; index < LONG_TASK_NO_PROGRESS_LIMIT; index += 1) {
      observeLongTaskRound(state, same);
    }
    const decision = observeLongTaskRound(state, same);
    expect(decision.action).toBe('stop');
    if (decision.action === 'stop') {
      expect(decision.reason).toBe('no-progress');
    }
  });
});

describe('observeLongTaskRound 熔断与回退', () => {
  it('连续空停达到上限时优先切模型', () => {
    const state = createLongTaskProgressState();
    const empty = observation({
      completion: 'empty-stop',
      hadToolCalls: false,
      toolCallCount: 0,
      toolCallSignature: undefined,
      assistantText: '',
    });
    let decision = observeLongTaskRound(state, empty, { fallbackModelId: 'backup-model' });
    for (let index = 1; index < LONG_TASK_EMPTY_STOP_LIMIT; index += 1) {
      decision = observeLongTaskRound(state, empty, { fallbackModelId: 'backup-model' });
    }
    expect(decision.action).toBe('fallback');
    if (decision.action === 'fallback') {
      expect(decision.reason).toBe('empty-stop-limit');
      expect(decision.modelId).toBe('backup-model');
    }
  });

  it('连续 stall 达到上限时切模型', () => {
    const state = createLongTaskProgressState();
    const decision = observeLongTaskRound(
      state,
      observation({ stallCount: LONG_TASK_STALL_LIMIT }),
      { fallbackModelId: 'backup-model' },
    );
    expect(decision.action).toBe('fallback');
    if (decision.action === 'fallback') {
      expect(decision.reason).toBe('stall-limit');
    }
  });

  it('没有备用模型时直接停止', () => {
    const state = createLongTaskProgressState();
    const empty = observation({
      completion: 'empty-stop',
      hadToolCalls: false,
      toolCallCount: 0,
      toolCallSignature: undefined,
      assistantText: '',
    });
    let decision = observeLongTaskRound(state, empty);
    for (let index = 1; index < LONG_TASK_EMPTY_STOP_LIMIT; index += 1) {
      decision = observeLongTaskRound(state, empty);
    }
    expect(decision.action).toBe('stop');
  });

  it('同一备用模型不会重复切换', () => {
    const state = createLongTaskProgressState();
    const empty = observation({
      completion: 'empty-stop',
      hadToolCalls: false,
      toolCallCount: 0,
      toolCallSignature: undefined,
      assistantText: '',
    });
    let decision = observeLongTaskRound(state, empty, { fallbackModelId: 'backup-model' });
    for (let index = 1; index < LONG_TASK_EMPTY_STOP_LIMIT; index += 1) {
      decision = observeLongTaskRound(state, empty, { fallbackModelId: 'backup-model' });
    }
    expect(decision.action).toBe('fallback');
    for (let index = 0; index < LONG_TASK_EMPTY_STOP_LIMIT; index += 1) {
      decision = observeLongTaskRound(state, empty, { fallbackModelId: 'backup-model' });
    }
    expect(decision.action).toBe('stop');
  });
});

describe('resetLongTaskProgressState', () => {
  it('用户新消息后清空进度与已尝试模型', () => {
    const state = createLongTaskProgressState();
    observeLongTaskRound(state, observation({ stallCount: LONG_TASK_STALL_LIMIT }), {
      fallbackModelId: 'backup-model',
    });
    resetLongTaskProgressState(state);
    expect(state.rounds).toBe(0);
    expect(state.noProgressRounds).toBe(0);
    expect(state.emptyStopRounds).toBe(0);
    expect(state.attemptedModelIds).toEqual([]);
  });
});
