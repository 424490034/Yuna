import type { LogicFuncProps } from '../../router';
import { EdgeFaviconCacheStore } from '../../store/edge/faviconCache';
import { FaviconService } from '../../services/edge/favicon/faviconService';
import { FAVICON_BATCH_QUERY_LIMIT, FAVICON_BATCH_REFRESH_LIMIT } from '../../services/edge/favicon/faviconConstants';
import type {
  EdgeFaviconCancelBatchRequest,
  EdgeFaviconCleanupRequest,
  EdgeFaviconQueryBatchRequest,
  EdgeFaviconQueryRequest,
  EdgeFaviconRefreshRequest,
  EdgeFaviconStatsRequest,
  EdgeFaviconBatchRefreshRequest,
} from '../../types/edge/faviconCache';

// info 响应类型推导(与 Store/Service 返回类型保持一致)
export type EdgeFaviconQueryResponse = Awaited<ReturnType<typeof EdgeFaviconCacheStore.getByPageUrl>>;
export type EdgeFaviconQueryBatchResponse = Awaited<ReturnType<typeof EdgeFaviconCacheStore.getBatch>>;
export type EdgeFaviconRefreshResponse = Awaited<ReturnType<typeof FaviconService.refreshFavicon>>;
export type EdgeFaviconBatchRefreshResponse = Awaited<ReturnType<typeof FaviconService.startBatchRefresh>>;
export type EdgeFaviconCancelBatchResponse = Awaited<ReturnType<typeof FaviconService.cancelBatch>>;
export type EdgeFaviconCleanupResponse = Awaited<ReturnType<typeof FaviconService.cleanup>>;
export type EdgeFaviconStatsResponse = Awaited<ReturnType<typeof FaviconService.stats>>;

// info 请求处理 Props 类型
type EdgeFaviconQueryProps = LogicFuncProps<EdgeFaviconQueryResponse, EdgeFaviconQueryRequest>;
type EdgeFaviconQueryBatchProps = LogicFuncProps<EdgeFaviconQueryBatchResponse, EdgeFaviconQueryBatchRequest>;
type EdgeFaviconRefreshProps = LogicFuncProps<EdgeFaviconRefreshResponse, EdgeFaviconRefreshRequest>;
type EdgeFaviconBatchRefreshProps = LogicFuncProps<EdgeFaviconBatchRefreshResponse, EdgeFaviconBatchRefreshRequest>;
type EdgeFaviconCancelBatchProps = LogicFuncProps<EdgeFaviconCancelBatchResponse, EdgeFaviconCancelBatchRequest>;
type EdgeFaviconCleanupProps = LogicFuncProps<EdgeFaviconCleanupResponse, EdgeFaviconCleanupRequest>;
type EdgeFaviconStatsProps = LogicFuncProps<EdgeFaviconStatsResponse, EdgeFaviconStatsRequest>;

// info 校验 URL 是否合法
const validatePageUrl = (url: string): boolean => {
  if (!url || typeof url !== 'string') {
    return false;
  }

  try {
    const urlObj = new URL(url);

    return ['http:', 'https:'].includes(urlObj.protocol);
  } catch {
    return false;
  }
};

// info 查询单个 favicon 缓存
export const queryFavicon = async (requestData: EdgeFaviconQueryProps) => {
  const {
    requestBody: { body },
  } = requestData;

  if (!validatePageUrl(body.pageUrl)) {
    throw new Error('EDGE_FAVICON_URL_INVALID');
  }

  return {
    data: await EdgeFaviconCacheStore.getByPageUrl({
      pageUrl: body.pageUrl,
      touch: body.touch,
    }),
  };
};

// info 批量查询 favicon 缓存
export const queryFaviconBatch = async (requestData: EdgeFaviconQueryBatchProps) => {
  const {
    requestBody: { body },
  } = requestData;

  if (!Array.isArray(body.pageUrls)) {
    throw new Error('EDGE_FAVICON_URL_INVALID');
  }

  if (body.pageUrls.length > FAVICON_BATCH_QUERY_LIMIT) {
    throw new Error('EDGE_FAVICON_BATCH_LIMIT');
  }

  return {
    data: await EdgeFaviconCacheStore.getBatch({
      pageUrls: body.pageUrls,
      touch: body.touch,
    }),
  };
};

// info 触发单个 favicon 抓取
export const refreshFavicon = async (requestData: EdgeFaviconRefreshProps) => {
  const {
    requestBody: { body },
  } = requestData;

  if (!validatePageUrl(body.pageUrl)) {
    throw new Error('EDGE_FAVICON_URL_INVALID');
  }

  return {
    data: await FaviconService.refreshFavicon(body),
  };
};

// info 触发批量抓取
export const batchRefreshFavicon = async (requestData: EdgeFaviconBatchRefreshProps) => {
  const {
    requestBody: { body },
  } = requestData;

  if (!Array.isArray(body.pageUrls)) {
    throw new Error('EDGE_FAVICON_URL_INVALID');
  }

  if (body.pageUrls.length > FAVICON_BATCH_REFRESH_LIMIT) {
    throw new Error('EDGE_FAVICON_BATCH_LIMIT');
  }

  return {
    data: FaviconService.startBatchRefresh(body),
  };
};

// info 取消批量任务
export const cancelFaviconBatch = async (requestData: EdgeFaviconCancelBatchProps) => {
  const {
    requestBody: {
      body: { taskId },
    },
  } = requestData;

  if (!taskId) {
    throw new Error('EDGE_FAVICON_TASK_NOT_FOUND');
  }

  return {
    data: FaviconService.cancelBatch(taskId),
  };
};

// info 手动触发 LRU 清理
export const cleanupFavicon = async (requestData: EdgeFaviconCleanupProps) => {
  const {
    requestBody: { body },
  } = requestData;

  return {
    data: await FaviconService.cleanup(body || {}),
  };
};

// info 缓存统计
export const statsFavicon = async (_: EdgeFaviconStatsProps) => {
  return {
    data: await FaviconService.stats(),
  };
};
