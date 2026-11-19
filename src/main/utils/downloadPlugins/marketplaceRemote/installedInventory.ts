import type { DownloadPluginRegistry } from '../registryTypes';
import type { ExternalPluginRecordStore } from '../external/recordStore';
import type { MarketplaceInstalledForScan } from './types';

/**
 * 汇总已安装的外部与内置插件
 * 内置插件仅用于客户端只读更新扫描，不参与自动安装。
 * @param registry 插件注册表
 * @param recordStore 外部插件安装记录
 * @returns 待扫描插件列表
 */
export const collectInstalledForScan = (
  registry: DownloadPluginRegistry,
  recordStore: ExternalPluginRecordStore,
): MarketplaceInstalledForScan[] => {
  const installed: MarketplaceInstalledForScan[] = [];
  Object.values(recordStore.load().plugins).forEach((record) => {
    installed.push({
      id: record.id,
      version: record.version,
      sourceType: record.sourceType,
      origin: 'external',
      ...(record.signatureKeyId
        ? { signerKeyId: record.signatureKeyId }
        : {}),
    });
  });
  registry.list().forEach((descriptor) => {
    if (!descriptor.manifest.builtin) {
      return;
    }
    installed.push({
      id: descriptor.manifest.id,
      version: descriptor.manifest.version,
      sourceType: 'builtin',
      origin: 'builtin',
    });
  });
  return installed;
};
