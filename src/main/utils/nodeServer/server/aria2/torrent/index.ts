import cancelTorrentJobHandler from './cancelJob';
import createTorrentJob from './createJob';
import exportTorrent from './exportTorrent';
import pickTorrentSource from './pickSource';
import queryTorrentJobHandler from './queryJob';
import { TORRENT_CREATOR_ROUTES } from './routes';

/**
 * 创建种子路由处理器
 * 需要在 nodeServer/router/aria2/index.ts 与 consts/router.ts 注册后生效
 */
export const torrentCreatorRouter = {
  [TORRENT_CREATOR_ROUTES.pickSource]: pickTorrentSource,
  [TORRENT_CREATOR_ROUTES.create]: createTorrentJob,
  [TORRENT_CREATOR_ROUTES.query]: queryTorrentJobHandler,
  [TORRENT_CREATOR_ROUTES.cancel]: cancelTorrentJobHandler,
  [TORRENT_CREATOR_ROUTES.export]: exportTorrent,
};

export { TORRENT_CREATOR_ROUTES } from './routes';
export type { TorrentCreatorRouteKey } from './routes';
export type {
  CancelTorrentJobRequest,
  CancelTorrentJobResponse,
} from './cancelJob';
export type {
  CreateTorrentJobRequest,
  CreateTorrentJobResponse,
} from './createJob';
export type { ExportTorrentRequest } from './exportTorrent';
export type {
  PickTorrentSourceRequest,
  PickTorrentSourceResponse,
} from './pickSource';
export type { QueryTorrentJobRequest } from './queryJob';
