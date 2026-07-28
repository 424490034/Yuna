// info 联网搜索配置前端 API hooks
import { useRequest } from '../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../consts/request';

// WebSearch 配置前端类型
export interface WebSearchProviderConfig {
  id: string;
  name: string;
  type: 'search' | 'fetch';
  apiKey: string;
  baseUrl: string;
  enabled: boolean;
}

export interface WebSearchStoreConfig {
  enabled: boolean;
  defaultSearchProvider: string;
  defaultFetchProvider: string;
  providers: WebSearchProviderConfig[];
}

// info 获取联网搜索配置
export const useWebSearchConfig = () =>
  useRequest<{ data: WebSearchStoreConfig }>(
    {
      url: NodeIPCServerUrl.WebSearchGetConfig,
      method: 'post',
    },
    { manual: false },
  );

// info 保存联网搜索配置
export const useWebSearchSaveConfig = () =>
  useRequest<{ data: { ok: boolean } }, WebSearchStoreConfig>(
    {
      url: NodeIPCServerUrl.WebSearchSaveConfig,
      method: 'post',
    },
    { manual: true },
  );