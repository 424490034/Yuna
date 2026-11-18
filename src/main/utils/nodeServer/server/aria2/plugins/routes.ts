/** 下载插件接口路由 */
export const DOWNLOAD_PLUGIN_ROUTES = {
  /** 查询插件列表 */
  list: '/aria2/plugins/list',
  /** 启用或停用插件 */
  toggle: '/aria2/plugins/toggle',
  /** 更新插件配置 */
  config: '/aria2/plugins/config',
  /** 更新插件排序 */
  order: '/aria2/plugins/order',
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
  /** 查询或更新插件权限 */
  permissions: '/aria2/plugins/permissions',
  /** 查询官方插件市场 */
  marketplace: '/aria2/plugins/marketplace',
  /** 读写远程市场源 */
  marketplaceSource: '/aria2/plugins/marketplace/source',
  /** 查询远程市场 */
  marketplaceRemote: '/aria2/plugins/marketplace/remote',
  /** 强制刷新远程市场 */
  marketplaceRemoteRefresh: '/aria2/plugins/marketplace/remote/refresh',
  /** 安装远程市场插件 */
  marketplaceRemoteInstall: '/aria2/plugins/marketplace/remote/install',
  /** 更新远程市场插件 */
  marketplaceRemoteUpdate: '/aria2/plugins/marketplace/remote/update',
} as const;

/** 下载插件路由键 */
export type DownloadPluginRouteKey =
  (typeof DOWNLOAD_PLUGIN_ROUTES)[keyof typeof DOWNLOAD_PLUGIN_ROUTES];

/** 待注册路由列表 */
export const DOWNLOAD_PLUGIN_ROUTE_PATHS: string[] = Object.values(
  DOWNLOAD_PLUGIN_ROUTES,
);
