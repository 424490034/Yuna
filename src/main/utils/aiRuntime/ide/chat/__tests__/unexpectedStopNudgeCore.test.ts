// info unexpectedStopNudgeCore 单测：首次 judge / nudge 后文本停接受 / 工具轮重置 / 空停消费
import {
  createUnexpectedStopNudgeState,
  detectContinuationPromise,
  markUnexpectedStopNudgeDispatched,
  resetUnexpectedStopNudgeState,
  shouldJudgeUnexpectedStop,
} from '../unexpectedStopNudgeCore';

describe('shouldJudgeUnexpectedStop 一次性门控', () => {
  it('首次文本停需要 judge', () => {
    const state = createUnexpectedStopNudgeState();
    expect(shouldJudgeUnexpectedStop(state, { completion: 'text-stop', hadToolCalls: false })).toBe(
      true,
    );
  });

  it('已派发 nudge 后的文本停视为最终答复，不再 judge 并消费门控', () => {
    const state = createUnexpectedStopNudgeState();
    markUnexpectedStopNudgeDispatched(state);
    expect(shouldJudgeUnexpectedStop(state, { completion: 'text-stop', hadToolCalls: false })).toBe(
      false,
    );
    expect(state.nudged).toBe(false);
    // info 门控消费后，下一次独立文本停可重新 judge
    expect(shouldJudgeUnexpectedStop(state, { completion: 'text-stop', hadToolCalls: false })).toBe(
      true,
    );
  });

  it('nudge 后真正调用工具 → 重置门控，后续文本停重新 judge', () => {
    const state = createUnexpectedStopNudgeState();
    markUnexpectedStopNudgeDispatched(state);
    expect(shouldJudgeUnexpectedStop(state, { completion: 'tool-loop-end', hadToolCalls: true })).toBe(
      false,
    );
    expect(state.nudged).toBe(false);
    expect(shouldJudgeUnexpectedStop(state, { completion: 'text-stop', hadToolCalls: false })).toBe(
      true,
    );
  });

  it('nudge 后空停交给空停预算，不再 judge 并消费门控', () => {
    const state = createUnexpectedStopNudgeState();
    markUnexpectedStopNudgeDispatched(state);
    expect(shouldJudgeUnexpectedStop(state, { completion: 'empty-stop', hadToolCalls: false })).toBe(
      false,
    );
    expect(state.nudged).toBe(false);
  });

  it('显式重置后回到首次 judge 状态', () => {
    const state = createUnexpectedStopNudgeState();
    markUnexpectedStopNudgeDispatched(state);
    resetUnexpectedStopNudgeState(state);
    expect(state.nudged).toBe(false);
    expect(shouldJudgeUnexpectedStop(state, { completion: 'text-stop', hadToolCalls: false })).toBe(
      true,
    );
  });
});

describe('detectContinuationPromise 确定性兜底', () => {
  it('英文承诺继续命中', () => {
    expect(detectContinuationPromise("Let me run the tests next.")).toBe(true);
    expect(detectContinuationPromise("I'll update the config now.")).toBe(true);
    expect(detectContinuationPromise('Next, I will inspect the caller.')).toBe(true);
  });

  it('中文承诺继续命中', () => {
    expect(detectContinuationPromise('接下来我会修改调用方。')).toBe(true);
    expect(detectContinuationPromise('现在执行测试。')).toBe(true);
  });

  it('明确完成态不命中', () => {
    expect(detectContinuationPromise('全部完成。')).toBe(false);
    expect(detectContinuationPromise('Done.')).toBe(false);
  });

  it('普通收尾/征询不命中', () => {
    expect(detectContinuationPromise('代码保持原样，无需改动。')).toBe(false);
    expect(detectContinuationPromise('Let me know if you need anything else.')).toBe(false);
    expect(detectContinuationPromise('')).toBe(false);
  });
});
