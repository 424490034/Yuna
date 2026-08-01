// info 输入历史导航方向类型
export type InputHistoryDirection = 'up' | 'down';

// info 获取下一个输入历史索引的参数
interface NextInputHistoryIndexParams {
  // info 当前索引
  currentIndex: number;
  // info 导航方向
  direction: InputHistoryDirection;
  // info 消息列表长度
  messagesLength: number;
}

// info 输入历史导航守卫参数
interface InputHistoryNavigationGuardParams {
  // info 是否全选
  isAllSelected: boolean;
  // info 是否正在输入法组合输入
  isComposing: boolean;
  // info 光标是否在历史边界
  isCursorAtHistoryBoundary: boolean;
  // info 快捷面板是否可见
  isQuickPanelVisible: boolean;
  // info 按键
  key: string;
  // info 当前文本
  text: string;
}

// info 计算下一个输入历史索引
// info 向上导航：索引递增（浏览更早的历史），到达末尾停止
// info 向下导航：索引递减，到达 -1 时退出历史模式
export function getNextInputHistoryIndex({
  currentIndex,
  direction,
  messagesLength,
}: NextInputHistoryIndexParams): number {
  if (messagesLength === 0) {
    return currentIndex;
  }

  if (direction === 'up') {
    return currentIndex < messagesLength - 1 ? currentIndex + 1 : currentIndex;
  }

  if (currentIndex > 0) {
    return currentIndex - 1;
  }

  if (currentIndex === 0) {
    return -1;
  }

  return currentIndex;
}

// info 判断是否应该处理输入历史导航
// info 条件：非组合输入、非快捷面板、方向键、文本为空/全选/光标在边界
export function shouldHandleInputHistoryNavigation({
  isAllSelected,
  isComposing,
  isCursorAtHistoryBoundary,
  isQuickPanelVisible,
  key,
  text,
}: InputHistoryNavigationGuardParams): boolean {
  if (isComposing || isQuickPanelVisible) {
    return false;
  }

  if (key !== 'ArrowUp' && key !== 'ArrowDown') {
    return false;
  }

  return text.trim().length === 0 || isAllSelected || isCursorAtHistoryBoundary;
}