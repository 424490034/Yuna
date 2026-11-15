import { existsSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import semver from 'semver';
import { parseExternalManifest } from './external/manifestValidator';
import { isInside } from './external/paths';
import { MAX_MANIFEST_BYTES } from './external/security';
import type {
  DownloadPluginMarketplaceItem,
  DownloadPluginMarketplaceResult,
  DownloadPluginMarketplaceWarning,
  ScanDownloadPluginMarketplaceOptions,
} from './marketplaceTypes';

/** 官方插件目录相对资源根路径 */
const OFFICIAL_ROOT_SEGMENTS = [
  'resources',
  'download-plugins',
  'official',
] as const;

/** 插件清单文件名 */
const MANIFEST_FILE = 'plugin.json';

/** 读取打包资源根路径 */
const readResourcesPath = (): string => {
  const resourcesPath = (
    process as unknown as { resourcesPath?: unknown }
  ).resourcesPath;
  return typeof resourcesPath === 'string' ? resourcesPath : '';
};

/**
 * 解析官方插件目录
 * 优先随包资源目录，开发态回退到工作区资源目录
 * @returns 官方插件目录绝对路径
 */
export const resolveOfficialPluginRoot = (): string => {
  const resourcesPath = readResourcesPath();
  if (resourcesPath) {
    const packagedRoot = path.resolve(
      resourcesPath,
      ...OFFICIAL_ROOT_SEGMENTS,
    );
    if (existsSync(packagedRoot)) {
      return packagedRoot;
    }
  }
  return path.resolve(process.cwd(), ...OFFICIAL_ROOT_SEGMENTS);
};

/**
 * 读取插件清单 JSON
 * @param manifestPath 清单路径
 * @returns 原始清单值
 */
const readManifestJson = async (manifestPath: string): Promise<unknown> => {
  const stat = await fsp.stat(manifestPath);
  if (stat.size > MAX_MANIFEST_BYTES) {
    throw new Error('plugin.json 体积超过限制');
  }
  const raw = await fsp.readFile(manifestPath, 'utf8');
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new Error('plugin.json 不是合法的 JSON');
  }
};

/**
 * 构造警告
 * @param packagePath 插件包路径
 * @param error 异常
 * @returns 警告条目
 */
const toWarning = (
  packagePath: string,
  error: unknown,
): DownloadPluginMarketplaceWarning => ({
  packagePath,
  message: error instanceof Error ? error.message : String(error),
});

/**
 * 扫描官方插件市场
 * @param options 扫描参数
 * @returns 市场条目与警告
 */
export const scanDownloadPluginMarketplace = async (
  options: ScanDownloadPluginMarketplaceOptions = {},
): Promise<DownloadPluginMarketplaceResult> => {
  const officialRoot = path.resolve(
    options.officialRoot ?? resolveOfficialPluginRoot(),
  );
  const registry = options.registry;
  const items: DownloadPluginMarketplaceItem[] = [];
  const warnings: DownloadPluginMarketplaceWarning[] = [];

  const entries = await fsp
    .readdir(officialRoot, { withFileTypes: true })
    .catch((error: unknown) => error);
  if (!Array.isArray(entries)) {
    return {
      items,
      warnings: [toWarning(officialRoot, entries)],
    };
  }

  const sortedEntries = [...entries].sort((left, right) =>
    left.name.localeCompare(right.name),
  );
  const seenIds = new Set<string>();

  for (const entry of sortedEntries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) {
      continue;
    }
    const packagePath = path.resolve(officialRoot, entry.name);
    if (packagePath === officialRoot || !isInside(officialRoot, packagePath)) {
      warnings.push(toWarning(packagePath, new Error('插件包路径越界')));
      continue;
    }
    try {
      const stat = await fsp.lstat(packagePath);
      if (stat.isSymbolicLink()) {
        throw new Error('官方插件包禁止使用符号链接');
      }
      if (!stat.isDirectory()) {
        continue;
      }
      const rawManifest = await readManifestJson(
        path.join(packagePath, MANIFEST_FILE),
      );
      const manifest = parseExternalManifest(rawManifest);
      if (seenIds.has(manifest.id)) {
        throw new Error(`官方插件标识重复：${manifest.id}`);
      }
      seenIds.add(manifest.id);
      const installedVersion = registry?.getManifest(manifest.id)?.version;
      const updateAvailable = installedVersion
        ? semver.gt(manifest.version, installedVersion)
        : false;
      const item: DownloadPluginMarketplaceItem = {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        description: manifest.description,
        author: manifest.author,
        packagePath,
        tags: [...manifest.hooks],
        marketplaceSource: 'bundled',
        channel: 'stable',
        builtinInstalled: Boolean(installedVersion),
        updateAvailable,
      };
      if (installedVersion) {
        item.installedVersion = installedVersion;
      }
      items.push(item);
    } catch (error) {
      warnings.push(toWarning(packagePath, error));
    }
  }

  items.sort((left, right) => left.id.localeCompare(right.id));
  return { items, warnings };
};

export type {
  DownloadPluginMarketplaceItem,
  DownloadPluginMarketplaceResult,
  DownloadPluginMarketplaceWarning,
  ScanDownloadPluginMarketplaceOptions,
} from './marketplaceTypes';
