/**
 * 命令历史记录 Hook
 * 管理用户执行的命令历史，支持持久化存储
 */
import { useState, useCallback, useEffect } from 'react';
import type { CommandHistoryItem } from '../types/cli-terminal';

/** 最大历史记录数 */
const MAX_HISTORY = 50;

/** 本地存储键 */
const STORAGE_KEY = 'openclaw-cli-history';

/**
 * 命令历史记录 Hook
 */
export function useCommandHistory() {
  const [history, setHistory] = useState<CommandHistoryItem[]>([]);

  /** 从 localStorage 加载历史 */
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as CommandHistoryItem[];
        setHistory(parsed);
      }
    } catch (error) {
      console.error('加载命令历史失败:', error);
    }
  }, []);

  /** 添加历史记录 */
  const addHistory = useCallback((item: CommandHistoryItem) => {
    setHistory((prev) => {
      const newHistory = [item, ...prev].slice(0, MAX_HISTORY);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(newHistory));
      } catch (error) {
        console.error('保存命令历史失败:', error);
      }
      return newHistory;
    });
  }, []);

  /** 清空历史 */
  const clearHistory = useCallback(() => {
    setHistory([]);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      console.error('清空命令历史失败:', error);
    }
  }, []);

  /** 删除单条历史 */
  const removeHistory = useCallback((timestamp: number) => {
    setHistory((prev) => {
      const newHistory = prev.filter((item) => item.timestamp !== timestamp);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(newHistory));
      } catch (error) {
        console.error('更新命令历史失败:', error);
      }
      return newHistory;
    });
  }, []);

  return { history, addHistory, clearHistory, removeHistory };
}
