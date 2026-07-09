import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type {
  EdgeFaviconBatchRefreshRequest,
  EdgeFaviconBatchRefreshResponse,
  EdgeFaviconCancelBatchRequest,
  EdgeFaviconCancelBatchResponse,
  EdgeFaviconCleanupRequest,
  EdgeFaviconCleanupResponse,
  EdgeFaviconQueryBatchRequest,
  EdgeFaviconQueryBatchResponse,
  EdgeFaviconQueryRequest,
  EdgeFaviconQueryResponse,
  EdgeFaviconRefreshRequest,
  EdgeFaviconRefreshResponse,
  EdgeFaviconStatsRequest,
  EdgeFaviconStatsResponse,
} from '../../../../main/utils/nodeServer/types/edge/faviconCache';

// info 导出类型(便于组件层引用)
export type {
  EdgeFaviconBatchRefreshRequest,
  EdgeFaviconBatchRefreshResponse,
  EdgeFaviconCancelBatchRequest,
  EdgeFaviconCancelBatchResponse,
  EdgeFaviconCleanupRequest,
  EdgeFaviconCleanupResponse,
  EdgeFaviconQueryBatchRequest,
  EdgeFaviconQueryBatchResponse,
  EdgeFaviconQueryRequest,
  EdgeFaviconQueryResponse,
  EdgeFaviconRefreshRequest,
  EdgeFaviconRefreshResponse,
  EdgeFaviconStatsRequest,
  EdgeFaviconStatsResponse,
};

// info 单条查询 Favicon 缓存
export const useEdgeFaviconQuery = () =>
  useRequest<{ data: EdgeFaviconQueryResponse }, EdgeFaviconQueryRequest>(
    {
      url: NodeIPCServerUrl.EdgeFaviconQuery,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 批量查询 Favicon 缓存
export const useEdgeFaviconQueryBatch = () =>
  useRequest<{ data: EdgeFaviconQueryBatchResponse }, EdgeFaviconQueryBatchRequest>(
    {
      url: NodeIPCServerUrl.EdgeFaviconQueryBatch,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 触发单个 Favicon 抓取
export const useEdgeFaviconRefresh = () =>
  useRequest<{ data: EdgeFaviconRefreshResponse }, EdgeFaviconRefreshRequest>(
    {
      url: NodeIPCServerUrl.EdgeFaviconRefresh,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 触发批量 Favicon 抓取
export const useEdgeFaviconBatchRefresh = () =>
  useRequest<{ data: EdgeFaviconBatchRefreshResponse }, EdgeFaviconBatchRefreshRequest>(
    {
      url: NodeIPCServerUrl.EdgeFaviconBatchRefresh,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 取消批量抓取任务
export const useEdgeFaviconCancelBatch = () =>
  useRequest<{ data: EdgeFaviconCancelBatchResponse }, EdgeFaviconCancelBatchRequest>(
    {
      url: NodeIPCServerUrl.EdgeFaviconCancelBatch,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 触发 LRU 清理
export const useEdgeFaviconCleanup = () =>
  useRequest<{ data: EdgeFaviconCleanupResponse }, EdgeFaviconCleanupRequest>(
    {
      url: NodeIPCServerUrl.EdgeFaviconCleanup,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 查询缓存统计
export const useEdgeFaviconStats = () =>
  useRequest<{ data: EdgeFaviconStatsResponse }, EdgeFaviconStatsRequest>(
    {
      url: NodeIPCServerUrl.EdgeFaviconStats,
      method: 'post',
    },
    {
      manual: true,
    },
  );

