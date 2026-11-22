import executeDownloadPluginCommand from './command';
import getDownloadPluginDiagnostics from './diagnostics';
import getDownloadPluginLogs from './logs';
import installDownloadPlugin from './install';
import listDownloadPlugins from './list';
import listDownloadPluginMarketplace from './marketplace';
import updateDownloadPluginOrder from './order';
import manageDownloadPluginPermissions from './permissions';
import updateOrReadMarketplaceSource, {
  installRemoteMarketplacePlugin,
  listRemoteMarketplace,
  refreshRemoteMarketplace,
  updateRemoteMarketplacePlugin,
} from './remoteMarketplace';
import { DOWNLOAD_PLUGIN_ROUTES } from './routes';
import toggleDownloadPlugin from './toggle';
import uninstallDownloadPlugin from './uninstall';
import updateDownloadPlugin from './update';
import updateDownloadPluginConfig from './config';

/**
 * 下载插件路由处理器
 * 需在 nodeServer/consts/router.ts 与 nodeServer/router/aria2/index.ts 注册后生效
 */
export const downloadPluginsRouter = {
  [DOWNLOAD_PLUGIN_ROUTES.list]: listDownloadPlugins,
  [DOWNLOAD_PLUGIN_ROUTES.toggle]: toggleDownloadPlugin,
  [DOWNLOAD_PLUGIN_ROUTES.config]: updateDownloadPluginConfig,
  [DOWNLOAD_PLUGIN_ROUTES.order]: updateDownloadPluginOrder,
  [DOWNLOAD_PLUGIN_ROUTES.logs]: getDownloadPluginLogs,
  [DOWNLOAD_PLUGIN_ROUTES.install]: installDownloadPlugin,
  [DOWNLOAD_PLUGIN_ROUTES.update]: updateDownloadPlugin,
  [DOWNLOAD_PLUGIN_ROUTES.uninstall]: uninstallDownloadPlugin,
  [DOWNLOAD_PLUGIN_ROUTES.diagnostics]: getDownloadPluginDiagnostics,
  [DOWNLOAD_PLUGIN_ROUTES.command]: executeDownloadPluginCommand,
  [DOWNLOAD_PLUGIN_ROUTES.permissions]: manageDownloadPluginPermissions,
  [DOWNLOAD_PLUGIN_ROUTES.marketplace]: listDownloadPluginMarketplace,
  [DOWNLOAD_PLUGIN_ROUTES.marketplaceSource]: updateOrReadMarketplaceSource,
  [DOWNLOAD_PLUGIN_ROUTES.marketplaceRemote]: listRemoteMarketplace,
  [DOWNLOAD_PLUGIN_ROUTES.marketplaceRemoteRefresh]:
    refreshRemoteMarketplace,
  [DOWNLOAD_PLUGIN_ROUTES.marketplaceRemoteInstall]:
    installRemoteMarketplacePlugin,
  [DOWNLOAD_PLUGIN_ROUTES.marketplaceRemoteUpdate]:
    updateRemoteMarketplacePlugin,
};

export {
  DOWNLOAD_PLUGIN_ROUTES,
  DOWNLOAD_PLUGIN_ROUTE_PATHS,
} from './routes';
export type { DownloadPluginRouteKey } from './routes';
export type {
  ExecuteDownloadPluginCommandRequest,
  ExecuteDownloadPluginCommandResponse,
} from './command';
export type {
  UpdateDownloadPluginConfigRequest,
  UpdateDownloadPluginConfigResponse,
} from './config';
export type {
  GetDownloadPluginDiagnosticsRequest,
  GetDownloadPluginDiagnosticsResponse,
} from './diagnostics';
export type {
  InstallDownloadPluginRequest,
  InstallDownloadPluginResponse,
} from './install';
export type { ListDownloadPluginsResponse } from './list';
export type {
  DownloadPluginOrderAction,
  UpdateDownloadPluginOrderRequest,
  UpdateDownloadPluginOrderResponse,
} from './order';
export type {
  ListDownloadPluginMarketplaceResponse,
  DownloadPluginMarketplaceItem,
  DownloadPluginMarketplaceWarning,
} from './marketplace';
export type {
  MarketplaceSourceRequest,
  MarketplaceSourceResponse,
  RemoteMarketplaceInstallRequest,
  RemoteMarketplaceInstallResponse,
} from './remoteMarketplace';
export type {
  GetDownloadPluginLogsRequest,
  GetDownloadPluginLogsResponse,
} from './logs';
export type {
  DownloadPluginPermissionAction,
  DownloadPluginPermissionsRequest,
  DownloadPluginPermissionsResponse,
} from './permissions';
export type {
  ToggleDownloadPluginRequest,
  ToggleDownloadPluginResponse,
} from './toggle';
export type {
  UninstallDownloadPluginRequest,
  UninstallDownloadPluginResponse,
} from './uninstall';
export type {
  UpdateDownloadPluginRequest,
  UpdateDownloadPluginResponse,
} from './update';
