import fsp from 'node:fs/promises';
import path from 'node:path';
import type { PluginPaths } from './types';

/** 状态文件名 */
const STATE_FILE = 'plugins-state.json';

/**
 * 判断路径是否位于根目录内
 * @param root 根目录
 * @param target 目标路径
 * @returns 是否位于根目录内
 */
export const isInside = (root: string, target: string): boolean => {
  const base = path.resolve(root);
  const resolved = path.resolve(target);
  return resolved === base || resolved.startsWith(`${base}${path.sep}`);
};

/**
 * 判断路径是否存在
 * @param target 目标路径
 * @returns 是否存在
 */
export const pathExists = async (target: string): Promise<boolean> => {
  try {
    await fsp.access(target);
    return true;
  } catch {
    return false;
  }
};

/**
 * 解析插件路径集合
 * @param baseDir 插件根目录
 * @returns 路径集合
 */
export const resolvePluginPaths = (baseDir: string): PluginPaths => {
  const resolved = path.resolve(baseDir);
  return {
    baseDir: resolved,
    packageRoot: path.join(resolved, 'packages'),
    stagingRoot: path.join(resolved, '.staging'),
    dataRoot: path.join(resolved, 'data'),
    stateFile: path.join(resolved, STATE_FILE),
  };
};

/**
 * 解析插件安装目录
 * @param packageRoot 安装包根目录
 * @param pluginId 插件标识
 * @param version 插件版本
 * @returns 安装目录
 */
export const resolvePackageDir = (
  packageRoot: string,
  pluginId: string,
  version: string,
): string => path.join(packageRoot, pluginId, version);

/**
 * 断言安装目录位于安装包根目录内
 * @param packageRoot 安装包根目录
 * @param packageDir 安装目录
 * @param pluginId 插件标识
 */
export const assertPackageDir = (
  packageRoot: string,
  packageDir: string,
  pluginId: string,
): void => {
  if (!isInside(packageRoot, packageDir)) {
    throw new Error(`插件安装目录越界：${pluginId}`);
  }
};
