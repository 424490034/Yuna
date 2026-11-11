// info IDE 模型发现元数据读取：按 provider 目录（providerId + 模型 id）取已发现元数据
// info 供本地/平台模型运行解析在用户未显式配置时回退发现值

import { readProviderModelCatalog } from '../../../aiHelper/ai/provider/providerModelCatalogStore';
import type { DiscoveredModelMetadata } from '../../../aiHelper/ai/provider/discoveredModelMetadataCore';

/**
 * 读取指定 provider 目录中某模型的发现元数据
 *
 * @param providerId 设置页 provider 标识（目录缓存键）
 * @param modelId 模型请求名
 * @returns 元数据；无缓存/未命中返回 undefined
 */
export function readIdeDiscoveredModelMetadata(
  providerId: string | undefined,
  modelId: string | undefined,
): DiscoveredModelMetadata | undefined {
  const providerKey = providerId?.trim();
  const modelKey = modelId?.trim();
  if (!providerKey || !modelKey) {
    return undefined;
  }
  const catalog = readProviderModelCatalog(providerKey);
  return catalog?.models.find((entry) => entry.id === modelKey)?.metadata;
}
