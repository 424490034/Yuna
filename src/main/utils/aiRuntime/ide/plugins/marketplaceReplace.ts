/**
 * marketplaceReplace — 插件/市场目录的原子替换。
 *
 * 新副本先复制到目标同级的临时目录，旧目录改名备份后再把新目录切到目标位；
 * 任一步失败都会回滚旧目录，新目录已就位后旧副本删除失败只残留磁盘占用。
 * 崩溃遗留的 `.staging` / `.previous` 目录会在启动清扫或下次替换前回收。
 *
 * 同步版用于普通复制；异步版用于提交前需要 await 的场景（安装期构建脚本）。
 */
import fs from 'node:fs';
import path from 'node:path';

import { safeRemove } from './pluginFs';
import {
  cleanupReplacementResiduesForTarget,
  commitStagedDirectory,
  commitStagedDirectoryRetained,
  commitStagedFile,
  replaceSuffix,
  trackResidue,
  untrackResidue,
  type RetainedDirectoryReplacement,
} from './marketplaceReplaceCore';

export {
  cleanupMarketplaceReplacementResidues,
  cleanupReplacementResiduesForTarget,
  type CleanupReplacementResiduesOptions,
} from './marketplaceReplaceCore';

/**
 * 复制过程统一剔除的目录名：.git 是版本库元数据；node_modules 内含包管理器
 * 符号链接/junction，普通权限复制必然 EPERM，依赖一律由安装期物化器接管。
 */
const STAGE_EXCLUDED_DIR_NAMES = new Set(['.git', 'node_modules']);

/** 复制源目录到 staging（剔除 .git 与 node_modules） */
function stageDirectory(sourcePath: string, stagingPath: string): void {
  fs.cpSync(sourcePath, stagingPath, {
    recursive: true,
    filter: (src) => !STAGE_EXCLUDED_DIR_NAMES.has(path.basename(src)),
  });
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
    trackResidue(stagingPath);
    trackResidue(previousPath);
    safeRemove(stagingPath);
    try {
      // info 新副本先落临时目录：复制失败不会破坏正在使用的旧目录
      stageDirectory(sourcePath, stagingPath);
      beforeCommit?.(stagingPath);
      commitStagedDirectory(stagingPath, targetPath, previousPath);
      return;
    } catch (error) {
      safeRemove(stagingPath);
      throw error;
    } finally {
      untrackResidue(stagingPath);
      untrackResidue(previousPath);
    }
  }
  trackResidue(stagingPath);
  try {
    fs.copyFileSync(sourcePath, stagingPath);
    beforeCommit?.(stagingPath);
    commitStagedFile(stagingPath, targetPath);
  } catch (error) {
    safeRemove(stagingPath);
    throw error;
  } finally {
    untrackResidue(stagingPath);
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

/**
 * 复制路径并在提交前执行异步校验；校验失败时丢弃副本、保留旧目录。
 *
 * 用于提交前需要等待外部过程完成的场景（插件安装期构建脚本）。
 *
 * @param sourcePath 源路径
 * @param targetPath 目标路径
 * @param validate 新副本校验（抛错即拒绝提交）
 */
export async function copyPathReplacingWithAsyncValidation(
  sourcePath: string,
  targetPath: string,
  validate: (stagingPath: string) => Promise<void>,
): Promise<void> {
  cleanupReplacementResiduesForTarget(targetPath);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const stats = fs.statSync(sourcePath);
  const suffix = replaceSuffix();
  const stagingPath = `${targetPath}.${suffix}.staging`;
  if (stats.isDirectory()) {
    const previousPath = `${targetPath}.${suffix}.previous`;
    trackResidue(stagingPath);
    trackResidue(previousPath);
    safeRemove(stagingPath);
    try {
      stageDirectory(sourcePath, stagingPath);
      await validate(stagingPath);
      commitStagedDirectory(stagingPath, targetPath, previousPath);
      return;
    } catch (error) {
      safeRemove(stagingPath);
      throw error;
    } finally {
      untrackResidue(stagingPath);
      untrackResidue(previousPath);
    }
  }
  trackResidue(stagingPath);
  try {
    fs.copyFileSync(sourcePath, stagingPath);
    await validate(stagingPath);
    commitStagedFile(stagingPath, targetPath);
  } catch (error) {
    safeRemove(stagingPath);
    throw error;
  } finally {
    untrackResidue(stagingPath);
  }
}

/**
 * 复制目录、校验并切换目标位，同时保留旧目录备份直到调用方提交或回滚。
 *
 * 只支持目录替换（插件安装/升级场景）。
 *
 * @param sourcePath 源目录
 * @param targetPath 目标目录
 * @param validate 切换前对新副本的异步校验
 * @returns 延迟提交/回滚事务
 */
export async function copyPathReplacingWithAsyncValidationRetained(
  sourcePath: string,
  targetPath: string,
  validate: (stagingPath: string) => Promise<void>,
): Promise<RetainedDirectoryReplacement> {
  const stats = fs.statSync(sourcePath);
  if (!stats.isDirectory()) {
    throw new Error('retained replacement only supports directories');
  }
  cleanupReplacementResiduesForTarget(targetPath);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const suffix = replaceSuffix();
  const stagingPath = `${targetPath}.${suffix}.staging`;
  const previousPath = `${targetPath}.${suffix}.previous`;
  trackResidue(stagingPath);
  trackResidue(previousPath);
  safeRemove(stagingPath);
  let coreTransaction: RetainedDirectoryReplacement;
  try {
    stageDirectory(sourcePath, stagingPath);
    await validate(stagingPath);
    coreTransaction = commitStagedDirectoryRetained(stagingPath, targetPath, previousPath);
  } catch (error) {
    safeRemove(stagingPath);
    untrackResidue(stagingPath);
    untrackResidue(previousPath);
    throw error;
  }
  let settled = false;
  return {
    hadPrevious: coreTransaction.hadPrevious,
    commit: () => {
      if (settled) {
        return;
      }
      settled = true;
      try {
        coreTransaction.commit();
      } finally {
        untrackResidue(stagingPath);
        untrackResidue(previousPath);
      }
    },
    rollback: () => {
      if (settled) {
        return;
      }
      settled = true;
      try {
        coreTransaction.rollback();
      } finally {
        untrackResidue(stagingPath);
        untrackResidue(previousPath);
      }
    },
  };
}
