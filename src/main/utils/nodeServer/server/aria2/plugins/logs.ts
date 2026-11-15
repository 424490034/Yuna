import type { LogicFuncProps } from '../../../router';
import { getDownloadPluginRegistryAsync } from '../../../../downloadPlugins/registryAccess';
import type { DownloadPluginLogEntry } from '../../../../downloadPlugins/types';

/** 查询插件日志请求 */
export interface GetDownloadPluginLogsRequest {
  /** 插件标识 */
  id: string;
  /** 返回条数上限 */
  limit?: number;
}

/** 查询插件日志响应 */
export interface GetDownloadPluginLogsResponse {
  /** 日志列表 */
  logs: DownloadPluginLogEntry[];
}

type GetDownloadPluginLogsProps = LogicFuncProps<
  GetDownloadPluginLogsRequest,
  GetDownloadPluginLogsResponse
>;

/**
 * 查询下载插件日志
 * @param props 请求参数
 * @returns 日志列表
 */
export default async function getDownloadPluginLogs({
  requestBody,
}: GetDownloadPluginLogsProps): Promise<GetDownloadPluginLogsResponse> {
  const { id, limit } = requestBody.body;
  if (!id) {
    throw new Error('插件标识不能为空');
  }
  return {
    logs: (await getDownloadPluginRegistryAsync()).getLogs(
      id,
      typeof limit === 'number' ? limit : 100,
    ),
  };
}
