/**
 * 主窗口焦点状态管理
 * 处理第二个实例启动时的窗口聚焦逻辑
 */

export interface MainWindowFocusState {
  pendingSecondInstanceFocus: boolean;
}

export type SecondInstanceFocusRequest = 'focus-now' | 'defer';
export type MainWindowReadyAction = 'show' | 'focus';

/**
 * 创建主窗口焦点状态
 */
export function createMainWindowFocusState(): MainWindowFocusState {
  return {
    pendingSecondInstanceFocus: false,
  };
}

/**
 * 请求第二个实例聚焦
 * 如果主窗口存在且可聚焦，立即聚焦；否则延迟聚焦
 */
export function requestSecondInstanceFocus(
  state: MainWindowFocusState,
  hasFocusableMainWindow: boolean,
): SecondInstanceFocusRequest {
  if (hasFocusableMainWindow) {
    state.pendingSecondInstanceFocus = false;
    return 'focus-now';
  }

  state.pendingSecondInstanceFocus = true;
  return 'defer';
}

/**
 * 消费主窗口就绪动作
 * 如果有待处理的聚焦请求，返回 focus；否则返回 show
 */
export function consumeMainWindowReady(state: MainWindowFocusState): MainWindowReadyAction {
  if (state.pendingSecondInstanceFocus) {
    state.pendingSecondInstanceFocus = false;
    return 'focus';
  }

  return 'show';
}

/**
 * 清除待处理的第二个实例聚焦请求
 */
export function clearPendingSecondInstanceFocus(state: MainWindowFocusState): void {
  state.pendingSecondInstanceFocus = false;
}
