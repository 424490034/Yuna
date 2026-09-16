import { useCallback, useMemo, useState } from 'react';
import {
  EdgeHistoryModel,
  useEdgeHistoryClear,
  useEdgeHistoryDelete,
  useEdgeHistoryQuery,
  useEdgeHistoryRecord,
} from '../../../apis/edge/history';
import type { EdgeHistoryGroup } from '../types';
import { groupHistoryByDate, isRecordableHistoryUrl } from '../utils/historyUtils';

interface RecordHistoryVisitParams {
  url: string;
  title?: string;
  favicon?: string;
  // info 用户主动导航标记（地址栏/后退/前进；对齐 VS Code explicit，仅展示层语义）
  explicit?: boolean;
}

interface UseEdgeHistoryReturn {
  historyItems: EdgeHistoryModel[];
  loading: boolean;
  keyword: string;
  setKeyword: (keyword: string) => void;
  refreshHistory: () => Promise<void>;
  recordVisit: (params: RecordHistoryVisitParams) => Promise<void>;
  deleteHistoryItem: (historyId: string) => Promise<void>;
  clearHistory: () => Promise<void>;
  groupedHistoryItems: EdgeHistoryGroup<EdgeHistoryModel>[];
}

export const useEdgeHistory = (): UseEdgeHistoryReturn => {
  const [queryResult, queryHistoryRequest] = useEdgeHistoryQuery();
  const [recordResult, recordHistoryRequest] = useEdgeHistoryRecord();
  const [deleteResult, deleteHistoryRequest] = useEdgeHistoryDelete();
  const [clearResult, clearHistoryRequest] = useEdgeHistoryClear();
  const [historyItems, setHistoryItems] = useState<EdgeHistoryModel[]>([]);
  const [keyword, setKeyword] = useState('');
  const [lastRecordedKey, setLastRecordedKey] = useState('');

  const loading = Boolean(
    queryResult.loading || recordResult.loading || deleteResult.loading || clearResult.loading,
  );

  const refreshHistory = useCallback(async () => {
    const response = await queryHistoryRequest({
      data: {
        page: 1,
        pageSize: 100,
        keyword: keyword.trim() || undefined,
      },
    });
    // info 接口失败/形状异常时保守空列表，防 undefined 链式崩溃
    setHistoryItems(response.data?.data?.list ?? []);
  }, [keyword, queryHistoryRequest]);

  const recordVisit = useCallback(
    async (params: RecordHistoryVisitParams) => {
      if (!isRecordableHistoryUrl(params.url)) {
        return;
      }

      const recordKey = `${params.url}|${params.title || ''}`;

      if (recordKey === lastRecordedKey) {
        return;
      }

      setLastRecordedKey(recordKey);
      await recordHistoryRequest({
        data: {
          url: params.url,
          title: params.title,
          favicon: params.favicon,
        },
      });
    },
    [lastRecordedKey, recordHistoryRequest],
  );

  const deleteHistoryItem = useCallback(
    async (historyId: string) => {
      await deleteHistoryRequest({ data: { historyId } });
      setHistoryItems((current) => current.filter((item) => item.id !== historyId));
    },
    [deleteHistoryRequest],
  );

  const clearHistory = useCallback(async () => {
    await clearHistoryRequest({ data: {} });
    setHistoryItems([]);
  }, [clearHistoryRequest]);

  const groupedHistoryItems = useMemo(() => {
    return groupHistoryByDate(historyItems);
  }, [historyItems]);

  return {
    historyItems,
    loading,
    keyword,
    setKeyword,
    refreshHistory,
    recordVisit,
    deleteHistoryItem,
    clearHistory,
    groupedHistoryItems,
  };
};
