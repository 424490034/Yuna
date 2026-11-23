import { getDownloadPluginRegistryAsync } from '../../../../downloadPlugins/registryAccess';
import {
  createExternalPluginRecordStore,
  resolveExternalPluginBaseDir,
} from '../../../../downloadPlugins/external';
import { pruneGrants } from '../../../../downloadPlugins/permissions';
import type { DownloadPluginOrderSettings } from '../../../../downloadPlugins/orderTypes';
import type { DownloadPluginDescriptor } from '../../../../downloadPlugins/types';

/** 查询插件列表响应 */
export interface ListDownloadPluginsResponse {
  /** 插件列表 */
  plugins: DownloadPluginDescriptor[];
  /** 插件排序设置 */
  order: DownloadPluginOrderSettings;
}

/**
 * 查询下载插件列表
 * @returns 插件列表
 */
export default async function listDownloadPlugins(): Promise<ListDownloadPluginsResponse> {
  const registry = await getDownloadPluginRegistryAsync();
  const records = createExternalPluginRecordStore(
    resolveExternalPluginBaseDir(),
  ).load().plugins;
  const plugins = registry.list().map((plugin) => {
    if (plugin.manifest.builtin) {
      return plugin;
    }
    const record = records[plugin.manifest.id];
    return {
      ...plugin,
      grants: pruneGrants(plugin.manifest, record?.grants),
    };
  });
  return { plugins, order: registry.getOrder() };
}
