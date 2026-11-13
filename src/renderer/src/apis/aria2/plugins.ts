import { useRequest } from '../../hooks/useRequest';
import { DOWNLOAD_PLUGIN_ROUTES } from '../../../../main/utils/nodeServer/server/aria2/plugins/routes';
import type {
  UpdateDownloadPluginConfigRequest,
  UpdateDownloadPluginConfigResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/config';
import type {
  ListDownloadPluginsResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/list';
import type {
  GetDownloadPluginLogsRequest,
  GetDownloadPluginLogsResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/logs';
import type {
  ToggleDownloadPluginRequest,
  ToggleDownloadPluginResponse,
} from '../../../../main/utils/nodeServer/server/aria2/plugins/toggle';

export type {
  UpdateDownloadPluginConfigRequest,
  UpdateDownloadPluginConfigResponse,
  ListDownloadPluginsResponse,
  GetDownloadPluginLogsRequest,
  GetDownloadPluginLogsResponse,
  ToggleDownloadPluginRequest,
  ToggleDownloadPluginResponse,
};

/** 查询插件列表 */
export const useDownloadPluginsList = () =>
  useRequest<ListDownloadPluginsResponse, null>({
    url: DOWNLOAD_PLUGIN_ROUTES.list,
    method: 'post',
    data: null,
  });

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

/** 查询插件日志 */
export const useDownloadPluginLogs = (id: string, limit = 100) =>
  useRequest<GetDownloadPluginLogsResponse, GetDownloadPluginLogsRequest>({
    url: DOWNLOAD_PLUGIN_ROUTES.logs,
    method: 'post',
    data: { id, limit },
  });
