import { useCallback, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { AllReducers } from '../../../reducers';
import { BrowserTab, CreateTabParams } from '../types';
import { createNewTabData, isTabLimitReached } from '../utils/tabUtils';

/**
 * 标签页管理 Hook
 * 负责标签页的创建、关闭、切换等操作
 */
export const useTabManager = () => {
  const dispatch = useDispatch();
  const wnapp = useSelector((state: AllReducers) => state.apps.edge);

  // 从 Redux 状态中获取标签页数据
  const tabs = useMemo(() => (wnapp.tabs || []) as BrowserTab[], [wnapp.tabs]);
  const activeTabId = useMemo(() => wnapp.activeTabId || null, [wnapp.activeTabId]);

  // 获取当前激活的标签页
  const activeTab = useMemo(() => {
    return tabs.find((tab: BrowserTab) => tab.id === activeTabId) || null;
  }, [tabs, activeTabId]);

  /**
   * 创建新标签页
   * 优先从后端获取预分配 tabId（消除注册延迟），失败则回退前端生成
   */
  const createTab = useCallback(async (params?: CreateTabParams) => {
    const { url, background } = params || {};

    // 检查标签页数量限制
    if (isTabLimitReached(tabs.length)) {
      return null;
    }

    // info 从后端获取预分配 tabKey（前端创建 tab 前调用，后端提前知晓，消除 _blank 等注册延迟）
    let reservedTabId: string | undefined;
    try {
      const result = await window.electron?.ipcRenderer.invokeMessage('edge:reserve-tab-key');
      reservedTabId = (result as { tabId?: string }).tabId;
    } catch {
      // info 后端预分配失败，回退前端本地生成
    }

    // 创建新标签页数据（使用后端预分配 tabId）
    const newTab = createNewTabData(url, reservedTabId);

    // 判断新标签页是否需要激活
    const shouldActiveNewTab = !background || !activeTabId;

    // 更新所有标签页的激活状态
    const updatedTabs = shouldActiveNewTab
      ? tabs.map((tab) => ({ ...tab, isActive: false })).concat(newTab)
      : tabs
          .map((tab) => ({ ...tab, isActive: tab.id === activeTabId }))
          .concat({ ...newTab, isActive: false });

    // 发送 Redux action
    dispatch({
      type: 'EDGE_UPDATE_TABS',
      payload: {
        tabs: updatedTabs,
        activeTabId: shouldActiveNewTab ? newTab.id : activeTabId,
      },
    });

    return newTab.id;
  }, [tabs, activeTabId, dispatch]);

  /**
   * 关闭标签页
   */
  const closeTab = useCallback((tabId: string) => {
    // 如果只有一个标签页，不关闭
    if (tabs.length <= 1) {
      return;
    }

    // 找到要关闭的标签页索引
    const index = tabs.findIndex((tab) => tab.id === tabId);

    if (index === -1) {
      return;
    }

    // 过滤掉要关闭的标签页
    const newTabs = tabs.filter((tab) => tab.id !== tabId);

    // 如果关闭的是当前激活的标签页，需要激活相邻标签页
    let newActiveTabId = activeTabId;

    if (tabId === activeTabId) {
      const adjacentIndex = Math.min(index, newTabs.length - 1);
      newActiveTabId = newTabs[adjacentIndex]?.id || null;
    }

    // 同步所有标签页激活状态
    const updatedTabs = newTabs.map((tab) => ({
      ...tab,
      isActive: tab.id === newActiveTabId,
    }));

    // 发送 Redux action
    dispatch({
      type: 'EDGE_UPDATE_TABS',
      payload: {
        tabs: updatedTabs,
        activeTabId: newActiveTabId,
      },
    });
  }, [tabs, activeTabId, dispatch]);

  /**
   * 切换标签页
   */
  const switchTab = useCallback((tabId: string) => {
    // 更新所有标签页的激活状态
    const updatedTabs = tabs.map((tab) => ({
      ...tab,
      isActive: tab.id === tabId,
    }));

    // 发送 Redux action
    dispatch({
      type: 'EDGE_UPDATE_TABS',
      payload: {
        tabs: updatedTabs,
        activeTabId: tabId,
      },
    });
  }, [tabs, dispatch]);

  /**
   * 更新标签页信息
   */
  const updateTab = useCallback((tabId: string, updates: Partial<BrowserTab>) => {
    // 更新指定标签页
    const updatedTabs = tabs.map((tab) =>
      tab.id === tabId ? { ...tab, ...updates } : tab,
    );

    // 发送 Redux action
    dispatch({
      type: 'EDGE_UPDATE_TABS',
      payload: {
        tabs: updatedTabs,
        activeTabId,
      },
    });
  }, [tabs, activeTabId, dispatch]);

  /**
   * 批量更新标签页
   */
  const updateTabs = useCallback((newTabs: BrowserTab[], newActiveTabId: string | null) => {
    dispatch({
      type: 'EDGE_UPDATE_TABS',
      payload: {
        tabs: newTabs,
        activeTabId: newActiveTabId,
      },
    });
  }, [dispatch]);

  return {
    tabs,
    activeTabId,
    activeTab,
    createTab,
    closeTab,
    switchTab,
    updateTab,
    updateTabs,
  };
};
