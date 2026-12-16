/**
 * marketplaceStore — known-marketplaces 缓存体系（市场记录持久化 + 托管路径保护）
 *
 * 职责：
 *   1. 市场记录持久化（electron-store 独立存储；含 source/lastSyncedAt）
 *   2. 添加（远程源替换式落缓存目录）、刷新（含清单名称变更检测与记录迁移）、移除
 *   3. 托管路径删除保护（ensureManagedRemoval 仅允许删除缓存根内的路径）
 *   4. 一期旧快照（本地目录市场）的惰性迁移入口
 */
import path from 'node:path';
import fs from 'node:fs';
import { app } from 'electron';
import Store from 'electron-store';
import { StoreStorageKey } from '../../../../consts';
import {
  readJsonFile, resolveMarketplaceManifestPathSync, safeRemove, writeJsonAtomic } from './pluginFs';
import { invalidateMarketplaceCatalogCache } from './marketplaceCatalogCache';
import {
  copyPathReplacing,
  materializeMarketplaceSourceToTemp,
  parseMarketplaceInput,
  sanitizeSlug,
  type MarketplaceSource,
} from './marketplaceSources';

/** 已知市场条目（source.kind 决定刷新/删除行为） */
export interface KnownMarketplaceEntry {
  /** 市场名（清单 name，唯一键） */
  name: string;
  /** 市场源 */
  source: MarketplaceSource;
  /** 内容位置（缓存目录/清单文件；本地源为原始路径） */
  installLocation: string;
  /** 清单文件绝对路径 */
  manifestPath: string;
  /** 最近同步时间（ISO 8601） */
  lastSyncedAt: string;
  /** 添加时间戳（兼容一期旧记录） */
  addedAt: number;
}

/** 已知市场集合（市场名 → 条目） */
type KnownMarketplacesMap = Record<string, KnownMarketplaceEntry>;

/** 一期旧市场记录（本地目录市场） */
export interface LegacyMarketplaceRecord {
  /** 市场名 */
  name: string;
  /** 市场根目录 */
  rootDir: string;
  /** 清单路径 */
  manifestPath: string;
  /** 添加时间 */
  addedAt: number;
}

/** 市场记录存储（独立 electron-store 文件） */
const marketplaceStore = new Store<Record<string, unknown>>({
  name: 'ide-yuna-marketplaces',
});

/** 刷新结果（renamed 存在时表示清单 name 变化并已迁移记录） */
export interface RefreshMarketplaceResult {
  /** 刷新后的市场名（名称变更时为新名） */
  name: string;
  /** 原市场名（仅名称变更时返回） */
  renamedFrom?: string;
}

/** 远程市场缓存根（userData/yuna-plugin-marketplaces） */
function getMarketplaceCacheRoot(): string {
  const root = path.join(app.getPath('userData'), 'yuna-plugin-marketplaces');
  fs.mkdirSync(root, { recursive: true });
  return root;
}

/** 读取全部已知市场 */
export function loadKnownMarketplaces(): KnownMarketplacesMap {
  const raw = marketplaceStore.get(StoreStorageKey.IdeYunaMarketplaceStore) as KnownMarketplacesMap | undefined;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw;
  }
  // info 兼容：老版本曾以 JSON 文件存储的场景不存在；缺省空表
  return {};
}

/** 持久化已知市场（写入后使市场清单解析缓存失效） */
function saveKnownMarketplaces(data: KnownMarketplacesMap): void {
  marketplaceStore.set(StoreStorageKey.IdeYunaMarketplaceStore, data as unknown as Record<string, unknown>);
  invalidateMarketplaceCatalogCache();
}

