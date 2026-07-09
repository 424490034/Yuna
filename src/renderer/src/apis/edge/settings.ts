import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type {
  EdgeElectronSettingsDTO,
  EdgeElectronSettingsQueryRequest,
  EdgeElectronSettingsResetRequest,
  EdgeElectronSettingsUpdateRequest,
  EdgeSearchSuggestRequest,
  EdgeSearchSuggestResponse,
} from '../../../../main/utils/nodeServer/types/edge/settings';

export type {
  EdgeElectronSettingsDTO,
  EdgeElectronSettingsQueryRequest,
  EdgeElectronSettingsResetRequest,
  EdgeElectronSettingsUpdateRequest,
  EdgeSearchProvider,
  EdgeSearchSuggestRequest,
  EdgeSearchSuggestResponse,
} from '../../../../main/utils/nodeServer/types/edge/settings';

// info 查询Edge Electron设置
export const useEdgeElectronSettingsQuery = () =>
  useRequest<{ data: EdgeElectronSettingsDTO }, EdgeElectronSettingsQueryRequest>(
    {
      url: NodeIPCServerUrl.EdgeElectronSettingsQuery,
      method: 'post',
      data: {},
    },
    {
      manual: true,
    },
  );

// info 更新Edge Electron设置
export const useEdgeElectronSettingsUpdate = () =>
  useRequest<{ data: EdgeElectronSettingsDTO }, EdgeElectronSettingsUpdateRequest>(
    {
      url: NodeIPCServerUrl.EdgeElectronSettingsUpdate,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 重置Edge Electron设置
export const useEdgeElectronSettingsReset = () =>
  useRequest<{ data: EdgeElectronSettingsDTO }, EdgeElectronSettingsResetRequest>(
    {
      url: NodeIPCServerUrl.EdgeElectronSettingsReset,
      method: 'post',
      data: {},
    },
    {
      manual: true,
    },
  );

// info 查询Edge搜索建议
export const useEdgeSearchSuggest = () =>
  useRequest<{ data: EdgeSearchSuggestResponse }, EdgeSearchSuggestRequest>(
    {
      url: NodeIPCServerUrl.EdgeSearchSuggest,
      method: 'post',
    },
    {
      manual: true,
    },
  );
