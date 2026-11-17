/**
 * pluginProjectScopeCore — 插件作用域判定与运行态缓存键（纯函数）
 *
 * 口径：
 * - user/project 根按规范化路径严格包含判定，前缀相似目录不算根内；
 * - 缓存键同时覆盖发现版本、工作区、用户插件根与 overrides，
 *   避免切换用户根或跨项目复用旧结果。
 */
import path from 'node:path';

/** 插件安装域 */
export type PluginScope = 'user' | 'project';

/** 作用域根描述 */
export interface PluginScopeRoots {
  /** 用户插件根 */
  userRoot: string;
  /** 项目插件根（无工作区为 null） */
  projectRoot: string | null;
}

/** 缓存键入参 */
export interface PluginRuntimeCacheKeyInput {
  /** 插件发现版本号 */
  discoveryVersion: number;
  /** 工作区根（null 表示无工作区） */
  workspaceRoot: string | null;
  /** 用户插件根 */
  userPluginsRoot: string;
  /** MCP overrides 指纹 */
  overridesKey: string;
}

/** 规范化作用域路径（Windows 大小写不敏感） */
export function normalizePluginScopePath(value: string): string {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * 判断候选路径是否位于插件根内（含根本身）。
 * @param candidate 候选路径
 * @param root 插件根
 * @returns 是否在根内
 */
export function isPathInsidePluginRoot(candidate: string, root: string): boolean {
  const relative = path.relative(normalizePluginScopePath(root), normalizePluginScopePath(candidate));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * 按安装目录解析插件域。
 * @param installDir 安装目录
 * @param roots 用户/项目根
 * @returns 命中域；两个根都不包含时返回 null
 */
export function resolvePluginScopeForInstallDir(
  installDir: string,
  roots: PluginScopeRoots,
): PluginScope | null {
  if (isPathInsidePluginRoot(installDir, roots.userRoot)) {
    return 'user';
  }
  if (roots.projectRoot && isPathInsidePluginRoot(installDir, roots.projectRoot)) {
    return 'project';
  }
  return null;
}

/** 工作区缓存键片段（规范化路径，跨盘符大小写稳定） */
export function normalizePluginWorkspaceKey(workspaceRoot: string | null): string {
  return workspaceRoot ? normalizePluginScopePath(workspaceRoot).replace(/\\/g, '/') : '(none)';
}

/**
 * 构造运行态缓存键。
 * @param input 版本、工作区、用户根与 overrides 指纹
 * @returns 缓存键
 */
export function buildPluginRuntimeCacheKey(input: PluginRuntimeCacheKeyInput): string {
  const userRoot = normalizePluginScopePath(input.userPluginsRoot).replace(/\\/g, '/');
  return [
    input.discoveryVersion,
    normalizePluginWorkspaceKey(input.workspaceRoot),
    userRoot,
    input.overridesKey,
  ].join('|');
}
