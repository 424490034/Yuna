/**
 * marketplaceReplace — 插件/市场目录的原子替换。
 *
 * 新副本先复制到目标同级的临时目录，旧目录改名备份后再把新目录切到目标位；
 * 任一步失败都会回滚旧目录，新目录已就位后旧副本删除失败只残留磁盘占用。
 * 崩溃遗留的 `.staging` / `.previous` 目录会在启动清扫或下次替换前回收。
 */
import fs from 'node:fs';
import path from 'node:path';

import { replacePathAtomicallySync } from '../../core/atomicFile';
import { safeRemove } from './pluginFs';

/** 残留目录回收的默认时限（毫秒） */
const RESIDUE_MIN_AGE_MS = 10 * 60 * 1000;

/** 当前进程正在操作的残留路径（避免误删进行中的目录） */
const activeResiduePaths = new Set<string>();

/** 残留清扫选项 */
export interface CleanupReplacementResiduesOptions {
  /** 仅清理早于该时长的残留（毫秒） */
  minAgeMs?: number;
  /** 当前时间函数（供测试注入） */
  now?: () => number;
}

/** 读取错误码（非对象或无 code 时返回 undefined） */
function errorCodeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  const code: unknown = error.code;
  return typeof code === 'string' ? code : undefined;
}

/** 生成同级的临时替换路径后缀 */
function replaceSuffix(): string {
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
 * 复制路径并替换目标（内部实现）。
 * beforeCommit 在新副本落位后、旧目录切换前调用；抛错则丢弃新副本并保留旧目录。
 */
function copyPathReplacingInternal(
  sourcePath: string,
  targetPath: string,
  beforeCommit?: (stagingPath: string) => void,
): void {
  // info 下次替换前先回收同目标的陈年残留
  cleanupReplacementResiduesForTarget(targetPath);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const stats = fs.statSync(sourcePath);
  const suffix = replaceSuffix();
  const stagingPath = `${targetPath}.${suffix}.staging`;
  if (stats.isDirectory()) {
    const previousPath = `${targetPath}.${suffix}.previous`;
    const stagingKey = path.resolve(stagingPath);
    const previousKey = path.resolve(previousPath);
    activeResiduePaths.add(stagingKey);
    activeResiduePaths.add(previousKey);
    safeRemove(stagingPath);
    try {
      // info 新副本先落临时目录：复制失败不会破坏正在使用的旧目录
      fs.cpSync(sourcePath, stagingPath, {
        recursive: true,
        filter: (src) => path.basename(src) !== '.git',
      });
      beforeCommit?.(stagingPath);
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
      return;
    } catch (error) {
      safeRemove(stagingPath);
      throw error;
    } finally {
      activeResiduePaths.delete(stagingKey);
      activeResiduePaths.delete(previousKey);
    }
  }
  const stagingKey = path.resolve(stagingPath);
  activeResiduePaths.add(stagingKey);
  try {
    fs.copyFileSync(sourcePath, stagingPath);
    beforeCommit?.(stagingPath);
    replacePathAtomicallySync(stagingPath, targetPath);
  } catch (error) {
    safeRemove(stagingPath);
    throw error;
  } finally {
    activeResiduePaths.delete(stagingKey);
  }
}

/** 复制路径并替换目标（目录复制时剔除 .git；先落临时目录再原子切换） */
export function copyPathReplacing(sourcePath: string, targetPath: string): void {
  copyPathReplacingInternal(sourcePath, targetPath);
}

/**
 * 复制路径并在提交前校验新副本；校验失败时丢弃副本、保留旧目录。
 * @param sourcePath 源路径
 * @param targetPath 目标路径
 * @param validate 新副本校验（抛错即拒绝提交）
 */
export function copyPathReplacingWithValidation(
  sourcePath: string,
  targetPath: string,
  validate: (stagingPath: string) => void,
): void {
  copyPathReplacingInternal(sourcePath, targetPath, validate);
}
