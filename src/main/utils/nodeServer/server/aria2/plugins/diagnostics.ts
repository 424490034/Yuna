import { getDownloadPluginRegistryAsync } from '../../../../downloadPlugins/registryAccess';
import {
  createExternalPluginManager,
  type DownloadPluginDiagnostics,
} from '../../../../downloadPlugins/external';

/** 查询插件诊断请求 */
export interface GetDownloadPluginDiagnosticsRequest {
  /** 预留筛选字段 */
  pluginId?: string;
}

/** 查询插件诊断响应 */
export type GetDownloadPluginDiagnosticsResponse = DownloadPluginDiagnostics;

/**
 * 查询下载插件诊断快照
 * @returns 诊断快照
 */
export default async function getDownloadPluginDiagnostics(): Promise<GetDownloadPluginDiagnosticsResponse> {
  const registry = await getDownloadPluginRegistryAsync();
  return createExternalPluginManager({ registry }).getDiagnostics();
}