/** 校验清单结构（缺 name/plugins 视为非法） */
function assertMarketplaceManifest(manifestPath: string, label: string): { name: string; pluginCount: number } {
  const raw = readJsonFile<{ name?: unknown; plugins?: unknown }>(manifestPath);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Marketplace "${label}" is not a JSON object.`);
  }
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) {
    throw new Error(`Marketplace "${label}" is missing a valid "name".`);
  }
  if (!Array.isArray(raw.plugins)) {
    throw new Error(`Marketplace "${name}" is missing a valid "plugins" array.`);
  }
  return { name, pluginCount: raw.plugins.length };
}

/** 远程源的最终缓存位置（本地源返回 null 表示原位使用） */
function finalMarketplaceLocation(source: MarketplaceSource, marketplaceName: string): string | null {
  if (source.kind === 'directory' || source.kind === 'file') {
    return null;
  }
  const root = getMarketplaceCacheRoot();
  if (source.kind === 'url') {
    return path.join(root, `${sanitizeSlug(marketplaceName)}.json`);
  }
  return path.join(root, sanitizeSlug(marketplaceName));
}

/** 远程缓存位置的清单定位（直链源缓存为单个 json 文件，直接视为清单本身） */
function resolveCachedManifestPathSync(source: MarketplaceSource, cachedLocation: string): string | null {
  if (source.kind === 'url') {
    try {
      return fs.existsSync(cachedLocation) && fs.statSync(cachedLocation).isFile() ? cachedLocation : null;
    } catch {
      return null;
    }
  }
  return resolveMarketplaceManifestPathSync(cachedLocation);
}

/** 托管路径删除保护：仅允许删除缓存根内的路径 */
export function ensureManagedRemoval(targetPath: string): void {
  const cacheRoot = getMarketplaceCacheRoot();
  const resolved = path.resolve(targetPath);
  const rel = path.relative(path.resolve(cacheRoot), resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Refusing to remove unmanaged path: ${resolved}`);
  }
  safeRemove(resolved);
}

/** 一期旧快照惰性迁移（同名市场跳过；迁移成功返回迁移数） */
export function migrateLegacyMarketplaces(records: LegacyMarketplaceRecord[]): number {
  if (!Array.isArray(records) || records.length === 0) {
    return 0;
  }
  const config = loadKnownMarketplaces();
  let migrated = 0;
  for (const record of records) {
    if (!record?.name || config[record.name]) {
      continue;
    }
    const source: MarketplaceSource = { kind: 'directory', path: path.resolve(record.rootDir), raw: record.rootDir };
    config[record.name] = {
      name: record.name,
      source,
      installLocation: path.resolve(record.rootDir),
      manifestPath: record.manifestPath,
      lastSyncedAt: new Date(record.addedAt || Date.now()).toISOString(),
      addedAt: record.addedAt || Date.now(),
    };
    migrated += 1;
  }
  if (migrated > 0) {
    saveKnownMarketplaces(config);
  }
  return migrated;
}

/** 添加市场（五种源；同名替换式更新，旧远程缓存目录清理） */
export async function addMarketplaceFromInput(input: string): Promise<{ name: string; replaced: boolean }> {
  const source = await parseMarketplaceInput(input);
  const materialized = await materializeMarketplaceSourceToTemp(source);
  try {
    const { name: marketplaceName } = assertMarketplaceManifest(materialized.manifestPath, materialized.manifestPath);
    const config = loadKnownMarketplaces();
    const previous = config[marketplaceName];
    const finalLocation = finalMarketplaceLocation(source, marketplaceName);
    let installLocation = materialized.installLocation;
    let manifestPath = materialized.manifestPath;

    // info 远程源需要替换式落缓存（本地源原位使用）
    if (finalLocation) {
      copyPathReplacing(materialized.installLocation, finalLocation);
      installLocation = finalLocation;
      const resolvedManifestPath = resolveCachedManifestPathSync(source, finalLocation);
      if (!resolvedManifestPath) {
        throw new Error(`Marketplace manifest not found after caching: ${finalLocation}`);
      }
      manifestPath = resolvedManifestPath;
    }

    config[marketplaceName] = {
      name: marketplaceName,
      source,
      installLocation,
      manifestPath,
      lastSyncedAt: new Date().toISOString(),
      addedAt: previous?.addedAt ?? Date.now(),
    };
    saveKnownMarketplaces(config);

    // info 同名替换且旧位置变化时清理旧托管缓存（本地源不删）
    if (
      previous &&
      previous.installLocation !== installLocation &&
      previous.source.kind !== 'directory' &&
      previous.source.kind !== 'file'
    ) {
      ensureManagedRemoval(previous.installLocation);
    }

    return { name: marketplaceName, replaced: Boolean(previous) };
  } finally {
    materialized.cleanup();
  }
}

/** 添加本地目录市场（一期入口兼容；本质为 directory 源） */
export async function addLocalDirectoryMarketplace(inputPath: string): Promise<{ name: string; replaced: boolean }> {
  const abs = path.resolve(inputPath);
  const materialized = await materializeMarketplaceSourceToTemp({ kind: 'directory', path: abs, raw: abs });
  try {
    const { name: marketplaceName } = assertMarketplaceManifest(materialized.manifestPath, abs);
    const config = loadKnownMarketplaces();
    const previous = config[marketplaceName];
    config[marketplaceName] = {
      name: marketplaceName,
      source: { kind: 'directory', path: abs, raw: abs },
      installLocation: abs,
      manifestPath: materialized.manifestPath,
      lastSyncedAt: new Date().toISOString(),
      addedAt: previous?.addedAt ?? Date.now(),
    };
    saveKnownMarketplaces(config);
    return { name: marketplaceName, replaced: Boolean(previous) };
  } finally {
    materialized.cleanup();
  }
}

