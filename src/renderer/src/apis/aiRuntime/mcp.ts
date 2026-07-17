// info MCP 管理器前端 API hooks
import { useRequest } from '../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../consts/request';
import type {
  McpListResponse,
  CreateMcpServerParams,
  UpdateMcpServerParams,
  McpServerRuntimeInfo,
  McpActionResponse,
  McpResource,
  McpResourceContent,
  McpTool,
  McpPrompt,
  McpPromptContent,
  McpServerLogEntry,
} from '../../../../main/utils/aiRuntime/mcp/types';

// info 获取 MCP 列表
export const useMcpList = () =>
  useRequest<{ data: McpListResponse }>(
    {
      url: NodeIPCServerUrl.McpListServers,
      method: 'post',
    },
    { manual: false },
  );

// info 添加 server（手动触发）
export const useMcpAddServer = () =>
  useRequest<{ data: McpActionResponse }, CreateMcpServerParams>(
    {
      url: NodeIPCServerUrl.McpAddServer,
      method: 'post',
    },
    { manual: true },
  );

// info 更新 server
export const useMcpUpdateServer = () =>
  useRequest<
    { data: McpActionResponse },
    { serverId: string; patch: UpdateMcpServerParams }
  >(
    {
      url: NodeIPCServerUrl.McpUpdateServer,
      method: 'post',
    },
    { manual: true },
  );

// info 删除 server
export const useMcpRemoveServer = () =>
  useRequest<{ data: McpActionResponse }, { serverId: string }>(
    {
      url: NodeIPCServerUrl.McpRemoveServer,
      method: 'post',
    },
    { manual: true },
  );

// info 连接 server
export const useMcpConnect = () =>
  useRequest<{ data: McpServerRuntimeInfo }, { serverId: string }>(
    {
      url: NodeIPCServerUrl.McpConnect,
      method: 'post',
    },
    { manual: true },
  );

// info 断开 server
export const useMcpDisconnect = () =>
  useRequest<{ data: McpActionResponse }, { serverId: string }>(
    {
      url: NodeIPCServerUrl.McpDisconnect,
      method: 'post',
    },
    { manual: true },
  );

// info 列出工具(从运行时缓存读)
export const useMcpListTools = () =>
  useRequest<
    { data: { tools: McpTool[] } },
    { serverId: string }
  >(
    { url: NodeIPCServerUrl.McpListTools, method: 'post' },
    { manual: true },
  );

// info 列出资源
export const useMcpListResources = () =>
  useRequest<{ data: { resources: McpResource[] } }, { serverId: string }>(
    { url: NodeIPCServerUrl.McpListResources, method: 'post' },
    { manual: true },
  );

// info 读取资源
export const useMcpReadResource = () =>
  useRequest<{ data: McpResourceContent }, { serverId: string; uri: string }>(
    { url: NodeIPCServerUrl.McpReadResource, method: 'post' },
    { manual: true },
  );

// info 列出提示模板
export const useMcpListPrompts = () =>
  useRequest<{ data: { prompts: McpPrompt[] } }, { serverId: string }>(
    { url: NodeIPCServerUrl.McpListPrompts, method: 'post' },
    { manual: true },
  );

// info 获取提示模板内容
export const useMcpGetPrompt = () =>
  useRequest<
    { data: McpPromptContent },
    { serverId: string; name: string; args?: Record<string, string> }
  >(
    { url: NodeIPCServerUrl.McpGetPrompt, method: 'post' },
    { manual: true },
  );

// info 中止工具调用
export const useMcpAbortTool = () =>
  useRequest<{ data: { ok: boolean } }, { callId: string }>(
    { url: NodeIPCServerUrl.McpAbortTool, method: 'post' },
    { manual: true },
  );

// info 获取 Server 日志
export const useMcpGetServerLogs = () =>
  useRequest<{ data: { logs: McpServerLogEntry[] } }, { serverId: string }>(
    { url: NodeIPCServerUrl.McpGetServerLogs, method: 'post' },
    { manual: true },
  );

// info 导入 MCP 配置（JSON 格式）
export const useMcpImportConfig = () =>
  useRequest<
    { data: { results: Array<{ name: string; success: boolean; error?: string; serverId?: string }> } },
    { mcpServers: Record<string, unknown> }
  >(
    {
      url: NodeIPCServerUrl.McpImportConfig,
      method: 'post',
    },
    { manual: true },
  );

// info 重启 MCP server(断开→重连→注册工具)
export const useMcpRestart = () =>
  useRequest<{ data: McpServerRuntimeInfo }, { serverId: string }>(
    {
      url: NodeIPCServerUrl.McpRestart,
      method: 'post',
    },
    { manual: true },
  );

// info npm MCP 搜索(后端使用内置 Node.js 原生 fetch,免 CORS)
export const useMcpNpmSearch = () =>
  useRequest<{ data: { packages: Array<{ name: string; description: string; version: string; npmLink: string; fullName: string; scope: string }> } }, { query: string; size?: number }>(
    {
      url: NodeIPCServerUrl.McpNpmSearch,
      method: 'post',
    },
    { manual: true },
  );

// info 获取 MCP 包描述（从 npm 注册表获取 README）
export const useMcpGetDescription = () =>
  useRequest<{ data: { description: string } }, { packageName: string }>(
    {
      url: NodeIPCServerUrl.McpGetDescription,
      method: 'post',
    },
    { manual: true },
  );

// info 上传并导入 MCP 包（.dxt/.mcpb 格式）
export const useMcpUploadPackage = () =>
  useRequest<
    { data: { success: boolean; serverId?: string; name?: string; version?: string; description?: string; error?: string } },
    { fileName: string; fileData: string }
  >(
    {
      url: NodeIPCServerUrl.McpUploadPackage,
      method: 'post',
    },
    { manual: true },
  );

// info 重新排序 MCP server
export const useMcpReorderServers = () =>
  useRequest<{ data: { ok: boolean } }, { orderedIds: string[] }>(
    {
      url: NodeIPCServerUrl.McpReorderServers,
      method: 'post',
    },
    { manual: true },
  );

// info 重试连接(内置 server 重建 transport+重新连接)
export const useMcpRetry = () =>
  useRequest<{ data: McpServerRuntimeInfo }, { serverId: string }>(
    {
      url: NodeIPCServerUrl.McpRetry,
      method: 'post',
    },
    { manual: true },
  );

// info 信任 server（stdio 安全门控确认后调用）
export const useMcpTrustServer = () =>
  useRequest<{ data: McpServerRuntimeInfo }, { serverId: string }>(
    {
      url: NodeIPCServerUrl.McpTrustServer,
      method: 'post',
    },
    { manual: true },
  );

// info 内置 server 全局设置类型(与主进程 builtinSettings 对齐)
type BuiltinMcpSettingsPatch = Record<string, unknown>;

// info 获取内置 server 全局设置
export const useMcpBuiltinSettings = () =>
  useRequest<{ data: Record<string, unknown> }>(
    {
      url: NodeIPCServerUrl.McpBuiltinListSettings,
      method: 'post',
    },
    { manual: false },
  );

// info 更新内置 server 全局设置
export const useMcpUpdateBuiltinSetting = () =>
  useRequest<{ data: Record<string, unknown> }, { patch: BuiltinMcpSettingsPatch }>(
    {
      url: NodeIPCServerUrl.McpBuiltinUpdateSetting,
      method: 'post',
    },
    { manual: true },
  );
