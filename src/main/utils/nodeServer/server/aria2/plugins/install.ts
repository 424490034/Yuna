import type { LogicFuncProps } from '../../../router';
import { getDownloadPluginRegistryAsync } from '../../../../downloadPlugins/registryAccess';
import {
  createExternalPluginManager,
  type DownloadPluginDiagnostics,
  type DownloadPluginInstallRecord,
} from '../../../../downloadPlugins/external';
import type { DownloadPluginDescriptor } from '../../../../downloadPlugins/types';

/** 安装外部插件请求 */
export interface InstallDownloadPluginRequest {
  /** 插件来源目录、zip 或 moext 路径 */
  sourcePath: string;
}

/** 安装外部插件响应 */
export interface InstallDownloadPluginResponse {
  /** 插件描述 */
  plugin: DownloadPluginDescriptor;
  /** 安装记录 */
  record: DownloadPluginInstallRecord;
  /** 诊断快照 */
  diagnostics: DownloadPluginDiagnostics;
}

type InstallDownloadPluginProps = LogicFuncProps<
  InstallDownloadPluginRequest,
  InstallDownloadPluginResponse
>;

/**
 * 安装外部下载插件
 * @param props 请求参数
 * @returns 安装结果
 */
export default async function installDownloadPlugin({
  requestBody,
}: InstallDownloadPluginProps): Promise<InstallDownloadPluginResponse> {
  const { sourcePath } = requestBody.body;
  if (!sourcePath || typeof sourcePath !== 'string') {
    throw new Error('插件来源路径不能为空');
  }
  const registry = await getDownloadPluginRegistryAsync();
  const manager = createExternalPluginManager({ registry });
  const result = await manager.install(sourcePath);
  return {
    plugin: result.plugin,
    record: result.record,
    diagnostics: manager.getDiagnostics(),
  };
}
