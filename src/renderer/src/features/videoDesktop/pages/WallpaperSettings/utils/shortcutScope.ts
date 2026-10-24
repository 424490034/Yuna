// info 全部生效选项标识
export const ALL_SCOPE_VALUE = '__ALL__';

// info 快捷键生效范围状态
export type ShortcutScopeState = {
  // info 是否对全部壁纸窗口生效
  all: boolean;
  // info 指定生效的壁纸窗口通信ID列表
  windowIds: string[];
};

// info 计算生效窗口下拉选中值
// info 全部生效时自动选中所有窗口
export const buildShortcutScopeValue = (
  state: ShortcutScopeState,
  allWindowIds: string[],
): string[] => {
  if (state.all) {
    return [ALL_SCOPE_VALUE, ...allWindowIds];
  }
  return state.windowIds;
};

// info 根据下拉选中项变更计算新的生效范围
export const resolveShortcutScopeChange = (
  state: ShortcutScopeState,
  next: string[],
): ShortcutScopeState => {
  const nextHasAll = next.includes(ALL_SCOPE_VALUE);
  const nextIds = next.filter((item) => item !== ALL_SCOPE_VALUE);

  // info 之前处于全部生效状态
  if (state.all) {
    // info 保持全部生效
    if (nextHasAll) {
      return state;
    }
    // info 取消全部生效时清空所有窗口
    return { all: false, windowIds: [] };
  }

  // info 选中全部生效时自动选中所有窗口
  if (nextHasAll) {
    return { all: true, windowIds: [] };
  }

  // info 指定生效的壁纸窗口
  return { all: false, windowIds: nextIds };
};
