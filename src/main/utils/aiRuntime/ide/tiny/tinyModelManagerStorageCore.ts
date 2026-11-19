/**
 * Tiny 管理器存储核心：安全遍历版本目录、统计磁盘占用与清理残留临时目录。
 */

import fs from 'node:fs';
import path from 'node:path';

import { assertSafeSegment, isRealPathInside, resolveInsideRoot, resolveTinyModelVersionDir } from './tinyModelCachePathCore';
import type {
  TinyModelManagerCleanupOptions,
  TinyModelManagerCleanupResult,
  TinyModelManagerVersionRef,
} from './tinyModelManagerTypes';

/** 下载残留目录名匹配模式 */
const STALE_DIR_PATTERN = /^(?:\.staging-.+|.+\.bak-[0-9a-f-]+)$/i;

/**
 * 判断目录名是否为下载残留临时目录。
 * @param name 目录名
 * @returns 是否为残留目录
 */
export function isTinyModelStaleDirName(name: string): boolean {
  return STALE_DIR_PATTERN.test(name);
}

/**
 * 列出目录下的直接子目录（不跟随符号链接）。
 * @param root 目录路径
 * @returns 子目录名列表
 */
function listDirectSubdirs(root: string): string[] {
  try {
    return fs
      .readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

/**
 * 判断名称是否可作为安全路径段。
 * @param name 目录名
 * @returns 是否安全
 */
function isSafeDirName(name: string): boolean {
  try {
    assertSafeSegment(name, '目录名');
    return true;
  } catch {
    return false;
  }
}

/**
 * 枚举缓存根下全部安全模型版本目录。
 * @param cacheRoot 缓存根
 * @returns 版本目录引用列表
 */
export function enumerateTinyModelVersionDirs(cacheRoot: string): TinyModelManagerVersionRef[] {
  /** 版本目录引用列表 */
  const refs: TinyModelManagerVersionRef[] = [];
  for (const modelKey of listDirectSubdirs(cacheRoot)) {
    if (!isSafeDirName(modelKey)) {
      continue;
    }
    /** 模型目录 */
    const modelDir = path.join(cacheRoot, modelKey);
    for (const version of listDirectSubdirs(modelDir)) {
      if (!isSafeDirName(version) || isTinyModelStaleDirName(version)) {
        continue;
      }
      try {
        /** 版本目录绝对路径 */
        const versionDir = resolveTinyModelVersionDir({ cacheRoot, modelKey, version });
        refs.push({ modelKey, version, versionDir });
      } catch {
        // info 非法路径无法安全寻址，直接跳过
      }
    }
  }
  return refs;
}

/**
 * 递归统计目录实际磁盘字节数（跳过符号链接）。
 * @param dir 目录路径
 * @returns 字节数
 */
export function computeTinyModelDirBytes(dir: string): number {
  /** 累计字节数 */
  let total = 0;
  /** 目录项列表 */
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      continue;
    }
    /** 子项绝对路径 */
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += computeTinyModelDirBytes(target);
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    try {
      total += fs.statSync(target).size;
    } catch {
      // info 统计期间文件消失时忽略该项
    }
  }
  return total;
}

/**
 * 清理缓存根下遗留的暂存与备份目录。
 * @param options 清理选项
 * @returns 清理结果
 */
export function cleanupTinyModelStaleDirs(options: TinyModelManagerCleanupOptions): TinyModelManagerCleanupResult {
  /** 最小残留年龄（毫秒） */
  const olderThanMs = Math.max(0, Math.floor(options.olderThanMs ?? 0));
  /** 已移除目录 */
  const removed: string[] = [];
  /** 清理失败项 */
  const failures: TinyModelManagerCleanupResult['failures'] = [];
  /** 回收字节数 */
  let reclaimedBytes = 0;
  /** 待清理模型键 */
  let modelKeys: string[] = [];
  if (options.modelKey) {
    try {
      modelKeys = [assertSafeSegment(options.modelKey, '模型键')];
    } catch {
      modelKeys = [];
    }
  } else {
    modelKeys = listDirectSubdirs(options.cacheRoot).filter(isSafeDirName);
  }
  for (const modelKey of modelKeys) {
    /** 模型目录 */
    const modelDir = path.join(options.cacheRoot, modelKey);
    for (const name of listDirectSubdirs(modelDir)) {
      if (!isTinyModelStaleDirName(name)) {
        continue;
      }
      /** 残留目录绝对路径 */
      const target = path.join(modelDir, name);
      if (!isRealPathInside(options.cacheRoot, target) || !isRealPathInside(options.cacheRoot, modelDir)) {
        failures.push({ path: target, reason: '路径逃逸缓存根' });
        continue;
      }
      try {
        /** 目录修改时间 */
        const stat = fs.statSync(target);
        if (Date.now() - stat.mtimeMs < olderThanMs) {
          continue;
        }
        /** 删除前统计的字节数 */
        const bytes = computeTinyModelDirBytes(target);
        fs.rmSync(resolveInsideRoot(options.cacheRoot, path.join(modelKey, name)), { recursive: true, force: true });
        removed.push(target);
        reclaimedBytes += bytes;
      } catch (error) {
        failures.push({ path: target, reason: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  return { cacheRoot: options.cacheRoot, removed, failures, reclaimedBytes };
}
