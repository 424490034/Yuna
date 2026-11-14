import { getDownloadPluginRegistryAsync } from '../../../../downloadPlugins/registryAccess';
import type { DownloadPluginDescriptor } from '../../../../downloadPlugins/types';

/** 查询插件列表响应 */
export interface ListDownloadPluginsResponse {
  /** 插件列表 */
  plugins: DownloadPluginDescriptor[];
}

/**
 * 查询下载插件列表
 * @returns 插件列表
 */
export default async function listDownloadPlugins(): Promise<ListDownloadPluginsResponse> {
  return { plugins: (await getDownloadPluginRegistryAsync()).list() };
}
