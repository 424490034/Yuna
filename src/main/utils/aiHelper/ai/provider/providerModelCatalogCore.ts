// info Provider 模型目录权威缓存核心（合并 / drop-list 保留 / 形状校验，纯函数无 IO）

import type { ModelListItem } from './listModels';
import {
  mergeDiscoveredModelMetadata,
  normalizeDiscoveredModelMetadata,
  type DiscoveredModelMetadata,
} from './discoveredModelMetadataCore';

/** 目录内单个模型条目 */
export interface CatalogModelEntry {
  /** 模型 id */
  id: string;
  /** 显示名（可选） */
  name?: string;
  /** 发现到的元数据（可选；旧缓存无此字段照常工作） */
  metadata?: DiscoveredModelMetadata;
  /** 上次在上游列表中出现的时间戳 */
  lastSeenAt: number;
  /** 连续未在上游列表出现的次数（出现即清零） */
  missCount: number;
}

/** 单个 provider 的权威模型目录 */
export interface ProviderModelCatalog {
  /** 模型条目 */
  models: CatalogModelEntry[];
  /** 上次权威刷新成功时间戳 */
  updatedAt: number;
}

/** 合并入参 */
export interface MergeCatalogInput {
  /** 上次权威目录（无缓存传 undefined） */
  previous?: ProviderModelCatalog;
  /** 本次拉取到的模型列表 */
  fresh: ModelListItem[];
  /** 当前时间戳 */
  now: number;
  /** 连续未出现多少次后移除（缺省 2） */
  maxMisses?: number;
}

/** 合并结果 */
export interface MergeCatalogResult {
  /** 合并后的目录条目（先本次返回，后保留的历史模型） */
  models: CatalogModelEntry[];
  /** 本次被移除的模型 id（连续未出现超限） */
  removed: string[];
}

/** 缺省 drop-list 容忍次数：连续 2 次未出现才移除，防上游列表抖动误删已选模型 */
export const DEFAULT_CATALOG_MAX_MISSES = 2;

/** 校验单个条目形状（非法返回 undefined） */
function normalizeEntry(value: unknown): CatalogModelEntry | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.id) {
    return undefined;
  }
  if (typeof record.lastSeenAt !== 'number' || typeof record.missCount !== 'number') {
    return undefined;
  }
  const metadata = normalizeDiscoveredModelMetadata(record.metadata);
  return {
    id: record.id,
    ...(typeof record.name === 'string' && record.name ? { name: record.name } : {}),
    ...(metadata !== undefined ? { metadata } : {}),
    lastSeenAt: record.lastSeenAt,
    missCount: record.missCount,
  };
}

/** 校验持久化目录形状（磁盘数据可能残缺；非法整体返回 undefined） */
export function normalizeCatalog(value: unknown): ProviderModelCatalog | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.updatedAt !== 'number' || !Array.isArray(record.models)) {
    return undefined;
  }
  const models = record.models
    .map(normalizeEntry)
    .filter((entry): entry is CatalogModelEntry => entry !== undefined);
  return { models, updatedAt: record.updatedAt };
}

/**
 * 合并本次拉取结果与上次权威目录（唯一权威刷新点）
 *
 * 口径：
 * - 本次返回的模型：并入并清零未出现计数，名称以本次为准（缺省沿用旧名）；
 * - 新增模型：直接并入；
 * - 已存在但本次未返回：保留并累加未出现计数（lastSeenAt 不变），
 *   连续 maxMisses 次未出现才移除，记入 removed。
 */
export function mergeProviderModelCatalog(input: MergeCatalogInput): MergeCatalogResult {
  const maxMisses = input.maxMisses ?? DEFAULT_CATALOG_MAX_MISSES;
  const previousById = new Map(
    (input.previous?.models ?? []).map((entry) => [entry.id, entry]),
  );
  // 本次已出现的模型：按 fresh 顺序并入，同 id 去重
  const freshIds = new Set<string>();
  const models: CatalogModelEntry[] = [];
  for (const item of input.fresh) {
    if (typeof item?.id !== 'string' || !item.id.trim() || freshIds.has(item.id)) {
      continue;
    }
    freshIds.add(item.id);
    const previousEntry = previousById.get(item.id);
    const name =
      typeof item.name === 'string' && item.name
        ? item.name
        : previousEntry?.name;
    // info 元数据逐字段合并：本次提供优先，本次缺省沿用上次缓存
    const metadata = mergeDiscoveredModelMetadata(previousEntry?.metadata, item.metadata);
    models.push({
      id: item.id,
      ...(name !== undefined ? { name } : {}),
      ...(metadata !== undefined ? { metadata } : {}),
      lastSeenAt: input.now,
      missCount: 0,
    });
  }
  // 未出现的旧模型：累加计数，超限移除
  const removed: string[] = [];
  for (const entry of input.previous?.models ?? []) {
    if (freshIds.has(entry.id)) {
      continue;
    }
    const missCount = entry.missCount + 1;
    if (missCount >= maxMisses) {
      removed.push(entry.id);
      continue;
    }
    models.push({ ...entry, missCount });
  }
  return { models, removed };
}