/** 刷新单个市场（远程源重新物化；清单 name 变化时迁移记录并返回 renamedFrom） */
export async function refreshMarketplaceByName(name: string): Promise<RefreshMarketplaceResult> {
  const config = loadKnownMarketplaces();
  const entry = config[name];
  if (!entry) {
    throw new Error(`Marketplace not found: ${name}`);
  }
  if (entry.source.kind === 'directory' || entry.source.kind === 'file') {
    // info 本地源：重定位清单（可能被移动/重命名）
    const manifestPath = resolveMarketplaceManifestPathSync(entry.installLocation);
    if (!manifestPath) {
      throw new Error(`Marketplace manifest not found under: ${entry.installLocation}`);
    }
    const { name: refreshedName } = assertMarketplaceManifest(manifestPath, manifestPath);
    const nextEntry: KnownMarketplaceEntry = { ...entry, manifestPath, lastSyncedAt: new Date().toISOString() };
    if (refreshedName === name) {
      config[name] = nextEntry;
      saveKnownMarketplaces(config);
      return { name };
    }
    // info 本地市场清单改名：迁移记录键
    delete config[name];
    config[refreshedName] = { ...nextEntry, name: refreshedName };
    saveKnownMarketplaces(config);
    return { name: refreshedName, renamedFrom: name };
  }

  const materialized = await materializeMarketplaceSourceToTemp(entry.source);
  try {
    const { name: refreshedName } = assertMarketplaceManifest(materialized.manifestPath, materialized.manifestPath);
    if (refreshedName === name) {
      copyPathReplacing(materialized.installLocation, entry.installLocation);
      const manifestPath = resolveCachedManifestPathSync(entry.source, entry.installLocation);
      if (!manifestPath) {
        throw new Error(`Marketplace manifest missing after refresh: ${entry.installLocation}`);
      }
      config[name] = { ...entry, manifestPath, lastSyncedAt: new Date().toISOString() };
      saveKnownMarketplaces(config);
      return { name };
    }

    // info 远程市场清单改名：按新名重新落缓存，旧托管路径清理
    const newLocation = finalMarketplaceLocation(entry.source, refreshedName);
    if (!newLocation) {
      throw new Error(`Marketplace "${refreshedName}" has no managed cache location.`);
    }
    copyPathReplacing(materialized.installLocation, newLocation);
    const manifestPath = resolveCachedManifestPathSync(entry.source, newLocation);
    if (!manifestPath) {
      throw new Error(`Marketplace manifest missing after rename: ${newLocation}`);
    }
    delete config[name];
    config[refreshedName] = {
      name: refreshedName,
      source: entry.source,
      installLocation: newLocation,
      manifestPath,
      lastSyncedAt: new Date().toISOString(),
      addedAt: entry.addedAt,
    };
    saveKnownMarketplaces(config);
    ensureManagedRemoval(entry.installLocation);
    return { name: refreshedName, renamedFrom: name };
  } finally {
    materialized.cleanup();
  }
}

/** 刷新全部市场（单个失败不中断；返回市场名数组与改名映射） */
export async function refreshAllMarketplaces(): Promise<{ names: string[]; renamed: Array<{ from: string; to: string }> }> {
  const names = Object.values(loadKnownMarketplaces()).map((entry) => entry.name);
  const renamed: Array<{ from: string; to: string }> = [];
  for (const name of names) {
    try {
      const result = await refreshMarketplaceByName(name);
      if (result.renamedFrom && result.renamedFrom !== result.name) {
        renamed.push({ from: result.renamedFrom, to: result.name });
      }
    } catch {
      // info 单个市场刷新失败不阻断其余市场
    }
  }
  return { names: Object.keys(loadKnownMarketplaces()), renamed };
}

/** 移除市场（远程源同时删除托管缓存路径） */
export async function removeMarketplaceByName(name: string): Promise<boolean> {
  const config = loadKnownMarketplaces();
  const entry = config[name];
  if (!entry) {
    return false;
  }
  delete config[name];
  saveKnownMarketplaces(config);
  if (entry.source.kind !== 'directory' && entry.source.kind !== 'file') {
    ensureManagedRemoval(entry.installLocation);
  }
  return true;
}

/** 写入原子 JSON（供缓存目录内清单落盘复用） */
export { writeJsonAtomic };
