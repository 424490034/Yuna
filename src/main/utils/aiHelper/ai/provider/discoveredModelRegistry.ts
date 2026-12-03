// info 已发现模型元数据的内存索引：供能力解析按模型 id 命中（持久化目录读入后重建）
// info 键为模型 id；带命名空间的 id 额外按纯模型名兜底命中
// info reasoning 梯度独立索引：与元数据解耦，供思考档位消费，不改元数据核心

import type { DiscoveredModelMetadata } from './discoveredModelMetadataCore';
import type { DiscoveredReasoningLadder } from './reasoningLadderCore';

/** 模型 id → 归一化元数据 */
const metadataByModelId = new Map<string, DiscoveredModelMetadata>();

/** 模型 id → reasoning 梯度 */
const reasoningLadderByModelId = new Map<string, DiscoveredReasoningLadder>();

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

/** 写入单条 reasoning 梯度（空模型 id 忽略） */
export function registerDiscoveredReasoningLadder(
  modelId: string,
  ladder: DiscoveredReasoningLadder,
): void {
  if (!modelId) {
    return;
  }
  reasoningLadderByModelId.set(modelId, ladder);
}

/** 清空索引（重建与测试用） */
export function clearDiscoveredModelRegistry(): void {
  metadataByModelId.clear();
  reasoningLadderByModelId.clear();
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

/** 按模型 id 查询 reasoning 梯度（优先精确命中，其次 `/` 尾段纯模型名） */
export function lookupDiscoveredReasoningLadder(
  modelId: string,
): DiscoveredReasoningLadder | undefined {
  const direct = reasoningLadderByModelId.get(modelId);
  if (direct) {
    return direct;
  }
  const slashIdx = modelId.lastIndexOf('/');
  if (slashIdx >= 0) {
    return reasoningLadderByModelId.get(modelId.slice(slashIdx + 1));
  }
  return undefined;
}
