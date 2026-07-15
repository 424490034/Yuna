import {
  DEFAULT_AT_BOTTOM_TOLERANCE_PX,
  INITIAL_AT_BOTTOM_STATE,
  isCloseToBottom,
  reduceAtBottom,
  shouldStickOnGrow,
  type AtBottomState
} from '../atBottomStateMachine';

describe('atBottomStateMachine - 常量与初始状态', () => {
  it('默认容差为 100 像素', () => {
    expect(DEFAULT_AT_BOTTOM_TOLERANCE_PX).toBe(100);
  });

  it('初始状态为不在底部,理由为 initial', () => {
    expect(INITIAL_AT_BOTTOM_STATE).toEqual({ atBottom: false, reason: 'initial' });
  });
});

describe('atBottomStateMachine - isCloseToBottom', () => {
  it('返回 true,当 scrollSize - offset - viewportSize 小于等于容差时', () => {
    // 1000 - 350 - 600 = 50 <= 100
    expect(isCloseToBottom(350, 1000, 600, 100)).toBe(true);
  });

  it('返回 false,当距离大于容差时', () => {
    // 1000 - 100 - 600 = 300 > 100
    expect(isCloseToBottom(100, 1000, 600, 100)).toBe(false);
  });

  it('使用默认容差 100,当未指定时', () => {
    // 1000 - 950 - 600 = -550 <= 100 (在底部)
    expect(isCloseToBottom(950, 1000, 600)).toBe(true);
  });

  it('边界:距离恰好等于容差时算作接近', () => {
    // 1000 - 300 - 600 = 100 == 100
    expect(isCloseToBottom(300, 1000, 600, 100)).toBe(true);
  });
});

describe('atBottomStateMachine - shouldStickOnGrow', () => {
  it('返回 true,当之前在底部时', () => {
    const state: AtBottomState = { atBottom: true, reason: 'scrolled-to-bottom' };
    expect(shouldStickOnGrow(state)).toBe(true);
  });

  it('返回 false,当之前不在底部时', () => {
    const state: AtBottomState = { atBottom: false, reason: 'user-scrolled-up' };
    expect(shouldStickOnGrow(state)).toBe(false);
  });
});

describe('atBottomStateMachine - reduceAtBottom reset', () => {
  it('reset 输入总是返回初始状态', () => {
    const state: AtBottomState = { atBottom: true, reason: 'stuck-on-grow' };
    expect(reduceAtBottom(state, { type: 'reset' })).toEqual(INITIAL_AT_BOTTOM_STATE);
  });
});

describe('atBottomStateMachine - reduceAtBottom programmatic-stick', () => {
  it('programmatic-stick 输入设置 atBottom 为 true,理由为 stuck-on-grow', () => {
    const state: AtBottomState = { atBottom: false, reason: 'initial' };
    expect(reduceAtBottom(state, { type: 'programmatic-stick' })).toEqual({
      atBottom: true,
      reason: 'stuck-on-grow'
    });
  });
});

describe('atBottomStateMachine - reduceAtBottom user-took-control', () => {
  it('从底部状态进入时,锁存为 user-scrolled-up', () => {
    const state: AtBottomState = { atBottom: true, reason: 'scrolled-to-bottom' };
    expect(reduceAtBottom(state, { type: 'user-took-control' })).toEqual({
      atBottom: false,
      reason: 'user-scrolled-up'
    });
  });

  it('已锁存 user-scrolled-up 时保持不变', () => {
    const state: AtBottomState = { atBottom: false, reason: 'user-scrolled-up' };
    expect(reduceAtBottom(state, { type: 'user-took-control' })).toBe(state);
  });

  it('从其他非底部状态进入时,锁存为 user-scrolled-up', () => {
    const state: AtBottomState = { atBottom: false, reason: 'scrolled-not-bottom' };
    expect(reduceAtBottom(state, { type: 'user-took-control' })).toEqual({
      atBottom: false,
      reason: 'user-scrolled-up'
    });
  });
});

describe('atBottomStateMachine - reduceAtBottom measure', () => {
  it('接近底部时,从非底部转为底部状态 (size-stayed-at-bottom)', () => {
    const state: AtBottomState = { atBottom: false, reason: 'initial' };
    // scrollSize - offset - viewport = 1000 - 350 - 600 = 50 <= 100
    const result = reduceAtBottom(state, {
      type: 'measure',
      offset: 350,
      scrollSize: 1000,
      viewportSize: 600
    });
    expect(result).toEqual({ atBottom: true, reason: 'size-stayed-at-bottom' });
  });

  it('接近底部时,已在底部则保持当前状态', () => {
    const state: AtBottomState = { atBottom: true, reason: 'stuck-on-grow' };
    const result = reduceAtBottom(state, {
      type: 'measure',
      offset: 350,
      scrollSize: 1000,
      viewportSize: 600
    });
    expect(result).toBe(state);
  });

  it('远离底部时,从底部状态转为非底部 (scrolled-not-bottom)', () => {
    const state: AtBottomState = { atBottom: true, reason: 'stuck-on-grow' };
    // 1000 - 100 - 600 = 300 > 100
    const result = reduceAtBottom(state, {
      type: 'measure',
      offset: 100,
      scrollSize: 1000,
      viewportSize: 600
    });
    expect(result).toEqual({ atBottom: false, reason: 'scrolled-not-bottom' });
  });

  it('远离底部时,已不在底部则保持当前状态', () => {
    const state: AtBottomState = { atBottom: false, reason: 'user-scrolled-up' };
    const result = reduceAtBottom(state, {
      type: 'measure',
      offset: 100,
      scrollSize: 1000,
      viewportSize: 600
    });
    expect(result).toBe(state);
  });
});

