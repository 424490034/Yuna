/**
 * marketplaceReplaceCore — 目录/文件原子替换的共享原语与残留清扫。
 *
 * 同步替换与异步替换共用同一套 staging → previous → target 切换逻辑，
 * 差异只在于「提交前钩子」是否允许 await。
 */
import fs from 'node:fs';
import path from 'node:path';

import { replacePathAtomicallySync } from '../../core/atomicFile';
import { safeRemove } from './pluginFs';

/** 残留目录回收的默认时限（毫秒） */
export const RESIDUE_MIN_AGE_MS = 10 * 60 * 1000;

/** 当前进程正在操作的残留路径（避免误删进行中的目录） */
const activeResiduePaths = new Set<string>();

/** 残留清扫选项 */
export interface CleanupReplacementResiduesOptions {
  /** 仅清理早于该时长的残留（毫秒） */
  minAgeMs?: number;
  /** 当前时间函数（供测试注入） */
  now?: () => number;
}

/** 登记进行中的残留路径 */
export function trackResidue(absolutePath: string): void {
  activeResiduePaths.add(path.resolve(absolutePath));
}

/** 解除残留路径登记 */
export function untrackResidue(absolutePath: string): void {
  activeResiduePaths.delete(path.resolve(absolutePath));
}

/** 读取错误码（非对象或无 code 时返回 undefined） */
export function errorCodeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  const code: unknown = error.code;
  return typeof code === 'string' ? code : undefined;
}

/** 生成同级的临时替换路径后缀 */
export function replaceSuffix(): string {
  return `${process.pid}.${Date.now()}`;
}

/** 判断条目名是否为目标路径的残留（<目标名>.<pid>.<时间>.staging|previous） */
function isTargetResidueName(name: string, targetBase: string): boolean {
  const prefix = `${targetBase}.`;
  if (!name.startsWith(prefix)) {
    return false;
  }
  return /^\d+\.\d+\.(?:staging|previous)$/.test(name.slice(prefix.length));
}

/** 判断条目名是否符合本模块的残留命名格式 */
function isModuleResidueName(name: string): boolean {
  return /^.+\.\d+\.\d+\.(?:staging|previous)$/.test(name);
}

/** 判断残留是否超过时限且不在当前操作中 */
function shouldRemoveResidue(
  fullPath: string,
  options: Required<CleanupReplacementResiduesOptions>,
): boolean {
  if (activeResiduePaths.has(path.resolve(fullPath))) {
    return false;
  }
  try {
    const stats = fs.statSync(fullPath);
    return options.now() - stats.mtimeMs >= options.minAgeMs;
  } catch {
    return false;
  }
}

/** 清理指定目标路径的陈年残留（只处理本模块命名格式） */
export function cleanupReplacementResiduesForTarget(
  targetPath: string,
  options: CleanupReplacementResiduesOptions = {},
): number {
  const resolvedOptions = {
    minAgeMs: options.minAgeMs ?? RESIDUE_MIN_AGE_MS,
    now: options.now ?? Date.now,
  };
  const parentDir = path.dirname(targetPath);
  const targetBase = path.basename(targetPath);
  let removed = 0;
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(parentDir);
  } catch {
    return 0;
  }
  for (const name of entries) {
    if (!isTargetResidueName(name, targetBase)) {
      continue;
    }
    const fullPath = path.join(parentDir, name);
    if (shouldRemoveResidue(fullPath, resolvedOptions)) {
      safeRemove(fullPath);
      removed += 1;
    }
  }
  return removed;
}

/** 清扫目录下所有本模块陈年残留（启动期使用） */
export function cleanupMarketplaceReplacementResidues(
  rootDir: string,
  options: CleanupReplacementResiduesOptions = {},
): number {
  const resolvedOptions = {
    minAgeMs: options.minAgeMs ?? RESIDUE_MIN_AGE_MS,
    now: options.now ?? Date.now,
  };
  let removed = 0;
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(rootDir);
  } catch {
    return 0;
  }
  for (const name of entries) {
    if (!isModuleResidueName(name)) {
      continue;
    }
    const fullPath = path.join(rootDir, name);
    if (shouldRemoveResidue(fullPath, resolvedOptions)) {
      safeRemove(fullPath);
      removed += 1;
    }
  }
  return removed;
}

