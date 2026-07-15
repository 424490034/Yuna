/** 默认的"接近底部"容差(像素):scrollTop 在此范围内视为已到底 */
export const DEFAULT_AT_BOTTOM_TOLERANCE_PX = 100;

/** 处于底部时的理由枚举 */
export type AtBottomReason = 'initial' | 'scrolled-to-bottom' | 'stuck-on-grow' | 'size-stayed-at-bottom';

/** 不在底部时的理由枚举 */
export type NotAtBottomReason =
  | 'initial'
  | 'user-scrolled-up'
  | 'scrolled-not-bottom'
  | 'size-grew-past-viewport';

/** 底部状态的判别联合类型:atBottom 为真时携带 AtBottomReason,否则携带 NotAtBottomReason */
export type AtBottomState =
  | { readonly atBottom: true; readonly reason: AtBottomReason }
  | { readonly atBottom: false; readonly reason: NotAtBottomReason };

/** 状态机输入的判别联合类型 */
export type AtBottomInput =
  | {
      readonly type: 'measure';
      readonly offset: number;
      readonly scrollSize: number;
      readonly viewportSize: number;
    }
  | {
      readonly type: 'user-scroll';
      readonly offset: number;
      readonly scrollSize: number;
      readonly viewportSize: number;
      readonly direction: 'up' | 'down' | 'none';
      /**
       * 是否由真实的用户输入(滚轮/触摸/指针)直接触发本次滚动事件
       * 程序化滚动(虚拟列表重测量补偿、子元素 scrollIntoView)同样会触发事件,但不带用户意图
       */
      readonly userInitiated: boolean;
    }
  | {
      readonly type: 'size-change';
      readonly offset: number;
      readonly scrollSize: number;
      readonly viewportSize: number;
    }
  | { readonly type: 'programmatic-stick' }
  /**
   * 用户未通过滚动而是显式取得阅读控制权(例如展开折叠块阅读)
   * 会锁存 user-scrolled-up,使得尺寸变化或容差内的程序化滚动都不会重新启用自动跟随
   * 只有真实的回到底部(用户滚动)或程序化贴底才会解除
   */
  | { readonly type: 'user-took-control' }
  | { readonly type: 'reset' };

/** 初始状态:不在底部,理由为 initial */
export const INITIAL_AT_BOTTOM_STATE: AtBottomState = { atBottom: false, reason: 'initial' };

/**
 * 判断给定的滚动几何是否"接近底部"
 * 当 scrollSize - offset - viewportSize 小于等于容差时返回 true
 * 未指定容差时使用默认值
 */
export function isCloseToBottom(
  offset: number,
  scrollSize: number,
  viewportSize: number,
  tolerance: number = DEFAULT_AT_BOTTOM_TOLERANCE_PX
): boolean {
  return scrollSize - offset - viewportSize <= tolerance;
}

/**
 * 内容增长时是否应当自动贴底
 * 仅当之前用户贴在底部(atBottom 为 true)时返回 true
 * 用户主动向上滚动后,即使内容增长也不自动跟随
 */
export function shouldStickOnGrow(state: AtBottomState): boolean {
  return state.atBottom;
}

/**
 * 底部状态机的归约函数:根据当前状态和输入产出下一个状态
 * 处理 reset/programmatic-stick/user-took-control/measure/user-scroll/size-change 六类输入
 */
export function reduceAtBottom(
  state: AtBottomState,
  input: AtBottomInput,
  tolerance: number = DEFAULT_AT_BOTTOM_TOLERANCE_PX
): AtBottomState {
  switch (input.type) {
    case 'reset':
      // 重置为初始状态
      return INITIAL_AT_BOTTOM_STATE;

    case 'user-took-control':
      // 已锁存 user-scrolled-up 时保持不变;否则锁存为 user-scrolled-up
      return state.atBottom || state.reason !== 'user-scrolled-up'
        ? { atBottom: false, reason: 'user-scrolled-up' }
        : state;

    case 'programmatic-stick':
      // 程序化贴底:直接进入底部状态
      return { atBottom: true, reason: 'stuck-on-grow' };

    case 'measure': {
      // 测量事件:仅基于几何判定
      const close = isCloseToBottom(input.offset, input.scrollSize, input.viewportSize, tolerance);
      if (close) {
        // 接近底部:已在底部则保持,否则转为 size-stayed-at-bottom
        return state.atBottom ? state : { atBottom: true, reason: 'size-stayed-at-bottom' };
      }
      // 远离底部:已在底部则离开,否则保持
      return state.atBottom ? { atBottom: false, reason: 'scrolled-not-bottom' } : state;
    }

    case 'user-scroll': {
      // 非用户发起的滚动不构成意图
      if (!input.userInitiated) {
        // 已锁存 user-scrolled-up 时保持
        if (!state.atBottom && state.reason === 'user-scrolled-up') return state;
        // 否则按几何判定是否进入 size-stayed-at-bottom
        return isCloseToBottom(input.offset, input.scrollSize, input.viewportSize, tolerance)
          ? state.atBottom
            ? state
            : { atBottom: true, reason: 'size-stayed-at-bottom' }
          : state;
      }
      // 用户向上滚动:始终视为阅读意图,绝不重新贴底
      if (input.direction === 'up') {
        return { atBottom: false, reason: 'user-scrolled-up' };
      }
      const close = isCloseToBottom(input.offset, input.scrollSize, input.viewportSize, tolerance);
      if (close) {
        // 回到底部恢复自动跟随(理由 scrolled-to-bottom),除非已是该状态
        return state.atBottom && state.reason === 'scrolled-to-bottom'
          ? state
          : { atBottom: true, reason: 'scrolled-to-bottom' };
      }
      // 真实向下/中性滚动但未到底:保留 user-scrolled-up 锁存,否则仅记录几何
      if (!state.atBottom && state.reason === 'user-scrolled-up') return state;
      return { atBottom: false, reason: 'scrolled-not-bottom' };
    }

    case 'size-change': {
      const close = isCloseToBottom(input.offset, input.scrollSize, input.viewportSize, tolerance);
      if (close) {
        // user-scrolled-up 锁存在尺寸变化中存活:容差内的尺寸变化不算用户回到底部
        if (!state.atBottom && state.reason === 'user-scrolled-up') return state;
        return state.atBottom ? state : { atBottom: true, reason: 'size-stayed-at-bottom' };
      }
      // 尺寸变化导致远离底部:保留 user-scrolled-up 锁存
      if (!state.atBottom && state.reason === 'user-scrolled-up') return state;
      // 之前在底部则转为 size-grew-past-viewport(内容把视口顶上去了)
      if (state.atBottom) return { atBottom: false, reason: 'size-grew-past-viewport' };
      return { atBottom: false, reason: 'scrolled-not-bottom' };
    }
  }
}
