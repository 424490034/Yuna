import { TAB_CONFIG } from '../consts/tabConfig';

/**
 * 生成唯一的标签页 ID（前端后备方案，优先使用后端预分配）
 * @returns 标签页 ID
 */
export const generateTabId = (): string => {
  return `tab-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
};

/**
 * 创建新标签页数据
 * 优先从后端获取预分配的 tabId（消除 _blank 等场景的注册延迟），失败则回退前端生成
 * @param url 标签页 URL
 * @param tabIdOverride 后端预分配的 tabId（可选，传入则优先使用）
 * @returns 标签页数据
 */
export const createNewTabData = (url?: string, tabIdOverride?: string) => {
  return {
    id: tabIdOverride || generateTabId(),
    title: TAB_CONFIG.NEW_TAB_TITLE,
    url: url || TAB_CONFIG.NEW_TAB_URL,
    isLoading: false,
    canGoBack: false,
    canGoForward: false,
    createdAt: Date.now(),
    isActive: true,
  };
};

/**
 * 检查标签页数量是否达到上限
 * @param currentCount 当前标签页数量
 * @returns 是否达到上限
 */
export const isTabLimitReached = (currentCount: number): boolean => {
  return currentCount >= TAB_CONFIG.MAX_TABS;
};

/**
 * 获取相邻标签页索引
 * @param currentIndex 当前索引
 * @param totalCount 总数量
 * @returns 相邻索引
 */
export const getAdjacentTabIndex = (currentIndex: number, totalCount: number): number => {
  if (totalCount <= 1) return -1;

  // 优先选择右侧标签页，如果没有则选择左侧
  if (currentIndex < totalCount - 1) {
    return currentIndex + 1;
  }

  return currentIndex - 1;
};
