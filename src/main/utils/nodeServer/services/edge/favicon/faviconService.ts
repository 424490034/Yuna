import type {
  EdgeFaviconCleanupRequest,
  EdgeFaviconCleanupResponse,
  EdgeFaviconRefreshRequest,
  EdgeFaviconRefreshResponse,
  EdgeFaviconStatsResponse,
  FaviconTaskItem,
} from '../../../types/edge/faviconCache';
import { EdgeFaviconCacheStore } from '../../../store/edge/faviconCache';
import { fetchFavicon, sanitizeErrorForStorage } from './faviconFetcher';
import { advanceBatchProgress, cancelBatch, startBatchRefresh, stopBatchTimers } from './faviconBatchManager';
import { FaviconEventEmitter } from './faviconEventEmitter';
import {
  FAVICON_FAILURE_COOLDOWN_MS,
  FAVICON_FAILURE_THRESHOLD,
  FAVICON_LRU_CLEANUP_INTERVAL_MS,
} from './faviconConstants';
import { FaviconTaskQueue } from './faviconTaskQueue';

// info 注入队列处理器(返回成败结果,由队列层决定是否重试)
FaviconTaskQueue.setHandler((task) => processSingleTask(task));

// info LRU 清理定时器引用
let lruCleanupTimer: NodeJS.Timeout | null = null;

// info LRU 启动延迟 timer(便于 stop 时清理)
let lruStartupTimer: NodeJS.Timeout | null = null;

// info 处理单个 favicon 抓取任务(返回成败,通知队列层是否重试)
const processSingleTask = async (task: FaviconTaskItem): Promise<{ success: boolean }> => {
  try {
    // info 非强制刷新时,先检查缓存有效性
    if (!task.force) {
      const cached = await EdgeFaviconCacheStore.getByPageUrl({
        pageUrl: task.pageUrl,
        touch: false,
      });
      if (cached) {
        // info 缓存命中,推送 updated 事件
        FaviconEventEmitter.emitUpdated({
          pageUrl: task.pageUrl,
          dataUrl: cached.dataUrl,
          mimeType: cached.mimeType,
        });
        // info 通知批量任务进度(缓存命中视为成功)
        if (task.batchTaskId) {
          advanceBatchProgress(task.batchTaskId, task.pageUrl, true);
        }
        return { success: true };
      }
    }
    // info 执行抓取
    const result = await fetchFavicon({
      pageUrl: task.pageUrl,
      hintFaviconUrl: task.hintFaviconUrl,
    });
    if (!result.success) {
      // info 失败入库(脱敏后的错误码)
      const safeError = sanitizeErrorForStorage(result.error || 'EDGE_FAVICON_FETCH_FAILED');
      await EdgeFaviconCacheStore.markFetchError({
        pageUrl: task.pageUrl,
        error: safeError,
      });
      FaviconEventEmitter.emitFetchFailed({
        pageUrl: task.pageUrl,
        error: safeError,
      });
      // info 通知批量任务进度(失败)
      if (task.batchTaskId) {
        advanceBatchProgress(task.batchTaskId, task.pageUrl, false);
      }
      return { success: false };
    }
    // info 成功入库
    await EdgeFaviconCacheStore.saveFavicon({
      pageUrl: task.pageUrl,
      faviconUrl: result.faviconUrl,
      data: result.data,
      mimeType: result.mimeType,
      width: result.width,
      height: result.height,
      byteSize: result.byteSize,
    });
    // info 推送更新事件
    if (result.data && result.mimeType) {
      FaviconEventEmitter.emitUpdated({
        pageUrl: task.pageUrl,
        dataUrl: `data:${result.mimeType};base64,${result.data}`,
        mimeType: result.mimeType,
      });
    }
    // info 通知批量任务进度(成功)
    if (task.batchTaskId) {
      advanceBatchProgress(task.batchTaskId, task.pageUrl, true);
    }
    return { success: true };
  } catch (error) {
    // info 兜底异常,防止队列阻塞
    const safeError = sanitizeErrorForStorage((error as Error).message || 'EDGE_FAVICON_FETCH_FAILED');
    await EdgeFaviconCacheStore.markFetchError({
      pageUrl: task.pageUrl,
      error: safeError,
    }).catch(() => {
      // info 入库失败忽略
    });
    if (task.batchTaskId) {
      advanceBatchProgress(task.batchTaskId, task.pageUrl, false);
    }
    return { success: false };
  }
};

