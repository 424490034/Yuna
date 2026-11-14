import fsp from 'node:fs/promises';
import path from 'node:path';
import type { DownloadPluginManifest } from '../types';
import { MAX_FILE_BYTES, normalizeEntryPath, resolveInside } from './security';

/** 自动探测的脚本入口 */
const SCRIPT_CANDIDATES = ['main.js', 'plugin.js'] as const;

/**
 * 校验脚本入口名称
 * @param value 清单声明值
 * @returns 规范化相对路径
 */
export const assertScriptEntryName = (value: unknown): string => {
  if (typeof value !== 'string') {
    throw new Error('清单字段 main 必须为字符串');
  }
  const normalized = normalizeEntryPath(value);
  if (!normalized.toLowerCase().endsWith('.js')) {
    throw new Error('脚本入口必须为 .js 文件');
  }
  return normalized;
};

/**
 * 判断文件是否存在
 * @param target 目标路径
 * @returns 是否为文件
 */
const isFile = async (target: string): Promise<boolean> => {
  try {
    return (await fsp.stat(target)).isFile();
  } catch {
    return false;
  }
};

/**
 * 解析并校验脚本入口
 * 清单未声明入口时自动探测 main.js 与 plugin.js
 * @param root 插件包根目录
 * @param manifest 插件清单
 */
export const resolveScriptEntry = async (
  root: string,
  manifest: DownloadPluginManifest,
): Promise<void> => {
  if (manifest.main) {
    const target = resolveInside(root, manifest.main);
    if (!(await isFile(target))) {
      throw new Error(`插件脚本入口不存在：${manifest.main}`);
    }
    return;
  }
  for (const candidate of SCRIPT_CANDIDATES) {
    if (await isFile(path.join(root, candidate))) {
      manifest.main = candidate;
      return;
    }
  }
};

/**
 * 断言插件具备可执行内容
 * @param manifest 插件清单
 */
export const assertExternalManifestComplete = (
  manifest: DownloadPluginManifest,
): void => {
  const hasScript = Boolean(manifest.main);
  const hasRules = (manifest.rules?.length ?? 0) > 0;
  const hasCommands = (manifest.commands?.length ?? 0) > 0;
  if (!hasScript && !hasRules) {
    throw new Error('外部插件必须提供脚本入口或声明式规则');
  }
  if (!hasScript && !manifest.hooks.includes('beforeCreate')) {
    throw new Error('声明式规则必须声明 beforeCreate 钩子');
  }
  if (hasCommands && !hasScript) {
    throw new Error('插件命令需要声明脚本入口');
  }
};

/**
 * 读取脚本入口源码
 * @param packageDir 插件包根目录
 * @param main 脚本入口
 * @returns 脚本源码
 */
export const readScriptSource = async (
  packageDir: string,
  main: string,
): Promise<string> => {
  const target = resolveInside(packageDir, main);
  const stat = await fsp.stat(target);
  if (!stat.isFile()) {
    throw new Error(`插件脚本入口不是文件：${main}`);
  }
  if (stat.size > MAX_FILE_BYTES) {
    throw new Error(`插件脚本入口过大：${main}`);
  }
  return fsp.readFile(target, 'utf8');
};