/**
 * 把 staging 目录切换到目标位（旧目录先备份，失败回滚）
 *
 * @param stagingPath 新副本临时目录
 * @param targetPath 目标目录
 * @param previousPath 旧目录备份路径
 */
export function commitStagedDirectory(
  stagingPath: string,
  targetPath: string,
  previousPath: string,
): void {
  let movedAside = false;
  try {
    // info 旧目录先改名备份：Windows 目标被占用时同样走有界重试
    replacePathAtomicallySync(targetPath, previousPath);
    movedAside = true;
  } catch (error) {
    if (errorCodeOf(error) !== 'ENOENT') {
      throw error;
    }
  }
  try {
    replacePathAtomicallySync(stagingPath, targetPath);
  } catch (error) {
    if (movedAside) {
      try {
        replacePathAtomicallySync(previousPath, targetPath);
      } catch (rollbackError) {
        throw new Error(
          `Failed to replace ${targetPath} and restore the previous copy: ${String(rollbackError)}`,
          { cause: error },
        );
      }
    }
    throw error;
  }
  if (movedAside) {
    // info 新目录已就位：旧目录删除失败只残留磁盘占用
    safeRemove(previousPath);
  }
}

/** 可延迟提交/回滚的目录替换事务 */
export interface RetainedDirectoryReplacement {
  /** 是否存在被保留的旧目录备份 */
  hadPrevious: boolean;
  /** 提交事务：释放旧目录备份 */
  commit: () => void;
  /** 回滚事务：丢弃新目录并恢复旧目录 */
  rollback: () => void;
}

/**
 * 把 staging 目录切换到目标位并保留旧目录备份，支持后续延迟提交或回滚。
 *
 * 用于安装/升级场景：新目录落位后还需写元数据/校验，只有全部成功才释放旧备份。
 *
 * @param stagingPath 新副本临时目录
 * @param targetPath 目标目录
 * @param previousPath 旧目录备份路径
 * @returns 延迟提交/回滚事务
 */
export function commitStagedDirectoryRetained(
  stagingPath: string,
  targetPath: string,
  previousPath: string,
): RetainedDirectoryReplacement {
  let movedAside = false;
  try {
    replacePathAtomicallySync(targetPath, previousPath);
    movedAside = true;
  } catch (error) {
    if (errorCodeOf(error) !== 'ENOENT') {
      throw error;
    }
  }
  try {
    replacePathAtomicallySync(stagingPath, targetPath);
  } catch (error) {
    if (movedAside) {
      try {
        replacePathAtomicallySync(previousPath, targetPath);
      } catch (rollbackError) {
        throw new Error(
          `Failed to replace ${targetPath} and restore the previous copy: ${String(rollbackError)}`,
          { cause: error },
        );
      }
    }
    throw error;
  }
  let settled = false;
  return {
    hadPrevious: movedAside,
    commit: () => {
      if (settled) {
        return;
      }
      settled = true;
      if (movedAside) {
        safeRemove(previousPath);
      }
    },
    rollback: () => {
      if (settled) {
        return;
      }
      settled = true;
      if (!movedAside) {
        safeRemove(targetPath);
        return;
      }
      let displaced = false;
      try {
        // info 先把新目录挪回临时位，再恢复旧目录；挪动失败时兜底删除新目录
        replacePathAtomicallySync(targetPath, stagingPath);
        displaced = true;
      } catch {
        safeRemove(targetPath);
      }
      try {
        replacePathAtomicallySync(previousPath, targetPath);
      } finally {
        if (displaced) {
          safeRemove(stagingPath);
        }
      }
    },
  };
}

/**
 * 把 staging 文件切换到目标位
 *
 * @param stagingPath 新副本临时文件
 * @param targetPath 目标文件
 */
export function commitStagedFile(stagingPath: string, targetPath: string): void {
  replacePathAtomicallySync(stagingPath, targetPath);
}
