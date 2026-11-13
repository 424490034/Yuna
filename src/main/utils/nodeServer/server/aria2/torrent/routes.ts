/** 创建种子接口路由 */
export const TORRENT_CREATOR_ROUTES = {
  /** 选择来源文件或目录 */
  pickSource: '/aria2/torrent/pick-source',
  /** 创建种子作业 */
  create: '/aria2/torrent/create',
  /** 查询作业状态 */
  query: '/aria2/torrent/query',
  /** 取消作业 */
  cancel: '/aria2/torrent/cancel',
  /** 导出种子文件 */
  export: '/aria2/torrent/export',
} as const;

/** 创建种子接口路由键 */
export type TorrentCreatorRouteKey =
  (typeof TORRENT_CREATOR_ROUTES)[keyof typeof TORRENT_CREATOR_ROUTES];
