/**
 * pluginClientRuntimeCache — 插件客户端入口解析的进程内缓存。
 *
 * 缓存高频只读数据，避免每次 RPC/端点请求重复读盘与模块解析：
 *   1. 插件目录客户端声明（键为目录，戳为清单候选文件集合）；
 *   2. 入口文件存在性与工件修订号（键为入口路径，戳为入口文件）；
 *   3. bundle 行包目录与行包 client 声明（键为已挂载行集合）;
 *   4. getClientEntries 响应快照（键为窗口，戳为清单/文件/工作区综合签名）；
 *   5. combo 组合脚本与客户端源码文本（按内容戳缓存）。
 *
 * 所有缓存均以 stat（mtimeMs + ctimeMs + size）判定失效，文件外部修改后下一次
 * 读取自动重建；bundle 行挂载/卸载时显式清理行相关缓存。
 */
import fs from 'node:fs';
import path from 'node:path';

import { computePluginArtifactRev, type PluginClientDeclaration } from './pluginClientManifestCore';
import type { PluginClientEntryView } from './pluginClientRuntime';
import { getSharedPluginState } from './sharedPluginState';

/** 带戳缓存值 */
export interface StampedValue<T> {
  /** 文件集合戳（路径 + mtime + ctime + size） */
  stamp: string;
  /** 缓存值 */
  value: T;
}

/** 入口文件状态 */
export interface EntryFileState {
  /** 是否为可分发文件 */
  valid: boolean;
  /** 工件修订号（stat 失败时缺省） */
  rev?: string;
}

/** bundle 行包解析描述 */
export interface BundleRowDescriptor {
  /** 行 id */
  id: string;
  /** 行包目录 */
  packageDir: string;
  /** 客户端声明 */
  declaration: PluginClientDeclaration;
}

/** getClientEntries 响应快照 */
export interface CachedClientEntriesResponse {
  /** 客户端入口清单 */
  entries: PluginClientEntryView[];
  /** 工作区根 */
  workspaceRoot: string | null;
}

/** combo 组合脚本缓存值 */
export interface CachedComboScript {
  /** 组合脚本全文 */
  script: string;
  /** 组合修订号（可为空串） */
  rev: string;
}

/** 行包 client 入口缓存值 */
export interface BundleEntryCacheEntry {
  /** 受影响文件清单（package.json 与入口文件，用于命中校验） */
  files: string[];
  /** 行 client 入口清单 */
  entries: PluginClientEntryView[];
}

/** 缓存状态（跨 chunk 共享单例） */
interface ClientRuntimeCacheState {
  /** 目录 → 客户端声明缓存 */
  declarations: Map<string, StampedValue<PluginClientDeclaration | null>>;
  /** 入口路径 → 文件状态缓存 */
  entryStates: Map<string, StampedValue<EntryFileState>>;
  /** 已挂载行集合签名 → 行包目录清单 */
  bundleDirs: Map<string, StampedValue<string[]>>;
  /** 已挂载行集合签名 → 行包解析描述 */
  bundleRows: Map<string, StampedValue<BundleRowDescriptor[]>>;
  /** 行集合签名 → 行包 client 入口清单 */
  bundleEntries: Map<string, { signature: string; value: BundleEntryCacheEntry }>;
  /** 安装目录视图键 → 单插件入口视图 */
  clientEntryViews: Map<string, { signature: string; view: PluginClientEntryView | null }>;
  /** 窗口键 → 入口响应快照 */
  clientEntries: Map<string, { signature: string; response: CachedClientEntriesResponse }>;
  /** 内容键 → 源码文本缓存 */
  fileSources: Map<string, StampedValue<string>>;
  /** 内容键 → 二进制资产缓存 */
  fileBuffers: Map<string, StampedValue<Buffer>>;
  /** 组合键 → 组合脚本缓存 */
  comboScripts: Map<string, StampedValue<CachedComboScript>>;
}

/** 共享缓存容器 */
const cacheState: ClientRuntimeCacheState = getSharedPluginState(
  'pluginClientRuntime.cache',
  () => ({
    declarations: new Map(),
    entryStates: new Map(),
    bundleDirs: new Map(),
    bundleRows: new Map(),
    bundleEntries: new Map(),
    clientEntryViews: new Map(),
    clientEntries: new Map(),
    fileSources: new Map(),
    fileBuffers: new Map(),
    comboScripts: new Map(),
  }),
);

/**
 * 规范化路径缓存键（Windows 大小写不敏感）
 *
 * @param target 原始路径
 * @returns 规范化键
 */
