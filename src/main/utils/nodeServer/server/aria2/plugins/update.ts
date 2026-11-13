import type { LogicFuncProps } from '../../../router';
import { getDownloadPluginRegistryAsync } from '../../../../downloadPlugins/registryAccess';
import {
  createExternalPluginManager,
  type DownloadPluginDiagnostics,
  type DownloadPluginInstallRecord,
} from '../../../../downloadPlugins/external';
import type { DownloadPluginDescriptor } from '../../../../downloadPlugins/types';

/** 更新外部插件请求 */
export interface UpdateDownloadPluginRequest {
  /** 插件标识 */
  id: string;
  /** 插件来源目录或 zip 路径 */
  sourcePath: string;
}

/** 更新外部插件响应 */
export interface UpdateDownloadPluginResponse {
  /** 插件描述 */
  plugin: DownloadPluginDescriptor;
  /** 安装记录 */
  record: DownloadPluginInstallRecord;
  /** 诊断快照 */
  diagnostics: DownloadPluginDiagnostics;
}

type UpdateDownloadPluginProps = LogicFuncProps<
  UpdateDownloadPluginRequest,
  UpdateDownloadPluginResponse
>;

/**
 * 更新外部下载插件
 * @param props 请求参数
 * @returns 更新结果
 */
export default async function updateDownloadPlugin({
  requestBody,
}: UpdateDownloadPluginProps): Promise<UpdateDownloadPluginResponse> {
  const { id, sourcePath } = requestBody.body;
  if (!id || typeof id !== 'string') {
    throw new Error('插件标识不能为空');
  }
  if (!sourcePath || typeof sourcePath !== 'string') {
    throw new Error('插件来源路径不能为空');
  }
  const registry = await getDownloadPluginRegistryAsync();
  const manager = createExternalPluginManager({ registry });
  const result = await manager.update(id, sourcePath);
  return {
    plugin: result.plugin,
    record: result.record,
    diagnostics: manager.getDiagnostics(),
  };
}
