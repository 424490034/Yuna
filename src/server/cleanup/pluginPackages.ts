import type { Dirent } from 'node:fs';
import { readdir, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { isPathInside } from '../core/directoryPolicy';
import { resolvePluginPaths } from '../core/plugins/paths';
import {
  applyTargetRemoval,
  createTargetResult,
  type ResidualCleanupTargetResult,
} from './types';
import {
  readErrorCode,
  readErrorMessage,
  removeDirectoryIfEligible,
  resolveRealPath,
} from './paths';

/** 插件包清理参数 */
export interface PluginPackageCleanupInput {
  /** 插件根目录 */
  pluginBaseDir: string;
  /** 截止时间（毫秒） */
  cutoffMs: number;
  /** 已安装插件包目录 */
  installedPackageDirs: readonly string[];
}

/**
 * 清理过期的插件包目录
 * 仅处理未被已安装记录引用且超过保留期的版本目录与暂存目录
 * @param input 清理参数
 * @returns 目标统计
 */
export const cleanupPluginPackages = async (
  input: PluginPackageCleanupInput,
): Promise<ResidualCleanupTargetResult> => {
  const result = createTargetResult();
  const paths = resolvePluginPaths(input.pluginBaseDir);
  const baseReal = await resolveRealPath(paths.baseDir);
  const packageRoot = await resolveRealPath(paths.packageRoot);
  const stagingRoot = await resolveRealPath(paths.stagingRoot);

  if (
    packageRoot === baseReal ||
    stagingRoot === baseReal ||
    !isPathInside(baseReal, packageRoot) ||
    !isPathInside(baseReal, stagingRoot)
  ) {
    result.failed += 1;
    result.error = '插件目录超出配置根目录';
    return result;
  }

  const installed = input.installedPackageDirs.map((dir) => path.resolve(dir));
  const installedReal = await Promise.all(
    installed.map((dir) => resolveRealPath(dir)),
  );
  const references = [...installed, ...installedReal];
  /**
   * 判断候选目录是否与已安装目录重叠
   * 任一方向重叠都必须保留，避免删除正在使用的版本
   * @param candidate 候选目录
   * @returns 是否受保护
   */
  const isProtected = (candidate: string): boolean =>
    references.some(
      (reference) =>
        isPathInside(candidate, reference) ||
        isPathInside(reference, candidate),
    );

  /** 清理插件版本目录 */
  try {
    const pluginEntries = await readdir(packageRoot, { withFileTypes: true });
    for (const pluginEntry of pluginEntries) {
      if (pluginEntry.isSymbolicLink() || !pluginEntry.isDirectory()) {
        continue;
      }
      const pluginDir = path.join(packageRoot, pluginEntry.name);
      let versionEntries: Dirent[];
      try {
        versionEntries = await readdir(pluginDir, { withFileTypes: true });
      } catch (error) {
        result.failed += 1;
        result.error ||= readErrorMessage(error, '读取插件目录失败');
        continue;
      }
      let removedInPlugin = 0;
      for (const versionEntry of versionEntries) {
        if (versionEntry.isSymbolicLink() || !versionEntry.isDirectory()) {
          continue;
        }
        result.scanned += 1;
        const removal = await removeDirectoryIfEligible({
          root: packageRoot,
          target: path.join(pluginDir, versionEntry.name),
          cutoffMs: input.cutoffMs,
          isProtected,
        });
        if (removal.outcome === 'removed') {
          removedInPlugin += 1;
        }
        applyTargetRemoval(result, removal);
      }
      if (removedInPlugin > 0) {
        await rmdir(pluginDir).catch(() => undefined);
      }
    }
  } catch (error) {
    if (readErrorCode(error) !== 'ENOENT') {
      result.failed += 1;
      result.error ||= readErrorMessage(error, '读取插件包目录失败');
    }
  }

  /** 清理插件暂存目录 */
  try {
    const stagingEntries = await readdir(stagingRoot, { withFileTypes: true });
    for (const entry of stagingEntries) {
      if (entry.isSymbolicLink() || !entry.isDirectory()) {
        continue;
      }
      result.scanned += 1;
      const removal = await removeDirectoryIfEligible({
        root: stagingRoot,
        target: path.join(stagingRoot, entry.name),
        cutoffMs: input.cutoffMs,
      });
      applyTargetRemoval(result, removal);
    }
  } catch (error) {
    if (readErrorCode(error) !== 'ENOENT') {
      result.failed += 1;
      result.error ||= readErrorMessage(error, '读取插件暂存目录失败');
    }
  }

  return result;
};
