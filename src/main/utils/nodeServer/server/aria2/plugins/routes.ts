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
  /** 安装外部插件 */
  install: '/aria2/plugins/install',
  /** 更新外部插件 */
  update: '/aria2/plugins/update',
  /** 卸载外部插件 */
  uninstall: '/aria2/plugins/uninstall',
  /** 查询插件诊断 */
  diagnostics: '/aria2/plugins/diagnostics',
  /** 执行插件命令 */
  command: '/aria2/plugins/command',
  /** 查询官方插件市场 */
  marketplace: '/aria2/plugins/marketplace',
} as const;

/** 下载插件路由键 */
export type DownloadPluginRouteKey =
  (typeof DOWNLOAD_PLUGIN_ROUTES)[keyof typeof DOWNLOAD_PLUGIN_ROUTES];

/** 待注册路由列表 */
export const DOWNLOAD_PLUGIN_ROUTE_PATHS: string[] = Object.values(
  DOWNLOAD_PLUGIN_ROUTES,
);
