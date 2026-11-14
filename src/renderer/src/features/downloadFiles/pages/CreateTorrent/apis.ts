import { useRequest } from '../../../../hooks/useRequest';
import { TORRENT_CREATOR_ROUTES } from '../../../../../../main/utils/nodeServer/server/aria2/torrent/routes';
import type {
  CancelTorrentJobRequest,
  CancelTorrentJobResponse,
  CreateTorrentJobRequest,
  CreateTorrentJobResponse,
  ExportTorrentRequest,
  PickTorrentSourceRequest,
  PickTorrentSourceResponse,
  QueryTorrentJobRequest,
} from '../../../../../../main/utils/nodeServer/server/aria2/torrent';
import type {
  TorrentExportResult,
  TorrentJobSnapshot,
} from '../../../../../../main/utils/torrent/types';

/**
 * 选择种子来源
 * @returns 请求结果
 */
export const usePickTorrentSource = () =>
  useRequest<PickTorrentSourceResponse | null, PickTorrentSourceRequest>(
    {
      url: TORRENT_CREATOR_ROUTES.pickSource,
      method: 'post',
      data: { kind: 'file' },
    },
    { manual: true },
  );

/**
 * 创建种子作业
 * @returns 请求结果
 */
export const useStartTorrentJob = () =>
  useRequest<CreateTorrentJobResponse, CreateTorrentJobRequest>(
    {
      url: TORRENT_CREATOR_ROUTES.create,
      method: 'post',
      data: {
        source: { path: '', kind: 'file' },
      },
    },
    { manual: true },
  );

/**
 * 查询种子作业
 * @returns 请求结果
 */
export const useQueryTorrentJob = () =>
  useRequest<TorrentJobSnapshot, QueryTorrentJobRequest>(
    {
      url: TORRENT_CREATOR_ROUTES.query,
      method: 'post',
      data: { id: '' },
    },
    { manual: true },
  );

/**
 * 取消种子作业
 * @returns 请求结果
 */
export const useCancelTorrentJob = () =>
  useRequest<CancelTorrentJobResponse, CancelTorrentJobRequest>(
    {
      url: TORRENT_CREATOR_ROUTES.cancel,
      method: 'post',
      data: { id: '' },
    },
    { manual: true },
  );

/**
 * 导出种子文件
 * @returns 请求结果
 */
export const useExportTorrent = () =>
  useRequest<TorrentExportResult | null, ExportTorrentRequest>(
    {
      url: TORRENT_CREATOR_ROUTES.export,
      method: 'post',
      data: { id: '', seed: false },
    },
    { manual: true },
  );
