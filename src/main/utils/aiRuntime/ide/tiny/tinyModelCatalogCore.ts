/**
 * Tiny 模型目录核心：条目查询、兼容版本选择与结合本地管理器的安装/升级计划。
 */

import { createTinyModelPlan, TINY_MODEL_MANAGER_NETWORK_ENABLED } from './tinyModelManagerCore';
import type {
  TinyModelCatalog,
  TinyModelCatalogEntry,
  TinyModelCatalogPlan,
  TinyModelCatalogPlanOptions,
  TinyModelCatalogQueryOptions,
  TinyModelCatalogSelection,
} from './tinyModelCatalogTypes';
import {
  compareTinyModelVersions,
  isTinyModelCatalogEntryCompatible,
} from './tinyModelCatalogVersionCore';

export {
  MAX_TINY_MODEL_CATALOG_ENTRIES,
  MAX_TINY_MODEL_CATALOG_TEXT,
  TINY_MODEL_CATALOG_SCHEMA_VERSION,
  TinyModelCatalogError,
} from './tinyModelCatalogTypes';
export { compareTinyModelVersions } from './tinyModelCatalogVersionCore';
export type * from './tinyModelCatalogTypes';

/**
 * 按模型键与版本精确查找目录条目。
 * @param catalog 目录根
 * @param modelKey 模型键
 * @param version 模型版本
 * @returns 命中条目或 null
 */
export function findTinyModelCatalogEntry(
  catalog: TinyModelCatalog,
  modelKey: string,
  version: string,
): TinyModelCatalogEntry | null {
  /** 规范化模型键 */
  const normalizedKey = modelKey.trim();
  /** 规范化版本 */
  const normalizedVersion = version.trim();
  return (
    catalog.entries.find(
      (entry) => entry.key === normalizedKey && entry.version === normalizedVersion,
    ) ?? null
  );
}

/**
 * 列出目录条目，按模型键升序、版本倒序排列。
 * @param catalog 目录根
 * @param modelKey 可选模型键过滤
 * @returns 条目列表
 */
export function listTinyModelCatalogEntries(
  catalog: TinyModelCatalog,
  modelKey?: string,
): TinyModelCatalogEntry[] {
  /** 规范化模型键 */
  const normalizedKey = modelKey?.trim();
  return catalog.entries
    .filter((entry) => !normalizedKey || entry.key === normalizedKey)
    .slice()
    .sort((left, right) => {
      if (left.key !== right.key) {
        return left.key.localeCompare(right.key);
      }
      return compareTinyModelVersions(right.version, left.version);
    });
}

/**
 * 按运行时兼容区间选择模型版本。
 * @param catalog 目录根
 * @param options 查询选项
 * @returns 选择结果
 */
export function selectCompatibleTinyModelVersion(
  catalog: TinyModelCatalog,
  options: TinyModelCatalogQueryOptions,
): TinyModelCatalogSelection {
  /** 指定模型下的全部条目 */
  const candidates = listTinyModelCatalogEntries(catalog, options.modelKey);
  if (candidates.length === 0) {
    return { entry: null, compatibleVersions: [], reason: `目录中不存在模型 ${options.modelKey}` };
  }
  /** 兼容条目 */
  const compatibleEntries = candidates.filter((entry) =>
    isTinyModelCatalogEntryCompatible(entry, options.runtimeVersion),
  );
  /** 兼容版本列表 */
  const compatibleVersions = compatibleEntries.map((entry) => entry.version);
  if (options.version) {
    /** 指定版本条目 */
    const requested = candidates.find((entry) => entry.version === options.version?.trim()) ?? null;
    if (!requested) {
      return {
        entry: null,
        compatibleVersions,
        reason: `目录中不存在版本 ${options.version}`,
      };
    }
    if (!isTinyModelCatalogEntryCompatible(requested, options.runtimeVersion)) {
      return {
        entry: null,
        compatibleVersions,
        reason: `版本 ${requested.version} 与运行时 ${options.runtimeVersion} 不兼容`,
      };
    }
    if (requested.deprecated && !options.allowDeprecated) {
      return {
        entry: null,
        compatibleVersions,
        reason: `版本 ${requested.version} 已弃用`,
      };
    }
    return { entry: requested, compatibleVersions, reason: null };
  }
  /** 可参与自动选择的条目 */
  const selectable = options.allowDeprecated
    ? compatibleEntries
    : compatibleEntries.filter((entry) => !entry.deprecated);
  if (selectable.length === 0) {
    return {
      entry: null,
      compatibleVersions,
      reason: compatibleEntries.length > 0 ? '没有可用的非弃用版本' : '没有兼容当前运行时的版本',
    };
  }
  return { entry: selectable[0], compatibleVersions, reason: null };
}

/**
 * 结合目录与既有管理器生成安装或升级计划。
 * @param options 计划选项
 * @returns 目录计划
 */
export function createTinyModelCatalogPlan(options: TinyModelCatalogPlanOptions): TinyModelCatalogPlan {
  /** 版本选择结果 */
  const selection = selectCompatibleTinyModelVersion(options.catalog, options);
  if (!selection.entry) {
    return {
      cacheRoot: options.cacheRoot,
      modelKey: options.modelKey,
      targetVersion: options.version ?? '',
      action: 'blocked',
      needsDownload: false,
      networkRequired: false,
      networkEnabled: TINY_MODEL_MANAGER_NETWORK_ENABLED,
      ready: false,
      targetStatus: 'unavailable',
      upgradeFrom: null,
      installedVersions: [],
      target: null,
      reason: selection.reason,
      entry: null,
      sourceId: null,
      displayName: null,
      catalogReason: selection.reason,
    };
  }
  /** 既有管理器计划 */
  const managerPlan = createTinyModelPlan({
    cacheRoot: options.cacheRoot,
    modelKey: selection.entry.key,
    targetVersion: selection.entry.version,
    maxBytes: options.maxBytes,
  });
  return {
    ...managerPlan,
    entry: selection.entry,
    sourceId: selection.entry.sourceId,
    displayName: selection.entry.displayName,
    catalogReason: null,
  };
}
