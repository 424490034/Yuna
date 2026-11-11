// info 已发现模型元数据的内存索引：供能力解析按模型 id 命中（持久化目录读入后重建）
// info 键为模型 id；带命名空间的 id 额外按纯模型名兜底命中

import type { DiscoveredModelMetadata } from './discoveredModelMetadataCore';

/** 模型 id → 归一化元数据 */
const metadataByModelId = new Map<string, DiscoveredModelMetadata>();

/** 写入单条模型元数据（空元数据忽略） */
export function registerDiscoveredModelMetadata(
  modelId: string,
  metadata: DiscoveredModelMetadata,
): void {
  if (!modelId || Object.keys(metadata).length === 0) {
    return;
  }
  metadataByModelId.set(modelId, metadata);
}

/** 清空元数据索引（重建与测试用） */
export function clearDiscoveredModelRegistry(): void {
  metadataByModelId.clear();
}

/** 按模型 id 查询元数据（优先精确命中，其次 `/` 尾段纯模型名） */
export function lookupDiscoveredModelMetadata(
  modelId: string,
): DiscoveredModelMetadata | undefined {
  const direct = metadataByModelId.get(modelId);
  if (direct) {
    return direct;
  }
  const slashIdx = modelId.lastIndexOf('/');
  if (slashIdx >= 0) {
    return metadataByModelId.get(modelId.slice(slashIdx + 1));
  }
  return undefined;
}
