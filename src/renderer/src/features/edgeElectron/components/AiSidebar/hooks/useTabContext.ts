import { useMemo } from 'react';
import type { BrowserTab } from '../../../types';
import type { EdgeTabInfo } from '../types';

// info useTabContext 参数
interface UseTabContextParams {
  // info 当前活跃标签页
  activeTab: BrowserTab | null;
}

// info useTabContext 返回值
interface UseTabContextResult {
  // info 标签页信息
  tabInfo: EdgeTabInfo | null;
  // info 是否加载中
  loading: boolean;
}

// info 从 BrowserTab 提取 AI 面板所需的标签页上下文信息
export function useTabContext(params: UseTabContextParams): UseTabContextResult {
  const { activeTab } = params;

  const tabInfo = useMemo<EdgeTabInfo | null>(() => {
    if (!activeTab) return null;

    return {
      id: activeTab.id,
      title: activeTab.title,
      url: activeTab.url,
      favicon: activeTab.favicon,
    };
  }, [activeTab]);

  const loading = useMemo(() => !activeTab, [activeTab]);

  return { tabInfo, loading };
}
