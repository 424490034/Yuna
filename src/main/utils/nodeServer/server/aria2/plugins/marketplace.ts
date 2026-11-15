import { getDownloadPluginRegistryAsync } from '../../../../downloadPlugins/registryAccess';
import {
  scanDownloadPluginMarketplace,
  type DownloadPluginMarketplaceItem,
  type DownloadPluginMarketplaceWarning,
} from '../../../../downloadPlugins/marketplace';

/** 查询官方插件市场响应 */
export interface ListDownloadPluginMarketplaceResponse {
  /** 可安装官方插件 */
  items: DownloadPluginMarketplaceItem[];
  /** 扫描警告 */
  warnings: DownloadPluginMarketplaceWarning[];
}

/**
 * 查询官方插件市场
 * @returns 官方插件市场条目与警告
 */
export default async function listDownloadPluginMarketplace(): Promise<ListDownloadPluginMarketplaceResponse> {
  const registry = await getDownloadPluginRegistryAsync();
  const result = await scanDownloadPluginMarketplace({ registry });
  return { items: result.items, warnings: result.warnings };
}

export type {
  DownloadPluginMarketplaceItem,
  DownloadPluginMarketplaceWarning,
};
