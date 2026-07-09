import { memo, useCallback, useEffect, useState } from 'react';
import { message } from 'antd';
import {
  useEdgeBookmarksQuery,
} from '../../../../apis/edge/bookmarks';
import {
  useEdgeFaviconBatchRefresh,
  useEdgeFaviconCancelBatch,
  useEdgeFaviconCleanup,
  useEdgeFaviconStats,
} from '../../../../apis/edge/faviconCache';
import type {
  EdgeFaviconBatchDoneEvent,
  EdgeFaviconBatchProgressEvent,
  EdgeFaviconStatsResponse,
} from '../../../../../../main/utils/nodeServer/types/edge/faviconCache';
import { FaviconEventName } from '../../../../features/edge/consts/favicon';
import { useSocketContext } from '../../../../providers/socket';
import type { FaviconBatchProgress } from '../../../../features/edge/types/faviconBatch';
import { collectBookmarkUrls } from '../../../../features/edge/utils/faviconSync';
import { FaviconStatsCard } from './components/FaviconStatsCard';
import { FaviconCleanupCard } from './components/FaviconCleanupCard';
import { FaviconBatchCard } from './components/FaviconBatchCard';

// info Favicon 设置分区组件
export const FaviconSettingsSection = memo(() => {
  // info 接口实例
  const [, queryStats] = useEdgeFaviconStats();
  const [, cleanup] = useEdgeFaviconCleanup();
  const [, batchRefresh] = useEdgeFaviconBatchRefresh();
  const [, cancelBatch] = useEdgeFaviconCancelBatch();
  const [, queryBookmarks] = useEdgeBookmarksQuery();

  // info Socket 订阅(批量任务进度)
  const { subscribe, unsubscribe } = useSocketContext();

  // info 统计数据
  const [stats, setStats] = useState<EdgeFaviconStatsResponse | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);

  // info 清理操作状态
  const [cleanupLoading, setCleanupLoading] = useState(false);
  const [failedCleanupLoading, setFailedCleanupLoading] = useState(false);

  // info 批量任务状态
  const [batchTaskId, setBatchTaskId] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<FaviconBatchProgress | null>(null);
  const [batchStarting, setBatchStarting] = useState(false);

  // info 拉取统计
  const refreshStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const response = await queryStats({ data: {} });
      setStats(response.data.data);
    } catch {
      message.error('查询 Favicon 缓存统计失败');
    } finally {
      setStatsLoading(false);
    }
  }, [queryStats]);

  // info 初始加载
  useEffect(() => {
    void refreshStats();
  }, [refreshStats]);

  // info 订阅批量任务进度事件
  useEffect(() => {
    if (!batchTaskId) {
      return;
    }

    // info 进度事件处理
    const handleProgress = (payload: EdgeFaviconBatchProgressEvent) => {
      if (!payload || payload.taskId !== batchTaskId) {
        return;
      }

      setBatchProgress({
        processed: payload.processed,
        total: payload.total,
        successCount: payload.successCount,
        failedCount: payload.failedCount,
      });
    };

    // info 完成事件处理
    const handleDone = (payload: EdgeFaviconBatchDoneEvent) => {
      if (!payload || payload.taskId !== batchTaskId) {
        return;
      }

      message.success(
        `批量重抓完成(成功 ${payload.successCount} 个,失败 ${payload.failedCount} 个)`,
      );
      setBatchTaskId(null);
      setBatchProgress(null);
      void refreshStats();
    };

    subscribe(FaviconEventName.BatchProgress, handleProgress);
    subscribe<EdgeFaviconBatchDoneEvent>(FaviconEventName.BatchDone, handleDone);

    return () => {
      unsubscribe(FaviconEventName.BatchProgress, handleProgress);
      unsubscribe<EdgeFaviconBatchDoneEvent>(FaviconEventName.BatchDone, handleDone);
    };
  }, [batchTaskId, refreshStats, subscribe, unsubscribe]);

  // info 触发 LRU 清理(全部)
  const handleCleanupAll = useCallback(async () => {
    setCleanupLoading(true);
    try {
      const response = await cleanup({ data: {} });
      const result = response.data.data;
      message.success(
        `清理完成:删除 ${result.deletedCount} 条(耗时 ${result.durationMs}ms)`,
      );
      void refreshStats();
    } catch {
      message.error('清理 Favicon 缓存失败');
    } finally {
      setCleanupLoading(false);
    }
  }, [cleanup, refreshStats]);

  // info 仅清理失败记录
  const handleCleanupFailed = useCallback(async () => {
    setFailedCleanupLoading(true);
    try {
      const response = await cleanup({ data: { onlyFailed: true } });
      const result = response.data.data;
      message.success(
        `已清理失败记录 ${result.deletedCount} 条(耗时 ${result.durationMs}ms)`,
      );
      void refreshStats();
    } catch {
      message.error('清理失败记录失败');
    } finally {
      setFailedCleanupLoading(false);
    }
  }, [cleanup, refreshStats]);

  // info 触发批量重抓(全部书签)
  const handleBatchRefresh = useCallback(async () => {
    if (batchTaskId) {
      message.warning('当前已有批量任务在执行');
      return;
    }

    setBatchStarting(true);
    try {
      // info 先查询所有书签
      const bookmarkResponse = await queryBookmarks({ data: {} });
      const store = bookmarkResponse.data.data;
      const urls = collectBookmarkUrls(store);

      if (urls.length === 0) {
        message.info('暂无书签,无需重抓');
        return;
      }

      // info 触发批量抓取
      const response = await batchRefresh({ data: { pageUrls: urls, force: true } });
      const { taskId, total, queued } = response.data.data;

      setBatchTaskId(taskId);
      setBatchProgress({
        processed: 0,
        total,
        successCount: 0,
        failedCount: 0,
      });
      message.success(`已入队 ${queued} 个 URL(任务 ID:${taskId})`);
    } catch (err) {
      message.error((err as Error).message || '批量重抓失败');
    } finally {
      setBatchStarting(false);
    }
  }, [batchRefresh, batchTaskId, queryBookmarks]);

  // info 取消批量任务
  const handleCancelBatch = useCallback(async () => {
    if (!batchTaskId) {
      return;
    }

    try {
      await cancelBatch({ data: { taskId: batchTaskId } });
      message.success('已取消批量任务');
      setBatchTaskId(null);
      setBatchProgress(null);
    } catch {
      message.error('取消批量任务失败');
    }
  }, [batchTaskId, cancelBatch]);

  return (
    <>
      <FaviconStatsCard
        stats={stats}
        statsLoading={statsLoading}
        onRefresh={refreshStats}
      />
      <FaviconCleanupCard
        cleanupLoading={cleanupLoading}
        failedCleanupLoading={failedCleanupLoading}
        onCleanupAll={handleCleanupAll}
        onCleanupFailed={handleCleanupFailed}
      />
      <FaviconBatchCard
        batchTaskId={batchTaskId}
        batchProgress={batchProgress}
        batchStarting={batchStarting}
        onBatchRefresh={handleBatchRefresh}
        onCancelBatch={handleCancelBatch}
      />
    </>
  );
});

FaviconSettingsSection.displayName = 'FaviconSettingsSection';
