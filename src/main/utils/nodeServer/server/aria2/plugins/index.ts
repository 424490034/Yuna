import getDownloadPluginLogs from './logs';
import listDownloadPlugins from './list';
import { DOWNLOAD_PLUGIN_ROUTES } from './routes';
import toggleDownloadPlugin from './toggle';
import updateDownloadPluginConfig from './config';

/**
 * 下载插件路由处理器
 * 需在 nodeServer/consts/router.ts 与 nodeServer/router/aria2/index.ts 注册后生效
 */
export const downloadPluginsRouter = {
  [DOWNLOAD_PLUGIN_ROUTES.list]: listDownloadPlugins,
  [DOWNLOAD_PLUGIN_ROUTES.toggle]: toggleDownloadPlugin,
  [DOWNLOAD_PLUGIN_ROUTES.config]: updateDownloadPluginConfig,
  [DOWNLOAD_PLUGIN_ROUTES.logs]: getDownloadPluginLogs,
};

export {
  DOWNLOAD_PLUGIN_ROUTES,
  DOWNLOAD_PLUGIN_ROUTE_PATHS,
} from './routes';
export type { DownloadPluginRouteKey } from './routes';
export type {
  UpdateDownloadPluginConfigRequest,
  UpdateDownloadPluginConfigResponse,
} from './config';
export type { ListDownloadPluginsResponse } from './list';
export type {
  GetDownloadPluginLogsRequest,
  GetDownloadPluginLogsResponse,
} from './logs';
export type {
  ToggleDownloadPluginRequest,
  ToggleDownloadPluginResponse,
} from './toggle';
