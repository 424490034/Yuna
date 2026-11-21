/**
 * Tiny 模型管理器核心：列出已安装版本、验证清单与文件、统计磁盘占用、安全删除并生成升级计划。
 * 管理器只读取本地缓存，默认不联网、不自动下载；下载仍需显式调用下载器。
 */

import fs from 'node:fs';

import { deleteTinyModelVersion, inspectTinyModelCache } from './tinyModelCacheInspectCore';
import { isRealPathInside, resolveInsideRoot, resolveTinyModelVersionDir } from './tinyModelCachePathCore';
import type { TinyModelCacheInspection, TinyModelInspectOptions } from './tinyModelCacheTypes';
import { computeTinyModelDirBytes, enumerateTinyModelVersionDirs } from './tinyModelManagerStorageCore';
import type {
  TinyModelManagerDeleteOptions,
  TinyModelManagerDeleteResult,
  TinyModelManagerDiskOptions,
  TinyModelManagerDiskUsage,
  TinyModelManagerEntry,
  TinyModelManagerListOptions,
  TinyModelManagerListResult,
  TinyModelManagerPlan,
  TinyModelManagerPlanAction,
  TinyModelManagerPlanOptions,
  TinyModelManagerVerifyResult,
  TinyModelManagerVersionRef,
} from './tinyModelManagerTypes';

export type * from './tinyModelManagerTypes';

/** 管理器是否允许联网（默认关闭） */
export const TINY_MODEL_MANAGER_NETWORK_ENABLED = false;

/**
 * 根据版本目录引用构建管理器条目。
 * @param cacheRoot 缓存根
 * @param ref 版本目录引用
 * @param maxBytes 模型大小上限（字节）
 * @returns 管理器条目
 */
function buildManagerEntry(
  cacheRoot: string,
  ref: TinyModelManagerVersionRef,
  maxBytes?: number,
): TinyModelManagerEntry {
  /** 缓存检查结果 */
  const inspection = inspectTinyModelCache({
    cacheRoot,
    modelKey: ref.modelKey,
    version: ref.version,
    maxBytes,
  });
  return {
    modelKey: ref.modelKey,
    version: ref.version,
    versionDir: ref.versionDir,
    status: inspection.status,
    ready: inspection.ready,
    needsDownload: inspection.needsDownload,
    manifest: inspection.manifest,
    totalBytes: inspection.totalBytes,
    diskBytes: computeTinyModelDirBytes(ref.versionDir),
    reason: inspection.reason,
  };
}

/**
 * 列出缓存根下全部已安装模型版本。
 * @param options 列表选项
 * @returns 列表结果
 */
export function listTinyModelVersions(options: TinyModelManagerListOptions): TinyModelManagerListResult {
  /** 版本目录引用 */
  const refs = enumerateTinyModelVersionDirs(options.cacheRoot);
  /** 管理器条目 */
  const entries = refs.map((ref) => buildManagerEntry(options.cacheRoot, ref, options.maxBytes));
  return {
    cacheRoot: options.cacheRoot,
    entries,
    totalDiskBytes: entries.reduce((sum, entry) => sum + entry.diskBytes, 0),
    readyCount: entries.filter((entry) => entry.ready).length,
    corruptCount: entries.filter((entry) => entry.status === 'corrupt').length,
  };
}

/**
 * 统计缓存根下全部版本的实际磁盘占用。
 * @param options 磁盘统计选项
 * @returns 磁盘占用结果
 */
export function computeTinyModelDiskUsage(options: TinyModelManagerDiskOptions): TinyModelManagerDiskUsage {
  /** 版本目录引用 */
  const refs = enumerateTinyModelVersionDirs(options.cacheRoot);
  /** 逐版本占用 */
  const entries = refs.map((ref) => ({
    modelKey: ref.modelKey,
    version: ref.version,
    versionDir: ref.versionDir,
    bytes: computeTinyModelDirBytes(ref.versionDir),
  }));
  return {
    cacheRoot: options.cacheRoot,
    totalBytes: entries.reduce((sum, entry) => sum + entry.bytes, 0),
    entries,
  };
}

/**
 * 验证指定版本的清单与文件大小。
 * @param options 检查选项
 * @returns 验证结果
 */
