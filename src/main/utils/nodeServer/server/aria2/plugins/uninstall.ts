import type { LogicFuncProps } from '../../../router';
import { getDownloadPluginRegistryAsync } from '../../../../downloadPlugins/registryAccess';
import {
  createExternalPluginManager,
  resolveExternalPluginBaseDir,
  type DownloadPluginDiagnostics,
} from '../../../../downloadPlugins/external';
import { getPluginFfmpegManager } from '../../../../downloadPlugins/ffmpeg';

/** 卸载外部插件请求 */
export interface UninstallDownloadPluginRequest {
  /** 插件标识 */
  id: string;
}

/** 卸载外部插件响应 */
export interface UninstallDownloadPluginResponse {
  /** 诊断快照 */
  diagnostics: DownloadPluginDiagnostics;
}

type UninstallDownloadPluginProps = LogicFuncProps<
  UninstallDownloadPluginRequest,
  UninstallDownloadPluginResponse
>;

/**
 * 卸载外部下载插件
 * @param props 请求参数
 * @returns 卸载后的诊断快照
 */
export default async function uninstallDownloadPlugin({
  requestBody,
}: UninstallDownloadPluginProps): Promise<UninstallDownloadPluginResponse> {
  const { id } = requestBody.body;
  if (!id || typeof id !== 'string') {
    throw new Error('插件标识不能为空');
  }
  const registry = await getDownloadPluginRegistryAsync();
  const manager = createExternalPluginManager({ registry });
  manager.uninstall(id);
  void getPluginFfmpegManager(resolveExternalPluginBaseDir()).disposePlugin(id);
  return { diagnostics: manager.getDiagnostics() };
}
