// info 编码 CLI 配置前端 API hooks
import { useRequest } from '../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../consts/request';

/** 编码 CLI 工具配置 */
export interface CliToolConfig {
  id: string;
  name: string;
  description: string;
  status: 'installed' | 'not-installed' | 'updating';
  version?: string;
  provider: string;
  providerId?: string;
  modelId?: string;
  enabled: boolean;
  path?: string;
  parameters?: string;
}

/** 编码 CLI 全局配置 */
export interface CodeCliStoreConfig {
  tools: CliToolConfig[];
  globalProvider: string;
}

/** 终端信息 */
export interface TerminalInfo {
  id: string;
  name: string;
}

/** 启动工具参数 */
export interface LaunchToolInput {
  toolId: string;
  executable: string;
  directory: string;
  terminal: string;
  parameters?: string;
  providerId?: string;
  modelId?: string;
}

/** 解析后的 Provider 配置 */
export interface ResolvedProviderConfig {
  apiKey: string | null;
  baseUrl: string | null;
  model: string | null;
  providerName: string;
}

/** 获取编码 CLI 配置 */
export const useCodeCliConfig = () =>
  useRequest<{ data: CodeCliStoreConfig }>(
    {
      url: NodeIPCServerUrl.CodeCliGetConfig,
      method: 'post',
    },
    { manual: false },
  );

/** 保存编码 CLI 配置 */
export const useSaveCodeCliConfig = () =>
  useRequest<{ data: { ok: boolean } }, CodeCliStoreConfig>(
    {
      url: NodeIPCServerUrl.CodeCliSaveConfig,
      method: 'post',
    },
    { manual: true },
  );

/** 安装工具 */
export const useInstallCodeCliTool = () =>
  useRequest<{ data: { ok: boolean } }, { toolId: string; version?: string }>(
    {
      url: NodeIPCServerUrl.CodeCliInstallTool,
      method: 'post',
    },
    { manual: true },
  );

/** 移除工具 */
export const useRemoveCodeCliTool = () =>
  useRequest<{ data: { ok: boolean } }, { toolId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliRemoveTool,
      method: 'post',
    },
    { manual: true },
  );

/** 获取可用终端列表 */
export const useGetAvailableTerminals = () =>
  useRequest<{ data: { terminals: TerminalInfo[] } }>(
    {
      url: NodeIPCServerUrl.CodeCliGetAvailableTerminals,
      method: 'post',
    },
    { manual: false },
  );

/** 启动 CLI 工具 */
export const useLaunchCodeCliTool = () =>
  useRequest<{ data: { success: boolean; message?: string } }, LaunchToolInput>(
    {
      url: NodeIPCServerUrl.CodeCliLaunchTool,
      method: 'post',
    },
    { manual: true },
  );

/** 解析 Provider 配置 */
export const useResolveProvider = () =>
  useRequest<{ data: ResolvedProviderConfig | null }, { providerId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliResolveProvider,
      method: 'post',
    },
    { manual: true },
  );

/** 写入 CLI 配置文件 */
export const useWriteCodeCliConfig = () =>
  useRequest<{ success: boolean; message?: string }, { toolId: string; providerId: string; modelId?: string }>(
    {
      url: NodeIPCServerUrl.CodeCliWriteConfigFiles,
      method: 'post',
    },
    { manual: true },
  );

/** 检测 CLI 工具版本 */
export const useCheckCodeCliVersion = () =>
  useRequest<{ data: { version: string | null } }, { toolId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliCheckVersion,
      method: 'post',
    },
    { manual: true },
  );