// info 翻译历史记录 Hook
// info 提供翻译历史记录的增删查清操作
import { useCallback, useEffect, useState } from 'react';
import { getServePort } from '../../../../../../setupAxios';
import { NodeIPCServerUrl } from '../../../../../consts/request';

// info 历史记录项
export interface TranslateHistoryItem {
  id: string;
  sourceText: string;
  targetText: string;
  sourceLanguage: string;
  targetLanguage: string;
  createdAt: string;
}

// info useTranslateHistory 返回值
export interface UseTranslateHistoryReturn {
  // info 历史记录列表
  items: TranslateHistoryItem[];
  // info 是否正在加载
  loading: boolean;
  // info 添加历史记录
  add: (item: Omit<TranslateHistoryItem, 'id' | 'createdAt'>) => Promise<void>;
  // info 删除单条历史记录
  remove: (id: string) => Promise<void>;
  // info 清空所有历史记录
  clear: () => Promise<void>;
  // info 刷新列表
  refresh: () => Promise<void>;
}

// info 历史记录 Hook
export function useTranslateHistory(): UseTranslateHistoryReturn {
  const [items, setItems] = useState<TranslateHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);

  // info 获取端口
  const getPort = useCallback(() => {
    return getServePort();
  }, []);

  // info 刷新列表
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const port = getPort();
      const response = await fetch(
        `http://localhost:${port}/api${NodeIPCServerUrl.TranslateHistoryList}`,
        { method: 'POST' },
      );
      if (response.ok) {
        const result = await response.json();
        if (result?.data?.list) {
          setItems(result.data.list);
        }
      }
    } catch {
      // info 忽略错误
    } finally {
      setLoading(false);
    }
  }, [getPort]);

  // info 添加历史记录
  const add = useCallback(
    async (item: Omit<TranslateHistoryItem, 'id' | 'createdAt'>) => {
      try {
        const port = getPort();
        const response = await fetch(
          `http://localhost:${port}/api${NodeIPCServerUrl.TranslateHistoryAdd}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(item),
          },
        );
        if (response.ok) {
          // info 添加成功后刷新列表
          await refresh();
        }
      } catch {
        // info 忽略错误
      }
    },
    [getPort, refresh],
  );

  // info 删除单条历史记录
  const remove = useCallback(
    async (id: string) => {
      try {
        const port = getPort();
        const response = await fetch(
          `http://localhost:${port}/api${NodeIPCServerUrl.TranslateHistoryDelete}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id }),
          },
        );
        if (response.ok) {
          // info 删除成功后刷新列表，确保与后端同步
          await refresh();
        }
      } catch {
        // info 忽略错误
      }
    },
    [getPort, refresh],
  );

  // info 清空所有历史记录
  const clear = useCallback(async () => {
    try {
      const port = getPort();
      const response = await fetch(
        `http://localhost:${port}/api${NodeIPCServerUrl.TranslateHistoryClear}`,
        { method: 'POST' },
      );
      if (response.ok) {
        // info 清空成功后刷新列表，确保与后端同步
        await refresh();
      }
    } catch {
      // info 忽略错误
    }
  }, [getPort, refresh]);

  // info 初始化加载
  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    items,
    loading,
    add,
    remove,
    clear,
    refresh,
  };
}