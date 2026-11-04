import { useState, useCallback, useMemo } from 'react';

/**
 * 浏览器历史记录项
 */
interface HistoryItem {
  /** URL */
  url: string;

  /** 标题 */
  title?: string;

  /** 访问时间 */
  timestamp: number;
}

/**
 * 浏览器历史 Hook
 * 负责管理单个标签页的浏览历史
 */
export const useBrowserHistory = (_tabId: string) => {
  // 历史记录列表
  const [history, setHistory] = useState<HistoryItem[]>([]);

  // 当前历史索引
  const [currentIndex, setCurrentIndex] = useState<number>(-1);

  /**
   * 添加历史记录
   */
  const addHistory = useCallback((url: string, title?: string) => {
    setHistory((prev) => {
      // 如果当前不在历史末尾，删除当前位置之后的所有历史
      const newHistory = prev.slice(0, currentIndex + 1);

      // 添加新的历史记录
      newHistory.push({
        url,
        title,
        timestamp: Date.now(),
      });

      return newHistory;
    });

    // 更新当前索引
    setCurrentIndex((prev) => prev + 1);
  }, [currentIndex]);

  /**
   * 后退
   */
  const goBack = useCallback(() => {
    if (currentIndex > 0) {
      setCurrentIndex((prev) => prev - 1);

      return history[currentIndex - 1]?.url || null;
    }

    return null;
  }, [currentIndex, history]);

  /**
   * 前进
   */
  const goForward = useCallback(() => {
    if (currentIndex < history.length - 1) {
      setCurrentIndex((prev) => prev + 1);

      return history[currentIndex + 1]?.url || null;
    }

    return null;
  }, [currentIndex, history]);

  /**
   * 是否可以后退
   */
  const canGoBack = useMemo(() => currentIndex > 0, [currentIndex]);

  /**
   * 是否可以前进
   */
  const canGoForward = useMemo(() => currentIndex < history.length - 1, [currentIndex, history]);

  /**
   * 清空历史
   */
  const clearHistory = useCallback(() => {
    setHistory([]);
    setCurrentIndex(-1);
  }, []);

  return {
    history,
    currentIndex,
    addHistory,
    goBack,
    goForward,
    canGoBack,
    canGoForward,
    clearHistory,
  };
};