export function getNormalizedDirKey(target: string): string {
  const resolved = path.resolve(target);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * 读取单文件戳（缺失记为 missing）
 *
 * @param filePath 文件路径
 * @returns 文件戳字符串
 */
export function getFileStamp(filePath: string): string {
  try {
    const stat = fs.statSync(filePath);
    return `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
  } catch {
    return 'missing';
  }
}

/**
 * 拼接多个文件戳为集合戳
 *
 * @param files 文件路径集合
 * @returns 文件戳集合字符串
 */
export function buildFilesStamp(files: readonly string[]): string {
  return files.map((file) => `${path.resolve(file)}@${getFileStamp(file)}`).join('|');
}

/**
 * 查询带戳缓存，命中且戳一致时返回缓存值
 *
 * @param map 缓存表
 * @param key 缓存键
 * @param stamp 当前戳
 * @returns 命中返回值；未命中或戳变化返回 undefined
 */
export function getStampedValue<T>(
  map: Map<string, StampedValue<T>>,
  key: string,
  stamp: string,
): StampedValue<T> | undefined {
  const cached = map.get(key);
  return cached && cached.stamp === stamp ? cached : undefined;
}

/**
 * 写入带戳缓存条目
 *
 * @param map 缓存表
 * @param key 缓存键
 * @param stamp 当前戳
 * @param value 缓存值
 */
export function setStampedValue<T>(
  map: Map<string, StampedValue<T>>,
  key: string,
  stamp: string,
  value: T,
): void {
  map.set(key, { stamp, value });
}

/**
 * 读取入口文件状态（带缓存）
 *
 * @param entryFile 入口文件绝对路径
 * @returns 状态与当前文件戳
 */
export function readEntryFileState(entryFile: string): { state: EntryFileState; stamp: string } {
  const key = getNormalizedDirKey(entryFile);
  const stamp = getFileStamp(entryFile);
  const cached = getStampedValue(cacheState.entryStates, key, stamp);
  if (cached) {
    return { state: cached.value, stamp };
  }
  let valid = false;
  try {
    valid = fs.statSync(entryFile).isFile();
  } catch {
    valid = false;
  }
  const rev = valid ? computePluginArtifactRev(entryFile) : undefined;
  const state: EntryFileState = { valid, ...(rev ? { rev } : {}) };
  setStampedValue(cacheState.entryStates, key, stamp, state);
  return { state, stamp };
}

/**
 * 读取文件源码文本（带内容戳缓存）
 *
 * @param filePath 文件绝对路径
 * @returns 源码与当前文件戳
 */
export function readStampedFileSource(filePath: string): { source: string; stamp: string } {
  const key = getNormalizedDirKey(filePath);
  const stamp = getFileStamp(filePath);
  const cached = getStampedValue(cacheState.fileSources, key, stamp);
  if (cached) {
    return { source: cached.value, stamp };
  }
  const source = fs.readFileSync(filePath, 'utf8');
  setStampedValue(cacheState.fileSources, key, stamp, source);
  return { source, stamp };
}

/**
 * 读取二进制资产（带内容戳缓存）
 *
 * @param filePath 文件绝对路径
 * @returns 资产字节与当前文件戳
 */
export function readStampedFileBuffer(filePath: string): { buffer: Buffer; stamp: string } {
  const key = getNormalizedDirKey(filePath);
  const stamp = getFileStamp(filePath);
  const cached = getStampedValue(cacheState.fileBuffers, key, stamp);
  if (cached) {
    return { buffer: cached.value, stamp };
  }
  const buffer = fs.readFileSync(filePath);
  setStampedValue(cacheState.fileBuffers, key, stamp, buffer);
  return { buffer, stamp };
}

/** 读取目录声明缓存表 */
export function getDeclarationCacheMap(): Map<string, StampedValue<PluginClientDeclaration | null>> {
  return cacheState.declarations;
}

/** 读取入口状态缓存表 */
export function getEntryStateCacheMap(): Map<string, StampedValue<EntryFileState>> {
  return cacheState.entryStates;
}

/** 读取 bundle 行目录缓存表 */
export function getBundleDirsCacheMap(): Map<string, StampedValue<string[]>> {
  return cacheState.bundleDirs;
}

/** 读取 bundle 行描述缓存表 */
export function getBundleRowsCacheMap(): Map<string, StampedValue<BundleRowDescriptor[]>> {
  return cacheState.bundleRows;
}

/** 读取源码缓存表 */
export function getClientFileSourceCacheMap(): Map<string, StampedValue<string>> {
  return cacheState.fileSources;
}

/** 读取二进制资产缓存表 */
export function getClientFileBufferCacheMap(): Map<string, StampedValue<Buffer>> {
  return cacheState.fileBuffers;
}

/** 读取组合脚本缓存表 */
export function getComboScriptCacheMap(): Map<string, StampedValue<CachedComboScript>> {
  return cacheState.comboScripts;
}

/** 读取窗口入口响应缓存表 */
export function getClientEntriesResponseCacheMap(): Map<
  string,
  { signature: string; response: CachedClientEntriesResponse }
> {
  return cacheState.clientEntries;
}

/** 读取行包入口缓存表 */
export function getBundleEntriesCacheMap(): Map<
  string,
  { signature: string; value: BundleEntryCacheEntry }
> {
  return cacheState.bundleEntries;
}

/** 读取单插件视图缓存表 */
export function getClientEntryViewCacheMap(): Map<
  string,
  { signature: string; view: PluginClientEntryView | null }
> {
  return cacheState.clientEntryViews;
}

/** 使 bundle 行相关缓存失效（行挂载/卸载/重置时调用） */
export function invalidateBundleRowCaches(): void {
  cacheState.bundleDirs.clear();
  cacheState.bundleRows.clear();
  cacheState.bundleEntries.clear();
  cacheState.clientEntries.clear();
}

/** 使入口响应快照失效（插件变更广播时调用） */
export function invalidateClientEntriesResponseCache(): void {
  cacheState.clientEntries.clear();
}

/** 复位客户端入口解析缓存（测试专用） */
export function clearClientRuntimeCacheForTest(): void {
  cacheState.declarations.clear();
  cacheState.entryStates.clear();
  cacheState.bundleDirs.clear();
  cacheState.bundleRows.clear();
  cacheState.bundleEntries.clear();
  cacheState.clientEntryViews.clear();
  cacheState.clientEntries.clear();
  cacheState.fileSources.clear();
  cacheState.fileBuffers.clear();
  cacheState.comboScripts.clear();
}
