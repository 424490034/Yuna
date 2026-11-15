import type { LogicFuncProps } from '../../../router';
import { executeDownloadPluginCommand } from '../../../../downloadPlugins';

/** 执行插件命令请求 */
export interface ExecuteDownloadPluginCommandRequest {
  /** 插件标识 */
  pluginId: string;
  /** 命令标识 */
  commandId: string;
  /** 命令载荷 */
  payload?: unknown;
}

/** 执行插件命令响应 */
export interface ExecuteDownloadPluginCommandResponse {
  /** 命令结果 */
  result: unknown;
}

type ExecuteDownloadPluginCommandProps = LogicFuncProps<
  ExecuteDownloadPluginCommandRequest,
  ExecuteDownloadPluginCommandResponse
>;

/**
 * 执行下载插件命令
 * @param props 请求参数
 * @returns 命令结果
 */
export default async function executeDownloadPluginCommandRoute({
  requestBody,
}: ExecuteDownloadPluginCommandProps): Promise<ExecuteDownloadPluginCommandResponse> {
  const { pluginId, commandId, payload } = requestBody.body;
  if (!pluginId || typeof pluginId !== 'string') {
    throw new Error('插件标识不能为空');
  }
  if (!commandId || typeof commandId !== 'string') {
    throw new Error('命令标识不能为空');
  }
  return {
    result: await executeDownloadPluginCommand(pluginId, commandId, payload),
  };
}
