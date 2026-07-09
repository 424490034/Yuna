import { NodeIPCServerUrl } from '../../consts/request';
import { usePageRequest } from '../../hooks/usePageRequest';
import { useRequest } from '../../hooks/useRequest';
import type { KnexQueryReturn } from '../../../../main/utils/sqlite3/knex';
import type {
  EdgeHistoryClearRequest,
  EdgeHistoryDeleteRequest,
  EdgeHistoryModel,
  EdgeHistoryQueryRequest,
  EdgeHistoryRecordRequest,
} from '../../../../main/utils/nodeServer/types/edge/history';

export type {
  EdgeHistoryClearRequest,
  EdgeHistoryDeleteRequest,
  EdgeHistoryModel,
  EdgeHistoryQueryRequest,
  EdgeHistoryRecordRequest,
};

export type EdgeHistoryQueryResponse = KnexQueryReturn<EdgeHistoryModel>;

export const useEdgeHistoryQuery = () =>
  usePageRequest<{ data: EdgeHistoryQueryResponse }, EdgeHistoryQueryRequest>(
    {
      url: NodeIPCServerUrl.EdgeHistoryQuery,
      method: 'post',
      data: {
        page: 1,
        pageSize: 50,
      },
    },
    {
      manual: true,
    },
  );

export const useEdgeHistoryRecord = () =>
  useRequest<{ data: EdgeHistoryModel }, EdgeHistoryRecordRequest>(
    {
      url: NodeIPCServerUrl.EdgeHistoryRecord,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useEdgeHistoryDelete = () =>
  useRequest<{ success: boolean }, EdgeHistoryDeleteRequest>(
    {
      url: NodeIPCServerUrl.EdgeHistoryDelete,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useEdgeHistoryClear = () =>
  useRequest<{ success: boolean }, EdgeHistoryClearRequest>(
    {
      url: NodeIPCServerUrl.EdgeHistoryClear,
      method: 'post',
      data: {},
    },
    {
      manual: true,
    },
  );
