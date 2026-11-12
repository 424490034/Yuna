import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// 从后端导入类型定义
import type {
  QueryActivityRequest,
  QueryActivityResponse,
} from '../../../../main/utils/nodeServer/server/aria2/activity/query';
import type { ClearActivityRequest } from '../../../../main/utils/nodeServer/server/aria2/activity/clear';
import type { ClearActivityResponse } from '../../../../main/utils/nodeServer/server/aria2/activity/clear';
import type {
  QueryTaskActivityRequest,
  QueryTaskActivityResponse,
} from '../../../../main/utils/nodeServer/server/aria2/activity/task';
import type {
  QueryTransferStatsRequest,
  QueryTransferStatsResponse,
} from '../../../../main/utils/nodeServer/server/aria2/activity/transfer';
import type {
  QueryNotificationsRequest,
  QueryNotificationsResponse,
} from '../../../../main/utils/nodeServer/server/aria2/notification/list';
import type {
  MarkNotificationReadRequest,
  MarkNotificationReadResponse,
} from '../../../../main/utils/nodeServer/server/aria2/notification/read';
import type {
  RemoveNotificationRequest,
  RemoveNotificationResponse,
} from '../../../../main/utils/nodeServer/server/aria2/notification/remove';
import type { BatchDeleteFilesRequest } from '../../../../main/utils/nodeServer/server/aria2/task/batchDeleteFiles';
import type { BatchDeleteFilesResponse } from '../../../../main/utils/nodeServer/server/aria2/task/batchDeleteFiles';
import type { ClearNotificationsResponse } from '../../../../main/utils/nodeServer/server/aria2/notification/clear';
import type {
  ParseTorrentRequest,
  ParseTorrentResponse,
} from '../../../../main/utils/nodeServer/server/aria2/task/parseTorrent';

export type {
  QueryActivityRequest,
  QueryActivityResponse,
  QueryTaskActivityRequest,
  QueryTaskActivityResponse,
  QueryTransferStatsRequest,
  QueryTransferStatsResponse,
  QueryNotificationsRequest,
  QueryNotificationsResponse,
  MarkNotificationReadRequest,
  MarkNotificationReadResponse,
  RemoveNotificationRequest,
  RemoveNotificationResponse,
  BatchDeleteFilesRequest,
  BatchDeleteFilesResponse,
  ParseTorrentRequest,
  ParseTorrentResponse,
};

/**
 * 查询下载活动数据
 */
export const useQueryActivity = (initConfig: QueryActivityRequest = {}) =>
  useRequest<QueryActivityResponse, QueryActivityRequest>({
    url: NodeIPCServerUrl.Aria2QueryActivity,
    method: 'post',
    data: initConfig,
  });

/**
 * 查询单任务速度采样
 */
export const useQueryTaskActivity = () =>
  useRequest<QueryTaskActivityResponse, QueryTaskActivityRequest>(
    {
      url: NodeIPCServerUrl.Aria2QueryTaskActivity,
      method: 'post',
      data: { gid: '', limit: 120 },
    },
    { manual: true },
  );

/**
 * ������ػ����
 */
export const useClearActivity = () =>
  useRequest<ClearActivityResponse, ClearActivityRequest | null>(
    {
      url: NodeIPCServerUrl.Aria2ClearActivity,
      method: 'post',
      data: null,
    },
    { manual: true },
  );

/**
 * 查询传输统计
 */
export const useQueryTransferStats = (
  initConfig: QueryTransferStatsRequest = {},
) =>
  useRequest<QueryTransferStatsResponse, QueryTransferStatsRequest>({
    url: NodeIPCServerUrl.Aria2QueryTransferStats,
    method: 'post',
    data: initConfig,
  });

/**
 * 查询通知列表
 */
export const useQueryNotifications = (
  initConfig: QueryNotificationsRequest = {},
) =>
  useRequest<QueryNotificationsResponse, QueryNotificationsRequest>({
    url: NodeIPCServerUrl.Aria2QueryNotifications,
    method: 'post',
    data: initConfig,
  });

/**
 * 标记通知已读
 */
export const useMarkNotificationRead = () =>
  useRequest<MarkNotificationReadResponse, MarkNotificationReadRequest>(
    {
      url: NodeIPCServerUrl.Aria2MarkNotificationRead,
      method: 'post',
      data: {},
    },
    { manual: true },
  );

/**
 * 标记全部通知已读
 */
export const useMarkAllNotificationsRead = () =>
  useRequest<MarkNotificationReadResponse, MarkNotificationReadRequest>(
    {
      url: NodeIPCServerUrl.Aria2MarkAllNotificationsRead,
      method: 'post',
      data: { all: true },
    },
    { manual: true },
  );

/**
 * 删除通知
 */
export const useRemoveNotification = () =>
  useRequest<RemoveNotificationResponse, RemoveNotificationRequest>(
    {
      url: NodeIPCServerUrl.Aria2RemoveNotification,
      method: 'post',
      data: { id: 0 },
    },
    { manual: true },
  );

/**
 * 清空通知
 */
export const useClearNotifications = () =>
  useRequest<ClearNotificationsResponse, null>(
    {
      url: NodeIPCServerUrl.Aria2ClearNotifications,
      method: 'post',
      data: null,
    },
    { manual: true },
  );

/**
 * 批量删除任务与文件
 */
export const useBatchDeleteFiles = () =>
  useRequest<BatchDeleteFilesResponse, BatchDeleteFilesRequest>(
    {
      url: NodeIPCServerUrl.Aria2BatchDeleteFiles,
      method: 'post',
      data: { gids: [], deleteFiles: false },
    },
    { manual: true },
  );

/**
 * 解析种子文件
 */
export const useParseTorrent = () =>
  useRequest<ParseTorrentResponse, ParseTorrentRequest>(
    {
      url: NodeIPCServerUrl.Aria2ParseTorrent,
      method: 'post',
      data: { torrent: '' },
    },
    { manual: true },
  );
