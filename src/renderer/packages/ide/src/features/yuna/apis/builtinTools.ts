// info 内置工具设置 API hooks（nodeServer POST 通道）
// info 内置设置走既有 McpBuiltinListSettings / McpBuiltinUpdateSetting
// info 网页搜索源配置走既有 WebSearchGetConfig / WebSearchSaveConfig
import { useRequest } from '../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../consts/request';
import type { BuiltinSettingsPayload } from '../components/settings/tools/builtinTools.types';

// info 网页搜索 provider 配置（对应主进程 WebSearchStoreConfig）
export interface WebSearchProviderConfig {
  // info 提供商 id（jina/tavily/exa/deepseek 等）
  id: string;
  // info 展示名
  name: string;
  // info 类型（搜索/抓取）
  type: 'search' | 'fetch';
  // info API Key
  apiKey: string;
  // info 接口地址
  baseUrl: string;
  // info 是否启用
  enabled: boolean;
}

// info 网页搜索配置（对应主进程 WebSearchStoreConfig）
export interface WebSearchStoreConfig {
  // info 是否启用联网搜索
  enabled: boolean;
  // info 默认搜索提供商 id
  defaultSearchProvider: string;
  // info 默认抓取提供商 id
  defaultFetchProvider: string;
  // info 各提供商配置
  providers: WebSearchProviderConfig[];
}

// info 获取内置 server 全局设置（挂载即拉取）
export const useBuiltinMcpSettings = () =>
  useRequest<{ data: BuiltinSettingsPayload }>(
    {
      url: NodeIPCServerUrl.McpBuiltinListSettings,
      method: 'post',
    },
    { manual: false },
  );

// info 更新内置 server 全局设置（部分 patch）
export const useUpdateBuiltinMcpSettings = () =>
  useRequest<{ data: BuiltinSettingsPayload }, { patch: Record<string, unknown> }>(
    {
      url: NodeIPCServerUrl.McpBuiltinUpdateSetting,
      method: 'post',
    },
    { manual: true },
  );

// info 获取网页搜索配置（挂载即拉取）
export const useWebSearchConfigQuery = () =>
  useRequest<{ data: WebSearchStoreConfig }>(
    {
      url: NodeIPCServerUrl.WebSearchGetConfig,
      method: 'post',
    },
    { manual: false },
  );

// info 保存网页搜索配置（整份提交）
export const useWebSearchConfigSave = () =>
  useRequest<{ data: { ok: boolean } }, WebSearchStoreConfig>(
    {
      url: NodeIPCServerUrl.WebSearchSaveConfig,
      method: 'post',
    },
    { manual: true },
  );