export function verifyTinyModelVersion(options: TinyModelInspectOptions): TinyModelManagerVerifyResult {
  /** 缓存检查结果 */
  const inspection: TinyModelCacheInspection = inspectTinyModelCache(options);
  /** 校验问题列表 */
  const issues: string[] = [];
  if (inspection.status !== 'ready') {
    issues.push(inspection.reason ?? `缓存状态异常: ${inspection.status}`);
  }
  if (inspection.ready && inspection.manifest) {
    for (const file of inspection.manifest.files) {
      try {
        /** 模型文件绝对路径 */
        const filePath = resolveInsideRoot(inspection.versionDir, file.name);
        /** 模型文件状态 */
        const stat = fs.statSync(filePath);
        if (!stat.isFile() || stat.size !== file.bytes) {
          issues.push(`模型文件缺失或大小不符: ${file.name}`);
        }
      } catch {
        issues.push(`模型文件不可读取: ${file.name}`);
      }
    }
  }
  return {
    modelKey: options.modelKey,
    version: options.version,
    versionDir: inspection.versionDir,
    status: inspection.status,
    ready: inspection.ready,
    needsDownload: inspection.needsDownload,
    manifest: inspection.manifest,
    totalBytes: inspection.totalBytes,
    diskBytes: inspection.versionDir ? computeTinyModelDirBytes(inspection.versionDir) : 0,
    issues,
    reason: inspection.reason,
  };
}

/**
 * 安全删除指定模型版本并统计回收空间。
 * @param options 删除选项
 * @returns 删除结果
 */
export function deleteTinyModelVersionManaged(options: TinyModelManagerDeleteOptions): TinyModelManagerDeleteResult {
  /** 删除前统计的字节数 */
  let reclaimedBytes = 0;
  try {
    /** 版本目录 */
    const versionDir = resolveTinyModelVersionDir(options);
    if (fs.existsSync(versionDir) && isRealPathInside(options.cacheRoot, versionDir)) {
      reclaimedBytes = computeTinyModelDirBytes(versionDir);
    }
  } catch {
    // info 非法路径交给删除结果统一表达
  }
  /** 底层删除结果 */
  const result = deleteTinyModelVersion(options);
  return { ...result, reclaimedBytes: result.deleted ? reclaimedBytes : 0 };
}

/**
 * 生成指定目标版本的升级或下载计划（不执行下载）。
 * @param options 计划选项
 * @returns 升级/下载计划
 */
export function createTinyModelPlan(options: TinyModelManagerPlanOptions): TinyModelManagerPlan {
  /** 目标模型下的全部版本条目 */
  const entries = enumerateTinyModelVersionDirs(options.cacheRoot)
    .filter((ref) => ref.modelKey === options.modelKey)
    .map((ref) => buildManagerEntry(options.cacheRoot, ref, options.maxBytes));
  /** 目标版本条目 */
  const target = entries.find((entry) => entry.version === options.targetVersion) ?? null;
  /** 目标版本状态 */
  const targetStatus = target ? target.status : 'missing';
  /** 已就绪且非目标版本 */
  const otherReady = entries.filter((entry) => entry.ready && entry.version !== options.targetVersion);
  /** 已就绪版本（按版本号倒序） */
  const installedVersions = entries
    .filter((entry) => entry.ready)
    .map((entry) => entry.version)
    .sort((left, right) => right.localeCompare(left, undefined, { numeric: true }));
  /** 可用的升级来源版本 */
  const upgradeFrom = otherReady.length > 0 ? installedVersions.find((version) => version !== options.targetVersion) ?? null : null;
  /** 计划动作 */
  let action: TinyModelManagerPlanAction = 'none';
  /** 计划说明 */
  let reason: string | null = null;
  if (targetStatus === 'ready') {
    action = 'none';
  } else if (targetStatus === 'oversize' || targetStatus === 'unavailable') {
    action = 'blocked';
    reason = target?.reason ?? '目标版本不可用';
  } else if (targetStatus === 'missing') {
    action = otherReady.length > 0 ? 'upgrade' : 'install';
  } else {
    action = otherReady.length > 0 ? 'upgrade' : 'reinstall';
  }
  if (!reason) {
    if (action === 'install') {
      reason = '目标版本未安装，需要下载';
    } else if (action === 'upgrade') {
      reason = upgradeFrom ? `将从 ${upgradeFrom} 升级至 ${options.targetVersion}` : '存在其他就绪版本，需要升级';
    } else if (action === 'reinstall') {
      reason = target?.reason ? `目标版本损坏，需要重新下载: ${target.reason}` : '目标版本损坏，需要重新下载';
    }
  }
  /** 是否需要下载 */
  const needsDownload = action === 'install' || action === 'upgrade' || action === 'reinstall';
  return {
    cacheRoot: options.cacheRoot,
    modelKey: options.modelKey,
    targetVersion: options.targetVersion,
    action,
    needsDownload,
    networkRequired: needsDownload,
    networkEnabled: TINY_MODEL_MANAGER_NETWORK_ENABLED,
    ready: target?.ready ?? false,
    targetStatus,
    upgradeFrom,
    installedVersions,
    target,
    reason,
  };
}
