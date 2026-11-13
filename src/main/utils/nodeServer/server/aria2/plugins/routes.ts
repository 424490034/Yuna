/** 下载插件接口路由 */
export const DOWNLOAD_PLUGIN_ROUTES = {
  /** 查询插件列表 */
  list: '/aria2/plugins/list',
  /** 启用或停用插件 */
  toggle: '/aria2/plugins/toggle',
  /** 更新插件配置 */
  config: '/aria2/plugins/config',
  /** 查询插件日志 */
  logs: '/aria2/plugins/logs',
} as const;

/** 下载插件路由键 */
export type DownloadPluginRouteKey =
  (typeof DOWNLOAD_PLUGIN_ROUTES)[keyof typeof DOWNLOAD_PLUGIN_ROUTES];

/** 待注册路由列表 */
export const DOWNLOAD_PLUGIN_ROUTE_PATHS: string[] = Object.values(
  DOWNLOAD_PLUGIN_ROUTES,
);