describe('atBottomStateMachine - reduceAtBottom user-scroll', () => {
  it('向上滚动总是离开底部,即使接近容差范围', () => {
    const state: AtBottomState = { atBottom: true, reason: 'stuck-on-grow' };
    const result = reduceAtBottom(state, {
      type: 'user-scroll',
      offset: 350,
      scrollSize: 1000,
      viewportSize: 600,
      direction: 'up',
      userInitiated: true
    });
    expect(result).toEqual({ atBottom: false, reason: 'user-scrolled-up' });
  });

  it('用户向下滚动到接近底部时,恢复自动跟随 (scrolled-to-bottom)', () => {
    const state: AtBottomState = { atBottom: false, reason: 'user-scrolled-up' };
    const result = reduceAtBottom(state, {
      type: 'user-scroll',
      offset: 350,
      scrollSize: 1000,
      viewportSize: 600,
      direction: 'down',
      userInitiated: true
    });
    expect(result).toEqual({ atBottom: true, reason: 'scrolled-to-bottom' });
  });

  it('用户向下滚动未到接近底部时,从 user-scrolled-up 保持锁存', () => {
    const state: AtBottomState = { atBottom: false, reason: 'user-scrolled-up' };
    const result = reduceAtBottom(state, {
      type: 'user-scroll',
      offset: 100,
      scrollSize: 1000,
      viewportSize: 600,
      direction: 'down',
      userInitiated: true
    });
    expect(result).toBe(state);
  });

  it('非用户发起的滚动不改变 user-scrolled-up 锁存', () => {
    const state: AtBottomState = { atBottom: false, reason: 'user-scrolled-up' };
    const result = reduceAtBottom(state, {
      type: 'user-scroll',
      offset: 350,
      scrollSize: 1000,
      viewportSize: 600,
      direction: 'down',
      userInitiated: false
    });
    expect(result).toBe(state);
  });

  it('非用户发起的滚动,从非底部接近底部时,转为 size-stayed-at-bottom', () => {
    const state: AtBottomState = { atBottom: false, reason: 'scrolled-not-bottom' };
    const result = reduceAtBottom(state, {
      type: 'user-scroll',
      offset: 350,
      scrollSize: 1000,
      viewportSize: 600,
      direction: 'none',
      userInitiated: false
    });
    expect(result).toEqual({ atBottom: true, reason: 'size-stayed-at-bottom' });
  });

  it('已是 scrolled-to-bottom 的底部状态,用户向下滚动到底部时保持不变', () => {
    const state: AtBottomState = { atBottom: true, reason: 'scrolled-to-bottom' };
    const result = reduceAtBottom(state, {
      type: 'user-scroll',
      offset: 350,
      scrollSize: 1000,
      viewportSize: 600,
      direction: 'down',
      userInitiated: true
    });
    expect(result).toBe(state);
  });
});

describe('atBottomStateMachine - reduceAtBottom size-change', () => {
  it('内容增长后仍在底部范围,从非底部进入 size-stayed-at-bottom', () => {
    const state: AtBottomState = { atBottom: false, reason: 'scrolled-not-bottom' };
    const result = reduceAtBottom(state, {
      type: 'size-change',
      offset: 350,
      scrollSize: 1000,
      viewportSize: 600
    });
    expect(result).toEqual({ atBottom: true, reason: 'size-stayed-at-bottom' });
  });

  it('内容增长后不在底部范围,从底部状态转为 size-grew-past-viewport', () => {
    const state: AtBottomState = { atBottom: true, reason: 'stuck-on-grow' };
    const result = reduceAtBottom(state, {
      type: 'size-change',
      offset: 100,
      scrollSize: 1000,
      viewportSize: 600
    });
    expect(result).toEqual({ atBottom: false, reason: 'size-grew-past-viewport' });
  });

  it('user-scrolled-up 锁存不会被 size-change 清除', () => {
    const state: AtBottomState = { atBottom: false, reason: 'user-scrolled-up' };
    const result = reduceAtBottom(state, {
      type: 'size-change',
      offset: 100,
      scrollSize: 1000,
      viewportSize: 600
    });
    expect(result).toBe(state);
  });

  it('user-scrolled-up 锁存即使在底部范围内也不被清除', () => {
    const state: AtBottomState = { atBottom: false, reason: 'user-scrolled-up' };
    const result = reduceAtBottom(state, {
      type: 'size-change',
      offset: 350,
      scrollSize: 1000,
      viewportSize: 600
    });
    expect(result).toBe(state);
  });

  it('非底部、非锁存状态,内容增长后转为 scrolled-not-bottom', () => {
    const state: AtBottomState = { atBottom: false, reason: 'initial' };
    const result = reduceAtBottom(state, {
      type: 'size-change',
      offset: 100,
      scrollSize: 1000,
      viewportSize: 600
    });
    expect(result).toEqual({ atBottom: false, reason: 'scrolled-not-bottom' });
  });
});
