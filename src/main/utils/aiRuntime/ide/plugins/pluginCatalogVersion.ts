/**
 * pluginCatalogVersion — 市场插件目录版本解析。
 *
 * 预览与真实安装共用同一份优先级，确保 dry-run 的 `to` 与落位后安装元数据一致：
 *   1. 插件目录 `.claude-plugin/plugin.json`
 *   2. 插件目录 `plugin.json`
 *   3. 自有 `async.plugin.json`
 *   4. 插件目录 `package.json`
 *   5. 市场条目 version
 *   6. 本地源无任何版本时回落 0.0.0（远程源保持未知）
 */
import path from 'node:path';

import { isPathInsideRoot, pluginContentRootFromManifestPath, readJsonFile } from './pluginFs';
import { resolvePluginStringSource } from './pluginSourceResolver';
import type { MarketplaceManifestData, MarketplacePluginEntry } from './pluginInstall';

/** 版本声明文件（按优先级） */
const VERSION_MANIFEST_FILES = [
  ['.claude-plugin', 'plugin.json'],
  ['plugin.json'],
  ['async.plugin.json'],
  ['package.json'],
] as const;

/** 目录版本解析结论 */
export interface CatalogVersionResolution {
  /** 解析出的目录版本（未知为 null；本地源未声明时回落 0.0.0） */
  version: string | null;
  /** 本地源目录（远程源为 null） */
  localDir: string | null;
  /** 版本是否由清单或条目显式声明（回落 0.0.0 时为 false） */
  declared: boolean;
}

/** 读取单个清单文件的版本（缺失/非字符串返回 null） */
function readVersionFrom(filePath: string): string | null {
  const parsed = readJsonFile<{ version?: unknown }>(filePath);
  if (!parsed || typeof parsed.version !== 'string' || !parsed.version.trim()) {
    return null;
  }
  return parsed.version.trim();
}

/**
 * 读取插件目录声明的版本（按固定优先级）。
 * @param dir 插件目录
 * @returns 版本字符串或 null
 */
export function readPluginDirectoryVersion(dir: string): string | null {
  for (const segments of VERSION_MANIFEST_FILES) {
    const version = readVersionFrom(path.join(dir, ...segments));
    if (version) {
      return version;
    }
  }
  return null;
}

/** 解析元数据 pluginRoot（未声明或越界返回 null） */
function resolvePluginRoot(manifestPath: string, pluginRootSetting: unknown): string | null {
  if (typeof pluginRootSetting !== 'string' || !pluginRootSetting.trim()) {
    return null;
  }
  const contentRoot = pluginContentRootFromManifestPath(manifestPath);
  const resolved = path.resolve(contentRoot, pluginRootSetting.trim());
  return isPathInsideRoot(resolved, contentRoot) ? resolved : null;
}

/** 解析本地目录源（远程源或解析失败返回 null） */
function resolveLocalCatalogDir(input: {
  manifestPath: string;
  manifest?: MarketplaceManifestData;
  entry: MarketplacePluginEntry;
}): string | null {
  if (typeof input.entry.source !== 'string') {
    return null;
  }
  try {
    const contentRoot = pluginContentRootFromManifestPath(input.manifestPath);
    const pluginRoot = resolvePluginRoot(input.manifestPath, input.manifest?.metadata?.pluginRoot);
    const resolved = resolvePluginStringSource(input.entry.source, { contentRoot, pluginRoot });
    return resolved.kind === 'directory' ? resolved.dir : null;
  } catch {
    return null;
  }
}

/**
 * 解析市场条目在本机可确定的目录版本。
 * @param input 市场清单路径/数据/条目，可指定已物化的安装目录
 * @returns 版本与本地目录
 */
export function resolveCatalogVersionForEntry(input: {
  manifestPath: string;
  manifest?: MarketplaceManifestData;
  entry: MarketplacePluginEntry;
  stagedDir?: string;
}): CatalogVersionResolution {
  const localDir = input.stagedDir ? path.resolve(input.stagedDir) : resolveLocalCatalogDir(input);
  const manifestVersion = localDir ? readPluginDirectoryVersion(localDir) : null;
  const entryVersion = typeof input.entry.version === 'string' && input.entry.version.trim()
    ? input.entry.version.trim()
    : null;
  // info 显式声明版本：预览与安装仍可回落 0.0.0，但自动更新守卫必须区分是否声明过
  const declaredVersion = manifestVersion ?? entryVersion;
  const version = declaredVersion ?? (localDir ? '0.0.0' : null);
  return { version, localDir, declared: declaredVersion !== null };
}
