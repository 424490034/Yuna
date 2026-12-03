// info OMP Provider 模型目录合并（纯函数）：发现结果 + 历史目录 + 可选 usage/pricing
// info 复用既有发现元数据合并口径，保证未出现模型按次数保留、避免上游抖动误删

import {
  mergeDiscoveredModelMetadata,
  type DiscoveredModelMetadata,
} from '../discoveredModelMetadataCore';
import type { DiscoveredReasoningLadder } from '../reasoningLadderCore';
import type { ModelListItem } from '../listModelsTypes';
import type { OmpProviderDefinition } from './types';

// info 模型用量可选字段（provider 上报时才有）
export interface OmpModelUsage {
  // info 剩余额度
  quotaRemaining?: number;
  // info 已用请求数
  requestCount?: number;
  // info 高级请求计数
  premiumRequests?: number;
}

// info 目录内单个模型条目
export interface OmpCatalogModelEntry {
  // info 模型 id
  id: string;
  // info 展示名
  name?: string;
  // info 发现元数据（上下文/能力/单价）
  metadata?: DiscoveredModelMetadata;
  // info reasoning 梯度（本次优先，缺失沿用历史）
  reasoningLadder?: DiscoveredReasoningLadder;
  // info 用量可选字段
  usage?: OmpModelUsage;
  // info 上次在上游出现的时间戳
  lastSeenAt: number;
  // info 连续未出现次数
  missCount: number;
}

// info Provider 模型目录
export interface OmpProviderCatalog {
  // info 模型条目
  models: OmpCatalogModelEntry[];
  // info 上次刷新时间戳
  updatedAt: number;
}

// info 本次发现输入（可携带用量）
export interface OmpFreshModel extends ModelListItem {
  // info 用量可选字段
  usage?: OmpModelUsage;
}

// info 合并入参
export interface MergeOmpCatalogInput {
  // info 上次目录
  previous?: OmpProviderCatalog;
  // info 本次发现结果
  fresh: readonly OmpFreshModel[];
  // info 当前时间戳
  now: number;
  // info 连续未出现多少次后移除（缺省 2）
  maxMisses?: number;
}

// info 合并结果
export interface MergeOmpCatalogResult {
  // info 合并后的目录条目
  models: OmpCatalogModelEntry[];
  // info 被移除的模型 id
  removed: string[];
}

// info 缺省未出现容忍次数
export const DEFAULT_OMP_CATALOG_MAX_MISSES = 2;

// info 合并两段用量（本次字段优先，缺失沿用历史）
function mergeUsage(
  previous: OmpModelUsage | undefined,
  fresh: OmpModelUsage | undefined,
): OmpModelUsage | undefined {
  if (!previous && !fresh) {
    return undefined;
  }
  const usage: OmpModelUsage = {};
  const quotaRemaining = fresh?.quotaRemaining ?? previous?.quotaRemaining;
  if (quotaRemaining !== undefined) usage.quotaRemaining = quotaRemaining;
  const requestCount = fresh?.requestCount ?? previous?.requestCount;
  if (requestCount !== undefined) usage.requestCount = requestCount;
  const premiumRequests = fresh?.premiumRequests ?? previous?.premiumRequests;
  if (premiumRequests !== undefined) usage.premiumRequests = premiumRequests;
  return Object.keys(usage).length > 0 ? usage : undefined;
}

// info 合并本次发现与历史目录（唯一权威刷新点）
export function mergeOmpProviderCatalog(
  input: MergeOmpCatalogInput,
): MergeOmpCatalogResult {
  const maxMisses = input.maxMisses ?? DEFAULT_OMP_CATALOG_MAX_MISSES;
  const previousById = new Map(
    (input.previous?.models ?? []).map((entry) => [entry.id, entry]),
  );
  const freshIds = new Set<string>();
  const models: OmpCatalogModelEntry[] = [];

  for (const item of input.fresh) {
    const id = typeof item?.id === 'string' ? item.id.trim() : '';
    if (!id || freshIds.has(id)) {
      continue;
    }
    freshIds.add(id);
    const previousEntry = previousById.get(id);
    const name =
      typeof item.name === 'string' && item.name ? item.name : previousEntry?.name;
    const metadata = mergeDiscoveredModelMetadata(
      previousEntry?.metadata,
      item.metadata,
    );
    const reasoningLadder = item.reasoningLadder ?? previousEntry?.reasoningLadder;
    const usage = mergeUsage(previousEntry?.usage, item.usage);
    models.push({
      id,
      ...(name !== undefined ? { name } : {}),
      ...(metadata !== undefined ? { metadata } : {}),
      ...(reasoningLadder !== undefined ? { reasoningLadder } : {}),
      ...(usage !== undefined ? { usage } : {}),
      lastSeenAt: input.now,
      missCount: 0,
    });
  }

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

// info 从定义种子模型构建初始目录（无网络、可安全离线使用）
export function buildOmpSeedCatalog(
  definition: OmpProviderDefinition,
  now: number,
): OmpProviderCatalog {
  const models: OmpCatalogModelEntry[] = (definition.seedModels ?? []).map(
    (seed) => ({
      id: seed.id,
      ...(seed.name !== undefined ? { name: seed.name } : {}),
      lastSeenAt: now,
      missCount: 0,
    }),
  );
  return { models, updatedAt: now };
}
