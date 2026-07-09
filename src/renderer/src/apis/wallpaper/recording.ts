import { NodeIPCServerUrl } from '../../consts/request';
import { usePageRequest } from '../../hooks/usePageRequest';
import { useRequest } from '../../hooks/useRequest';
import type {
  RecordingConfigModel,
  RecordingHistoryModel,
  RecordingConfigQueryRequest,
  RecordingConfigUpdateRequest,
  RecordingHistoryQueryRequest,
  RecordingHistoryCreateRequest,
  RecordingHistoryDeleteRequest,
} from '../../../../main/utils/nodeServer/types/wallpaper/recording';
import { KnexQueryReturn } from '../../../../main/utils/sqlite3/knex';

export type {
  RecordingConfigModel,
  RecordingHistoryModel,
  RecordingConfigQueryRequest,
  RecordingConfigUpdateRequest,
  RecordingHistoryQueryRequest,
  RecordingHistoryCreateRequest,
  RecordingHistoryDeleteRequest,
};

export type RecordingHistoryQueryResponse = KnexQueryReturn<RecordingHistoryModel>;

export const useRecordingConfigQuery = () =>
  useRequest<{ data: RecordingConfigModel }, RecordingConfigQueryRequest>(
    {
      url: NodeIPCServerUrl.WallpaperRecordingConfigQuery,
      method: 'post',
      data: {},
    },
    {
      manual: true,
    },
  );

export const useRecordingConfigUpdate = () =>
  useRequest<{ data: RecordingConfigModel }, RecordingConfigUpdateRequest>(
    {
      url: NodeIPCServerUrl.WallpaperRecordingConfigUpdate,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useRecordingHistoryQuery = () =>
  usePageRequest<{ data: RecordingHistoryQueryResponse }, RecordingHistoryQueryRequest>(
    {
      url: NodeIPCServerUrl.WallpaperRecordingHistoryQuery,
      method: 'post',
      data: {
        page: 1,
        pageSize: 20,
      },
    },
    {
      manual: true,
    },
  );

export const useRecordingHistoryCreate = () =>
  useRequest<{ data: RecordingHistoryQueryResponse }, RecordingHistoryCreateRequest>(
    {
      url: NodeIPCServerUrl.WallpaperRecordingHistoryCreate,
      method: 'post',
    },
    {
      manual: true,
    },
  );

export const useRecordingHistoryDelete = () =>
  useRequest<{ success: boolean }, RecordingHistoryDeleteRequest>(
    {
      url: NodeIPCServerUrl.WallpaperRecordingHistoryDelete,
      method: 'post',
    },
    {
      manual: true,
    },
  );
