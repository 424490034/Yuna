import type { Knex } from 'knex';

import type {
  EdgeFaviconCleanupRequest,
  EdgeFaviconCleanupResponse,
  EdgeFaviconStatsResponse,
  EdgeFaviconTaskQueueStats,
} from '../../types/edge/faviconCache';
import {
  FAVICON_DEFAULT_EXPIRED_MS,
  FAVICON_DEFAULT_MAX_COUNT,
} from '../../services/edge/favicon/faviconConstants';

// info LRU 清理参数接口
interface CleanupLRUParams {
  // info knex 事务对象
  trx: Knex.Transaction;
  // info 数据库表名
  modelKey: string;
  // info 清理请求参数
  params: EdgeFaviconCleanupRequest;
}

// info 缓存统计聚合结果接口
interface FaviconStatsAggregate {
  // info 总条数
  totalCount?: number;
  // info 总字节数
  totalBytes?: number;
  // info 有效条数
  validCount?: number;
  // info 失败条数
  failedCount?: number;
  // info 近7天抓取数
  recentFetchCount?: number;
  // info 最早记录时间
  oldestRecordAt?: number;
  // info 最近记录时间
  newestRecordAt?: number;
}

// info 缓存统计参数接口
interface FaviconStatsParams {
  // info knex 事务对象
  trx: Knex.Transaction;
  // info 数据库表名
  modelKey: string;
  // info 任务队列状态
  queueStats: EdgeFaviconTaskQueueStats;
}

// info LRU 清理(SQL 化批量删除,避免全表加载)
export async function cleanupLRU(
  cleanupParams: CleanupLRUParams,
): Promise<EdgeFaviconCleanupResponse> {
  const { trx, modelKey, params } = cleanupParams;
  const startTime = Date.now();
  const maxCount = params.maxCount ?? FAVICON_DEFAULT_MAX_COUNT;
  const expiredMs = params.expiredMs ?? FAVICON_DEFAULT_EXPIRED_MS;
  const onlyFailed = params.onlyFailed ?? false;

  // info 查询总数(只 count,不加载记录)
  const countResult = await trx(modelKey).count('* as total').first();
  const beforeCount = (countResult?.total as number) || 0;

  if (beforeCount === 0) {
    return {
      beforeCount: 0,
      afterCount: 0,
      deletedCount: 0,
      durationMs: Date.now() - startTime,
    };
  }

  const now = Date.now();
  const expiredThreshold = now - expiredMs;
  let deletedCount = 0;

  if (onlyFailed) {
    // info 仅清理失败记录(单条 SQL)
    const result = await trx(modelKey)
      .whereNotNull('lastError')
      .del();
    deletedCount = result || 0;
  } else {
    // info 优先清理:过期且低频访问的记录
    const expiredAndLowFreqIds = await trx(modelKey)
      .select('id')
      .where('lastAccessAt', '<', expiredThreshold)
      .andWhere('fetchCount', '<', 3)
      .orderBy('lastAccessAt', 'asc');
    if (expiredAndLowFreqIds.length > 0) {
      const idsToDelete = expiredAndLowFreqIds.map((r: { id: string }) => r.id);
      await trx(modelKey).whereIn('id', idsToDelete).del();
      deletedCount += idsToDelete.length;
    }

    // info 超量清理:按 lastAccessAt 升序保留前 maxCount 条
    const afterExpiredCount = beforeCount - deletedCount;
    if (afterExpiredCount > maxCount) {
      const overLimit = afterExpiredCount - maxCount;
      const overflowIds = await trx(modelKey)
        .select('id')
        .orderBy('lastAccessAt', 'asc')
        .limit(overLimit);
      if (overflowIds.length > 0) {
        const idsToDelete = overflowIds.map((r: { id: string }) => r.id);
        await trx(modelKey).whereIn('id', idsToDelete).del();
        deletedCount += idsToDelete.length;
      }
    }
  }

  // info 统计清理后总数
  const afterResult = await trx(modelKey).count('* as total').first();
  const afterCount = (afterResult?.total as number) || 0;

  return {
    beforeCount,
    afterCount,
    deletedCount,
    durationMs: Date.now() - startTime,
  };
}

// info 缓存统计(SQL 聚合查询,避免全表加载)
export async function stats(
  statsParams: FaviconStatsParams,
): Promise<EdgeFaviconStatsResponse> {
  const { trx, modelKey, queueStats } = statsParams;
  const now = Date.now();
  const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;

  // info 聚合查询:count/sum/case when
  const aggregate = await trx(modelKey)
    .select(
      trx.raw('COUNT(*) as totalCount'),
      trx.raw('COALESCE(SUM(LENGTH("data")), 0) as totalBytes'),
      trx.raw('SUM(CASE WHEN "data" IS NOT NULL THEN 1 ELSE 0 END) as validCount'),
      trx.raw('SUM(CASE WHEN "lastError" IS NOT NULL THEN 1 ELSE 0 END) as failedCount'),
      trx.raw('SUM(CASE WHEN "lastFetchAt" IS NOT NULL AND "lastFetchAt" >= ? THEN 1 ELSE 0 END) as recentFetchCount', [sevenDaysAgo]),
      trx.raw('MIN("createTime") as oldestRecordAt'),
      trx.raw('MAX("createTime") as newestRecordAt'),
    )
    .first() as FaviconStatsAggregate | undefined;

  const totalCount = aggregate?.totalCount || 0;
  const totalBytes = aggregate?.totalBytes || 0;
  const validCount = aggregate?.validCount || 0;
  const failedCount = aggregate?.failedCount || 0;
  const recentFetchCount = aggregate?.recentFetchCount || 0;

  return {
    totalCount,
    totalBytes,
    avgBytes: totalCount > 0 ? Math.floor(totalBytes / totalCount) : 0,
    validCount,
    failedCount,
    recentFetchCount,
    oldestRecordAt: aggregate?.oldestRecordAt,
    newestRecordAt: aggregate?.newestRecordAt,
    taskQueue: queueStats,
  };
}
