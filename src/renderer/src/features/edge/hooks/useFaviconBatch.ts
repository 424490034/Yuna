import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSocketContext } from '../../../providers/socket';
import {
  useEdgeFaviconBatchRefresh,
  useEdgeFaviconQueryBatch,
} from '../../../apis/edge/faviconCache';
import type {
  EdgeFaviconBatchDoneEvent,
  EdgeFaviconBatchProgressEvent,
  EdgeFaviconQueryBatchResponse,
  EdgeFaviconUpdatedEvent,
} from '../../../../../main/utils/nodeServer/types/edge/faviconCache';
import { FaviconEventName } from '../consts/favicon';
import type { FaviconBatchProgress } from '../types/faviconBatch';
import { normalizePageUrl } from '../utils/urlUtils';

// info 批量任务进度(含任务 ID 和完成状态)
interface BatchProgressState extends FaviconBatchProgress {
  // info 任务 ID
  taskId: string | null;
  // info 是否完成
  done: boolean;
}

// info 初始进度状态
const INITIAL_PROGRESS: BatchProgressState = {
  taskId: null,
  processed: 0,
  total: 0,
  successCount: 0,
  failedCount: 0,
  done: false,
};

// info useFaviconBatch 返回值
interface UseFaviconBatchResult {
  // info 缓存映射(原始 URL -> dataUrl)
  cacheMap: Record<string, string | null>;
  // info 是否正在批量加载
  loading: boolean;
  // info 批量任务进度
  progress: BatchProgressState;
  // info 触发批量重抓
  startBatchRefresh: (pageUrls: string[], force?: boolean) => Promise<void>;
}

// info 批量 Favicon 缓存 Hook
export const useFaviconBatch = (): UseFaviconBatchResult => {
  // info 缓存数据(原始 URL -> dataUrl)
  const [cacheMap, setCacheMap] = useState<Record<string, string | null>>({});
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<BatchProgressState>(INITIAL_PROGRESS);

  // info 接口实例
  const [, queryBatch] = useEdgeFaviconQueryBatch();
  const [, batchRefresh] = useEdgeFaviconBatchRefresh();

  // info Socket 订阅
  const { subscribe, unsubscribe } = useSocketContext();

  // info 规范化 URL -> 原始 URL 反向映射(O(1) 查找,避免 O(n) 遍历)
  const normalizedToOriginalRef = useRef<Map<string, string>>(new Map());

  // info 单个 favicon 更新事件处理(使用正确的 EdgeFaviconUpdatedEvent 类型)
  const handleUpdated = useCallback((payload: EdgeFaviconUpdatedEvent) => {
    if (!payload) {
      return;
    }

    const normalized = normalizePageUrl(payload.pageUrl);
    const originalUrl = normalizedToOriginalRef.current.get(normalized);

    // info 仅更新已知 URL(当前 cacheMap 中的)
    if (!originalUrl) {
      return;
    }

    setCacheMap((prev) => ({
      ...prev,
      [originalUrl]: payload.dataUrl ?? null,
    }));
  }, []);

  // info 批量进度事件处理
  const handleBatchProgress = useCallback(
    (payload: EdgeFaviconBatchProgressEvent) => {
      if (!payload) {
        return;
      }

      setProgress({
        taskId: payload.taskId,
        processed: payload.processed,
        total: payload.total,
        successCount: payload.successCount,
        failedCount: payload.failedCount,
        done: false,
      });
    },
    [],
  );

  // info 批量完成事件处理
  const handleBatchDone = useCallback((payload: EdgeFaviconBatchDoneEvent) => {
    if (!payload) {
      return;
    }

    setProgress((prev) => ({
      ...prev,
      successCount: payload.successCount,
      failedCount: payload.failedCount,
      done: true,
    }));
    setLoading(false);
  }, []);

  // info 订阅 Socket 事件(组件挂载时订阅一次)
  useEffect(() => {
    subscribe(FaviconEventName.Updated, handleUpdated);
    subscribe<EdgeFaviconBatchProgressEvent>(
      FaviconEventName.BatchProgress,
      handleBatchProgress,
    );
    subscribe<EdgeFaviconBatchDoneEvent>(FaviconEventName.BatchDone, handleBatchDone);

    return () => {
      unsubscribe(FaviconEventName.Updated, handleUpdated);
      unsubscribe<EdgeFaviconBatchProgressEvent>(
        FaviconEventName.BatchProgress,
        handleBatchProgress,
      );
      unsubscribe<EdgeFaviconBatchDoneEvent>(FaviconEventName.BatchDone, handleBatchDone);
    };
  }, [
    handleBatchDone,
    handleBatchProgress,
    handleUpdated,
    subscribe,
    unsubscribe,
  ]);

  // info 批量查询缓存(内部方法,不管理 loading 状态,由调用方统一管理)
  const queryBatchCacheInternal = useCallback(
    async (pageUrls: string[]) => {
      if (pageUrls.length === 0) {
        return;
      }

      const response = await queryBatch({ data: { pageUrls } });
      const data: EdgeFaviconQueryBatchResponse = response.data.data;
      const nextMap: Record<string, string | null> = {};

      Object.keys(data.items).forEach((originalUrl) => {
        nextMap[originalUrl] = data.items[originalUrl]?.dataUrl ?? null;
        // info 同步更新反向映射
        normalizedToOriginalRef.current.set(normalizePageUrl(originalUrl), originalUrl);
      });

      setCacheMap((prev) => ({ ...prev, ...nextMap }));
    },
    [queryBatch],
  );

  // info 触发批量重抓(统一管理 loading 生命周期,避免闪烁)
  const startBatchRefresh = useCallback(
    async (pageUrls: string[], force = false) => {
      if (pageUrls.length === 0) {
        return;
      }

      setLoading(true);
      setProgress(INITIAL_PROGRESS);

      try {
        // info 先批量查询已有缓存(不单独管理 loading)
        await queryBatchCacheInternal(pageUrls);

        // info 触发后端批量任务
        const response = await batchRefresh({ data: { pageUrls, force } });
        const { taskId, total } = response.data.data;

        setProgress({
          taskId,
          processed: 0,
          total,
          successCount: 0,
          failedCount: 0,
          done: false,
        });
      } catch {
        setLoading(false);
        setProgress((prev) => ({ ...prev, done: true }));
      }
    },
    [batchRefresh, queryBatchCacheInternal],
  );

  return useMemo(
    () => ({
      cacheMap,
      loading,
      progress,
      startBatchRefresh,
    }),
    [cacheMap, loading, progress, startBatchRefresh],
  );
};

