// info providerStopRecoveryCore 单测：停止原因分类与带上限的续跑/停止决策
import {
  classifyProviderStop,
  createProviderStopRecoveryState,
  DSML_LEAK_NUDGE_LIMIT,
  observeProviderStop,
  PAUSED_TURN_CONTINUATION_LIMIT,
  resetProviderStopRecoveryState,
  type ProviderStopObservation,
} from '../providerStopRecoveryCore';

/** 构造停止观测，默认无工具调用 */
function observe(overrides: Partial<ProviderStopObservation> = {}): ProviderStopObservation {
  return { hadToolCalls: false, assistantText: '', ...overrides };
}

describe('classifyProviderStop', () => {
  it('pause_turn 识别为暂停轮次', () => {
    expect(classifyProviderStop(observe({ rawFinishReason: 'pause_turn' }))).toBe('paused-turn');
  });

  it('全角竖线 DSML 结构标记识别为泄漏', () => {
    expect(classifyProviderStop(observe({ assistantText: '前缀 <｜DSML｜tool_calls> 后缀' }))).toBe('dsml-leak');
    expect(classifyProviderStop(observe({ assistantText: '调用 ｜DSML｜parameter 参数' }))).toBe('dsml-leak');
    expect(classifyProviderStop(observe({ assistantText: '标记 <｜tool▁calls｜>' }))).toBe('dsml-leak');
  });

  it('ASCII 竖线 DSML 结构标记识别为泄漏', () => {
    expect(classifyProviderStop(observe({ assistantText: '<|DSML|invoke name="x">' }))).toBe('dsml-leak');
    expect(classifyProviderStop(observe({ assistantText: '<|tool_calls|>' }))).toBe('dsml-leak');
  });

  it('DSML 结构标记大小写不敏感', () => {
    expect(classifyProviderStop(observe({ assistantText: '<|dsml|invoke>' }))).toBe('dsml-leak');
    expect(classifyProviderStop(observe({ assistantText: '<｜TOOL_CALLS｜>' }))).toBe('dsml-leak');
  });

  it('普通提到 DSML 的说明文字不误判', () => {
    expect(classifyProviderStop(observe({ assistantText: '这里说明了 DSML 的格式，但没有真实标记。' }))).toBe('none');
    expect(classifyProviderStop(observe({ assistantText: '' }))).toBe('none');
  });

  it('围栏代码块或行内代码中的示例标记不误判', () => {
    expect(
      classifyProviderStop(
        observe({ assistantText: '示例：\n```\n<|DSML|tool_calls>\n```\n以上只是格式说明。' }),
      ),
    ).toBe('none');
    expect(
      classifyProviderStop(observe({ assistantText: '格式是 `<|DSML|invoke>`，不是真实调用。' })),
    ).toBe('none');
  });

  it('其他方言的工具调用标记泄漏也能识别', () => {
    expect(
      classifyProviderStop(observe({ assistantText: '<tool_call>{"name":"read"}</tool_call>' })),
    ).toBe('dsml-leak');
    expect(
      classifyProviderStop(observe({ assistantText: '<invoke name="read"></invoke>' })),
    ).toBe('dsml-leak');
  });

  it('有工具调用时 DSML 正文不判定为泄漏', () => {
    expect(
      classifyProviderStop(observe({ hadToolCalls: true, assistantText: '<|DSML|tool_calls>' })),
    ).toBe('none');
  });
});

describe('observeProviderStop', () => {
  it('pause_turn 前 8 次 continue，第 9 次 stop', () => {
    const state = createProviderStopRecoveryState();
    for (let round = 1; round <= PAUSED_TURN_CONTINUATION_LIMIT; round += 1) {
      expect(observeProviderStop(state, observe({ rawFinishReason: 'pause_turn' }))).toEqual({
        action: 'continue',
        reason: 'paused-turn',
      });
    }

    const decision = observeProviderStop(state, observe({ rawFinishReason: 'pause_turn' }));
    expect(decision.action).toBe('stop');
    expect(decision).toMatchObject({ action: 'stop', reason: 'paused-turn-limit' });
  });

  it('DSML 泄漏前 2 次 continue，第 3 次 stop', () => {
    const state = createProviderStopRecoveryState();
    for (let round = 1; round <= DSML_LEAK_NUDGE_LIMIT; round += 1) {
      const decision = observeProviderStop(state, observe({ assistantText: '<|DSML|tool_calls>' }));
      expect(decision.action).toBe('continue');
      expect(decision).toMatchObject({ action: 'continue', reason: 'dsml-leak' });
      if (decision.action === 'continue') {
        expect(decision.nudge).toContain('tool call');
      }
    }

    const decision = observeProviderStop(state, observe({ assistantText: '<|DSML|tool_calls>' }));
    expect(decision).toMatchObject({ action: 'stop', reason: 'dsml-leak-limit' });
  });

  it('工具调用出现时清零两类计数', () => {
    const state = createProviderStopRecoveryState();
    observeProviderStop(state, observe({ rawFinishReason: 'pause_turn' }));
    observeProviderStop(state, observe({ assistantText: '｜DSML｜tool_calls' }));
    expect(state.pausedTurnRounds).toBe(1);
    expect(state.dsmlLeakNudges).toBe(1);

    expect(observeProviderStop(state, observe({ hadToolCalls: true }))).toEqual({ action: 'none' });
    expect(state.pausedTurnRounds).toBe(0);
    expect(state.dsmlLeakNudges).toBe(0);
  });

  it('普通停止返回 none 并清零计数', () => {
    const state = createProviderStopRecoveryState();
    observeProviderStop(state, observe({ rawFinishReason: 'pause_turn' }));

    expect(observeProviderStop(state, observe({ rawFinishReason: 'stop' }))).toEqual({ action: 'none' });
    expect(state.pausedTurnRounds).toBe(0);
  });

  it('reset 清零两类计数', () => {
    const state = createProviderStopRecoveryState();
    state.pausedTurnRounds = 3;
    state.dsmlLeakNudges = 1;

    resetProviderStopRecoveryState(state);
    expect(state).toEqual({ pausedTurnRounds: 0, dsmlLeakNudges: 0 });
  });
});