// info 检查 URL 是否在失败冷却期内
const isRecentlyFailed = async (pageUrl: string): Promise<boolean> => {
  const normalized = pageUrl.trim();
  const existed = await EdgeFaviconCacheStore.getByPageUrl({
    pageUrl: normalized,
    touch: false,
  });
  // info 缓存命中表示已有有效数据,不算失败
  if (existed) {
    return false;
  }
  // info 查询原始记录判断失败次数(通过 domain + pageUrl 关联)
  const domain = (() => {
    try {
      return new URL(normalized).hostname;
    } catch {
      return '';
    }
  })();
  if (!domain) {
    return false;
  }
  const domainRecords = await EdgeFaviconCacheStore.getByDomain(domain);
  const targetRecord = domainRecords.find(
    (record) => record.pageUrl === normalized,
  );
  if (!targetRecord || !targetRecord.lastError) {
    return false;
  }
  // info 失败次数超阈值且在冷却期内
  if (targetRecord.fetchCount >= FAVICON_FAILURE_THRESHOLD) {
    const elapsed = Date.now() - (targetRecord.lastFetchAt || 0);
    if (elapsed < FAVICON_FAILURE_COOLDOWN_MS) {
      return true;
    }
  }
  return false;
};

// info 触发单个 favicon 抓取
const refreshFavicon = async (params: EdgeFaviconRefreshRequest): Promise<EdgeFaviconRefreshResponse> => {
  // info 非强制时检查缓存有效性
  if (!params.force) {
    const cached = await EdgeFaviconCacheStore.getByPageUrl({
      pageUrl: params.pageUrl,
      touch: false,
    });
    if (cached) {
      return { queued: false, skipReason: 'cache_valid' };
    }
    // info 检查失败冷却
    if (await isRecentlyFailed(params.pageUrl)) {
      return { queued: false, skipReason: 'recently_failed' };
    }
  }
  // info 入队
  const result = await FaviconTaskQueue.add({
    pageUrl: params.pageUrl,
    hintFaviconUrl: params.hintFaviconUrl,
    force: params.force,
    priority: params.priority,
  });
  if (!result.queued) {
    return { queued: false, skipReason: 'queue_full' };
  }
  return { queued: true, taskId: result.taskId };
};

// info 手动触发 LRU 清理
const cleanup = async (params: EdgeFaviconCleanupRequest): Promise<EdgeFaviconCleanupResponse> => {
  return await EdgeFaviconCacheStore.cleanupLRU(params);
};

// info 缓存统计
const stats = async (): Promise<EdgeFaviconStatsResponse> => {
  return await EdgeFaviconCacheStore.stats(FaviconTaskQueue.getStats());
};

// info 启动 LRU 定时清理(应用启动后延迟 5 分钟执行)
const startLRUCleanupTimer = (): void => {
  if (lruCleanupTimer || lruStartupTimer) {
    return;
  }
  lruStartupTimer = setTimeout(() => {
    lruStartupTimer = null;
    lruCleanupTimer = setInterval(
      () => {
        EdgeFaviconCacheStore.cleanupLRU({}).catch((error) => {
          // eslint-disable-next-line no-console
          console.warn('Favicon LRU cleanup failed:', error);
        });
      },
      FAVICON_LRU_CLEANUP_INTERVAL_MS,
    );
  }, 5 * 60 * 1000);
};

// info 停止所有定时器(应用退出时调用)
const stopAllTimers = (): void => {
  if (lruStartupTimer) {
    clearTimeout(lruStartupTimer);
    lruStartupTimer = null;
  }
  if (lruCleanupTimer) {
    clearInterval(lruCleanupTimer);
    lruCleanupTimer = null;
  }
  // info 清理批量任务相关定时器
  stopBatchTimers();
};

// info 启动时初始化
startLRUCleanupTimer();

// info 服务导出
export const FaviconService = {
  refreshFavicon,
  startBatchRefresh,
  cancelBatch,
  cleanup,
  stats,
  stopAllTimers,
};
