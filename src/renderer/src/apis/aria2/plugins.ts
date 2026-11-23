import { useRequest } from '../../hooks/useRequest';
import { DOWNLOAD_PLUGIN_ROUTES } from '../../../../main/utils/nodeServer/server/aria2/plugins/routes';
import type {
  ExecuteDownloadPluginCommandRequest,
  ExecuteDownloadPluginCommandResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/command';
import type {
  UpdateDownloadPluginConfigRequest,
  UpdateDownloadPluginConfigResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/config';
import type {
  GetDownloadPluginDiagnosticsRequest,
  GetDownloadPluginDiagnosticsResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/diagnostics';
import type {
  InstallDownloadPluginRequest,
  InstallDownloadPluginResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/install';
import type {
  ListDownloadPluginsResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/list';
import type {
  ListDownloadPluginMarketplaceResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/marketplace';
import type {
  GetDownloadPluginLogsRequest,
  GetDownloadPluginLogsResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/logs';
import type {
  DownloadPluginPermissionAction,
  DownloadPluginPermissionsRequest,
  DownloadPluginPermissionsResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/permissions';
import type {
  ToggleDownloadPluginRequest,
  ToggleDownloadPluginResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/toggle';
import type {
  UninstallDownloadPluginRequest,
  UninstallDownloadPluginResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/uninstall';
import type {
  DownloadPluginOrderAction,
  UpdateDownloadPluginOrderRequest,
  UpdateDownloadPluginOrderResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/order';
import type {
  MarketplaceSourceRequest,
  MarketplaceSourceResponse,
  RemoteMarketplaceInstallRequest,
  RemoteMarketplaceInstallResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/remoteMarketplace';
import type {
  RemoteMarketplaceResult,
} from '../../../../main/utils/downloadPlugins/marketplaceRemote/types';
import type {
  UpdateDownloadPluginRequest,
  UpdateDownloadPluginResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/update';

export type {
  ExecuteDownloadPluginCommandRequest,
  ExecuteDownloadPluginCommandResponse,
  UpdateDownloadPluginConfigRequest,
  UpdateDownloadPluginConfigResponse,
  GetDownloadPluginDiagnosticsRequest,
  GetDownloadPluginDiagnosticsResponse,
  InstallDownloadPluginRequest,
  InstallDownloadPluginResponse,
  ListDownloadPluginsResponse,
  ListDownloadPluginMarketplaceResponse,
  GetDownloadPluginLogsRequest,
  GetDownloadPluginLogsResponse,
  DownloadPluginPermissionsRequest,
  DownloadPluginPermissionsResponse,
  DownloadPluginPermissionAction,
  MarketplaceSourceRequest,
  MarketplaceSourceResponse,
  RemoteMarketplaceInstallRequest,
  RemoteMarketplaceInstallResponse,
  RemoteMarketplaceResult,
  ToggleDownloadPluginRequest,
  ToggleDownloadPluginResponse,
  UninstallDownloadPluginRequest,
  UninstallDownloadPluginResponse,
  UpdateDownloadPluginRequest,
  UpdateDownloadPluginResponse,
  DownloadPluginOrderAction,
  UpdateDownloadPluginOrderRequest,
  UpdateDownloadPluginOrderResponse,
};

/** 查询插件列表 */
export const useDownloadPluginsList = () =>
  useRequest<ListDownloadPluginsResponse, null>({
    url: DOWNLOAD_PLUGIN_ROUTES.list,
    method: 'post',
    data: null,
  });

/** 查询官方插件市场 */
export const useDownloadPluginMarketplace = () =>
  useRequest<ListDownloadPluginMarketplaceResponse, null>({
    url: DOWNLOAD_PLUGIN_ROUTES.marketplace,
    method: 'post',
    data: null,
  });

/** 读取远程市场源 */
export const useDownloadPluginMarketplaceSource = () =>
  useRequest<MarketplaceSourceResponse, null>({
    url: DOWNLOAD_PLUGIN_ROUTES.marketplaceSource,
    method: 'post',
    data: null,
  });

/** 保存远程市场源 */
export const useSaveDownloadPluginMarketplaceSource = () =>
  useRequest<MarketplaceSourceResponse, MarketplaceSourceRequest>(
    {
      url: DOWNLOAD_PLUGIN_ROUTES.marketplaceSource,
      method: 'post',
      data: { url: '', channel: 'stable' },
    },
    { manual: true },
  );

/** 查询远程市场 */
export const useDownloadPluginRemoteMarketplace = () =>
  useRequest<RemoteMarketplaceResult, null>({
    url: DOWNLOAD_PLUGIN_ROUTES.marketplaceRemote,
    method: 'post',
    data: null,
  });

/** 强制刷新远程市场 */
export const useRefreshDownloadPluginRemoteMarketplace = () =>
  useRequest<RemoteMarketplaceResult, null>(
    {
      url: DOWNLOAD_PLUGIN_ROUTES.marketplaceRemoteRefresh,
      method: 'post',
      data: null,
    },
    { manual: true },
  );

/** 安装远程市场插件 */
export const useInstallDownloadPluginRemote = () =>
  useRequest<RemoteMarketplaceInstallResponse, RemoteMarketplaceInstallRequest>(
    {
      url: DOWNLOAD_PLUGIN_ROUTES.marketplaceRemoteInstall,
      method: 'post',
      data: { id: '' },
    },
    { manual: true },
  );

/** 更新远程市场插件 */
export const useUpdateDownloadPluginRemote = () =>
  useRequest<RemoteMarketplaceInstallResponse, RemoteMarketplaceInstallRequest>(
    {
      url: DOWNLOAD_PLUGIN_ROUTES.marketplaceRemoteUpdate,
      method: 'post',
      data: { id: '' },
    },
    { manual: true },
  );

/** 启用或停用插件 */
export const useToggleDownloadPlugin = () =>
  useRequest<ToggleDownloadPluginResponse, ToggleDownloadPluginRequest>(
    {
      url: DOWNLOAD_PLUGIN_ROUTES.toggle,
      method: 'post',
      data: { id: '', enabled: true },
    },
    { manual: true },
  );

/** 更新插件配置 */
export const useUpdateDownloadPluginConfig = () =>
  useRequest<
    UpdateDownloadPluginConfigResponse,
    UpdateDownloadPluginConfigRequest
  >(
    {
      url: DOWNLOAD_PLUGIN_ROUTES.config,
      method: 'post',
      data: { id: '', patch: {} },
    },
    { manual: true },
  );

/** 更新插件排序 */
export const useUpdateDownloadPluginOrder = () =>
  useRequest<
    UpdateDownloadPluginOrderResponse,
    UpdateDownloadPluginOrderRequest
  >(
    {
      url: DOWNLOAD_PLUGIN_ROUTES.order,
      method: 'post',
      data: { action: 'reset' },
    },
    { manual: true },
  );

/** 保存按钩子的插件排序 */
export const useSetDownloadPluginHookRank = () =>
  useRequest<
    UpdateDownloadPluginOrderResponse,
    UpdateDownloadPluginOrderRequest
  >(
    {
      url: DOWNLOAD_PLUGIN_ROUTES.order,
      method: 'post',
      data: { action: 'set-hook', hook: 'beforeCreate', hookOrder: [] },
    },
    { manual: true },
  );

/** 查询插件日志 */
export const useDownloadPluginLogs = (id: string, limit = 100) =>
  useRequest<GetDownloadPluginLogsResponse, GetDownloadPluginLogsRequest>({
    url: DOWNLOAD_PLUGIN_ROUTES.logs,
    method: 'post',
    data: { id, limit },
  });

/** 查询插件权限 */
export const useDownloadPluginPermissions = () =>
  useRequest<DownloadPluginPermissionsResponse, DownloadPluginPermissionsRequest>(
    {
      url: DOWNLOAD_PLUGIN_ROUTES.permissions,
      method: 'post',
      data: { id: '', action: 'get' },
    },
    { manual: true },
  );

/** 更新插件权限 */
export const useUpdateDownloadPluginPermissions = () =>
  useRequest<DownloadPluginPermissionsResponse, DownloadPluginPermissionsRequest>(
    {
      url: DOWNLOAD_PLUGIN_ROUTES.permissions,
      method: 'post',
      data: { id: '', action: 'update', grants: {} },
    },
    { manual: true },
  );

/** 安装外部插件 */
export const useInstallDownloadPlugin = () =>
  useRequest<InstallDownloadPluginResponse, InstallDownloadPluginRequest>(
    {
      url: DOWNLOAD_PLUGIN_ROUTES.install,
      method: 'post',
      data: { sourcePath: '' },
    },
    { manual: true },
  );

/** 更新外部插件 */
export const useUpdateDownloadPlugin = () =>
  useRequest<UpdateDownloadPluginResponse, UpdateDownloadPluginRequest>(
    {
      url: DOWNLOAD_PLUGIN_ROUTES.update,
      method: 'post',
      data: { id: '', sourcePath: '' },
    },
    { manual: true },
  );

/** 卸载外部插件 */
export const useUninstallDownloadPlugin = () =>
  useRequest<UninstallDownloadPluginResponse, UninstallDownloadPluginRequest>(
    {
      url: DOWNLOAD_PLUGIN_ROUTES.uninstall,
      method: 'post',
      data: { id: '' },
    },
    { manual: true },
  );

/** 查询插件诊断 */
export const useDownloadPluginDiagnostics = () =>
  useRequest<
    GetDownloadPluginDiagnosticsResponse,
    GetDownloadPluginDiagnosticsRequest
  >({
    url: DOWNLOAD_PLUGIN_ROUTES.diagnostics,
    method: 'post',
    data: {},
  });

/** 执行插件命令 */
export const useExecuteDownloadPluginCommand = () =>
  useRequest<
    ExecuteDownloadPluginCommandResponse,
    ExecuteDownloadPluginCommandRequest
  >(
    {
      url: DOWNLOAD_PLUGIN_ROUTES.command,
      method: 'post',
      data: { pluginId: '', commandId: '', payload: null },
    },
    { manual: true },
  );
