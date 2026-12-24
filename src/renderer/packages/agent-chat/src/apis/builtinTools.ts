// info 内置工具设置 API hooks（nodeServer POST 通道）
// info 内置设置走既有 McpBuiltinListSettings / McpBuiltinUpdateSetting
// info 网页搜索源配置走既有 WebSearchGetConfig / WebSearchSaveConfig
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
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
  // info 检索硬超时（秒；1~300，缺省 60）
  timeoutSeconds?: number;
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

// info 搜索源连接测试入参
export interface WebSearchTestProviderInput {
  // info 搜索源标识
  providerId: string;
  // info 本次测试使用的 API Key
  apiKey?: string;
  // info 本次测试使用的接口地址
  baseUrl?: string;
}

// info 搜索结果样例
export interface WebSearchTestSample {
  // info 结果标题
  title: string;
  // info 结果链接
  url: string;
}

// info 搜索源连接测试结果
export interface WebSearchTestProviderResult {
  // info 是否成功
  ok: boolean;
  // info 耗时（毫秒）
  latencyMs: number;
  // info 首条结果样例
  sample?: WebSearchTestSample;
  // info 失败原因
  error?: string;
}

// info 测试单个搜索源连接（显式源、不降级）
export const useWebSearchTestProvider = () =>
  useRequest<{ data: WebSearchTestProviderResult }, WebSearchTestProviderInput>(
    {
      url: NodeIPCServerUrl.WebSearchTestProvider,
      method: 'post',
    },
    { manual: true },
  );

// info MCP server 运行状态（与主进程 McpServerRuntimeInfo 兼容子集）
export interface McpServerRuntimeState {
  // info 运行态（connected/connecting/error/disconnected 等）
  status: string;
  // info 工具数量
  toolCount?: number;
  // info 错误信息
  error?: string;
}

// info MCP server 配置摘要（与主进程 McpServerConfig 兼容子集）
export interface McpServerSummary {
  // info serverId
  id: string;
  // info 名称
  name: string;
  // info 内置标识
  builtinId?: string;
  // info 是否默认自动连接
  autoStart: boolean;
}

// info MCP 列表响应（配置 + 运行时状态）
export interface McpServerListPayload {
  // info 配置列表
  servers: McpServerSummary[];
  // info serverId → 运行时状态
  runtimes: Record<string, McpServerRuntimeState>;
}

// info 获取 MCP server 列表与真实运行态
export const useMcpServerList = () =>
  useRequest<{ data: McpServerListPayload }>(
    {
      url: NodeIPCServerUrl.McpListServers,
      method: 'post',
    },
    { manual: false },
  );

// info 启用/停用按需内置 server（如 GitHub CLI）
export const useBuiltinMcpSetEnabled = () =>
  useRequest<
    { data: McpServerRuntimeState },
    { serverId: string; enabled: boolean }
  >(
    {
      url: NodeIPCServerUrl.McpBuiltinSetEnabled,
      method: 'post',
    },
    { manual: true },
  );
