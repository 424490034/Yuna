/**
 * pluginClientModuleRegistry — 基于 Loader 条目的客户端模块增量注册表。
 *
 * 职责：
 *   1. 监听 Loader 条目变化（internal/plugin），按条目名收集 dirty 集合并微任务批量刷新
 *   2. 按包粒度 reconcile：解析包清单 dsh.client 声明，仅以文件 stat 计算版本号，
 *      元信息与版本未变时保留旧记录（不重复读源码）
 *   3. 对外提供稳定的客户端模块快照与按条目 id/名称查询，供入口组装与行缓存消费
 */
import { isDeepStrictEqual } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { Context } from '@deepseek-ai/cordis';

import { aiLogger } from '../../../../logger';
import {
  computePluginArtifactRev,
  parsePluginClientDeclaration,
  resolveDshClientEntryForPackage,
  type PluginClientDeclaration,
} from '../pluginClientManifestCore';
import { getSharedPluginState } from '../sharedPluginState';
import { SyncedConfigPublisher } from './syncedConfigPublisher';
import type { SyncedConfigValues } from './syncedConfigProjection';

/** 行包 package.json 解析锚点 */
const requireFromHere = createRequire(__filename);

/** 文件 stat 基线（判定入口工件是否变化） */
export interface ClientModuleArtifactBaseline {
  /** 入口文件绝对路径 */
  path: string;
  /** 修改时间 */
  mtimeMs: number;
  /** 变更时间 */
  ctimeMs: number;
  /** 字节大小 */
  size: number;
}

/** 客户端模块元信息（meta 变更即视为需要更新记录） */
export interface ClientModuleMeta {
  /** 包名 */
  packageName: string;
  /** 包目录 */
  packageDir: string;
  /** package.json 绝对路径 */
  packageJsonPath: string;
  /** 解析后的客户端声明 */
  declaration: PluginClientDeclaration;
  /** 客户端入口文件绝对路径 */
  clientPath: string;
}

/** 客户端模块条目的图行信息 */
export interface ClientModuleEntry {
  /** 包名（图行 id） */
  id: string;
  /** 入口相对路径 */
  entry: string;
  /** 入口工件修订号 */
  rev: string;
}

/** 已注册客户端模块记录 */
export interface PluginClientModuleRecord {
  /** 包名 */
  packageName: string;
  /** 所属 Loader 条目 id */
  loaderId: string;
  /** 所属 Loader 条目名 */
  loaderName: string;
  /** 来源键（条目名；同一条目重载不视为新来源） */
  sourceKey: string;
  /** 包元信息 */
  meta: ClientModuleMeta;
  /** 图行信息 */
  entry: ClientModuleEntry;
  /** 文件 stat 基线 */
  baseline: ClientModuleArtifactBaseline;
}

/** 来源描述（processOne 解析产物） */
interface ClientModuleSource {
  /** 条目名 */
  loaderName: string;
  /** 条目 id */
  loaderId: string;
  /** 来源键 */
  sourceKey: string;
  /** 解析出的包元信息 */
  meta: ClientModuleMeta;
}

/** Loader 条目最小形态（结构类型，避免耦合包类型面） */
interface LoaderEntryLike {
  /** 条目选项 */
  options?: { id?: unknown; name?: unknown };
  /** 条目 fiber（未激活可为空） */
  fiber?: unknown;
  /** 条目禁用标记 */
  disabled?: unknown;
}

/** Loader 服务最小形态 */
interface LoaderLike {
  /** 枚举全部条目（可选，测试替身可缺省） */
  entries?(): Iterable<unknown>;
}

/** 注册表构造选项 */
export interface PluginClientModuleRegistryOptions {
  /** 单包 reconcile 错误回调（缺省记录告警日志） */
  onError?: (error: Error) => void;
  /** 图记录变化回调 */
  onChanged?: () => void;
}

/** 注册表状态（跨 chunk 共享单例） */
interface RegistryState {
  /** 当前注册表实例 */
  registry?: PluginClientModuleRegistry;
  /** internal/plugin 监听注销函数 */
  disposeListener?: () => void;
}

/** 共享注册表状态 */
const sharedState: RegistryState = getSharedPluginState('pluginClientModuleRegistry.state', () => ({
  registry: undefined,
  disposeListener: undefined,
}));

/** 判断值是否为普通对象记录 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 规范化条目名/路径比较键 */
function normalizedKey(value: string): string {
  if (value.startsWith('file:')) {
    try {
      const resolved = path.resolve(fileURLToPath(value));
      return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    } catch {
      // info 非法 file URL 按原始字符串参与比较
    }
  }
  if (path.isAbsolute(value)) {
    const resolved = path.resolve(value);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  }
  return value;
}

/**
 * 沿目录向上查找最近的 package.json
 *
 * @param startDir 起始目录
 * @returns package.json 绝对路径；未找到为 null
 */
function findPackageJsonUpwards(startDir: string): string | null {
  let current = path.resolve(startDir);
  for (let depth = 0; depth < 8; depth += 1) {
    const candidate = path.join(current, 'package.json');
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // info 探测异常继续向上
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return null;
}

/**
 * 按条目名解析 package.json 绝对路径
 *
 * @param entryName Loader 条目名（绝对路径 / file URL / 裸包名）
 * @returns package.json 路径；无法解析为 null
 */
function resolvePackageJsonPath(entryName: string): string | null {
  if (entryName.startsWith('file:') || path.isAbsolute(entryName)) {
    let target: string;
    try {
      target = entryName.startsWith('file:') ? fileURLToPath(entryName) : path.resolve(entryName);
    } catch {
      return null;
    }
    let startDir = path.dirname(target);
    try {
      if (fs.statSync(target).isDirectory()) {
        startDir = target;
      }
    } catch {
      // info 文件不存在时按路径目录向上查找
    }
    return findPackageJsonUpwards(startDir);
  }
  try {
    return requireFromHere.resolve(`${entryName}/package.json`);
  } catch {
    return null;
  }
}

/**
 * 读取包清单并解析 dsh.client 声明
 *
 * @param entryName Loader 条目名
 * @returns 包元信息；无 web 客户端声明/不可解析为 null
 */
function resolveClientModuleMeta(entryName: string): ClientModuleMeta | null {
  const packageJsonPath = resolvePackageJsonPath(entryName);
  if (!packageJsonPath) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
  if (!isRecord(parsed)) {
    return null;
  }
  const packageDir = path.dirname(packageJsonPath);
  const packageName =
    typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : path.basename(packageDir);
  const dshRoot = parsed.dsh;
  const dshClient = isRecord(dshRoot) ? dshRoot.client : undefined;
  if (!isRecord(dshClient) || dshClient.platform !== 'web') {
    return null;
  }
  const declaration = parsePluginClientDeclaration({
    // info 入口解析含文件存在性兜底（声明入口 → plugin/client.js → lib/client.js）
    entry: resolveDshClientEntryForPackage(parsed, packageDir) ?? 'lib/client.js',
    slots: [],
    ...(Array.isArray(dshClient.inject) ? { inject: dshClient.inject } : {}),
    ...(Array.isArray(dshClient.external) ? { external: dshClient.external } : {}),
    ...(dshClient.immediately === true ? { immediately: true } : {}),
    ...(typeof dshClient.isolation === 'string' ? { isolation: dshClient.isolation } : {}),
  });
  if (!declaration) {
    return null;
  }
  return {
    packageName,
    packageDir,
    packageJsonPath,
    declaration,
    clientPath: path.resolve(packageDir, declaration.entry),
  };
}

/**
 * 捕获入口文件 stat 基线
 *
 * @param clientPath 入口文件绝对路径
 * @returns stat 基线
 */
function captureBaseline(clientPath: string): ClientModuleArtifactBaseline {
  const stat = fs.statSync(clientPath);
  return {
    path: clientPath,
    mtimeMs: stat.mtimeMs,
    ctimeMs: stat.ctimeMs,
    size: stat.size,
  };
}

/** 判断两份 meta 是否等价（仅比较决定图行的字段） */
function isSameMeta(current: ClientModuleMeta, next: ClientModuleMeta): boolean {
  return (
    current.packageName === next.packageName &&
    current.packageDir === next.packageDir &&
    current.packageJsonPath === next.packageJsonPath &&
    current.clientPath === next.clientPath &&
    isDeepStrictEqual(current.declaration, next.declaration)
  );
}

/** 判断两份图行是否等价 */
function isSameEntry(current: ClientModuleEntry, next: ClientModuleEntry): boolean {
  return (
    current.id === next.id &&
    current.entry === next.entry &&
    current.rev === next.rev
  );
}

/**
 * 拷贝注册记录（对外返回快照，避免调用方持有内部可变引用）
 *
 * @param record 内部记录
 * @returns 深拷贝快照
 */
function cloneRecord(record: PluginClientModuleRecord): PluginClientModuleRecord {
  return {
    ...record,
    meta: {
      ...record.meta,
      declaration: { ...record.meta.declaration, slots: [...record.meta.declaration.slots] },
    },
    entry: { ...record.entry },
    baseline: { ...record.baseline },
  };
}

/**
 * 客户端模块增量注册表
 *
 * 以 Loader 条目为唯一来源：条目变化只重算受影响包，未变化的包保留
 * 原记录与版本号，图记录变化时才通知订阅方重建视图。
 */
export class PluginClientModuleRegistry {
  /** 根 Context */
  private readonly ctx: Context;
  /** 错误回调 */
  private readonly onError: (error: Error) => void;
  /** 图变化回调 */
  private readonly onChanged: (() => void) | undefined;
  /** 包名 → 已注册记录 */
  private readonly table = new Map<string, PluginClientModuleRecord>();
  /** 来源键 → 来源描述 */
  private readonly sources = new Map<string, ClientModuleSource>();
  /** 待重算的条目名集合 */
  private readonly dirty = new Set<string>();
  /** 是否已排队微任务刷新 */
  private flushQueued = false;
  /** 重建监听器集合 */
  private readonly rebuildListeners = new Set<(id: string, rev: string) => void>();
  /** 图变化监听器集合 */
  private readonly graphListeners = new Set<() => void>();
  /** Loader 事件退订函数 */
  private readonly disposeListener: (() => void) | undefined;
  /** 浏览器同步配置发布器 */
  private readonly configPublisher: SyncedConfigPublisher;

  /**
   * 构造注册表并订阅 Loader 条目事件
   *
   * @param ctx 根 Context
   * @param options 可选回调
   */
  constructor(ctx: Context, options?: PluginClientModuleRegistryOptions) {
    this.ctx = ctx;
    this.onError = options?.onError ?? ((error) => aiLogger.warn(`[cordis] client module reconcile failed: ${error.message}`));
    this.onChanged = options?.onChanged;
    const events = ctx as unknown as {
      on?: (name: string, listener: (fiber: unknown) => void) => (() => void) | undefined;
    };
    this.disposeListener = events.on?.('internal/plugin', (fiber: unknown) => {
      const entry = isRecord(fiber) ? fiber.entry : undefined;
      const entryName = isRecord(entry) && isRecord(entry.options) ? entry.options.name : undefined;
      if (typeof entryName !== 'string' || !entryName) {
        return;
      }
      this.markDirty(entryName);
    });
    // info volatile 配置变化重发布图（值仅变化时才回调）；初始条目枚举失败按空集合启动
    let initialEntries: LoaderEntryLike[] = [];
    try {
      initialEntries = this.snapshotEntries(this.getLoader());
    } catch {
      initialEntries = [];
    }
    this.configPublisher = new SyncedConfigPublisher(
      ctx,
      initialEntries.filter((entry) => entry.fiber !== undefined) as never,
      () => {
        this.notifyGraphChanged();
      },
    );
  }

  /**
   * 标记条目名为 dirty（合并同轮变更）
   *
   * @param entryName Loader 条目名
   */
  markDirty(entryName: string): void {
    this.dirty.add(entryName);
    if (this.flushQueued) {
      return;
    }
    this.flushQueued = true;
    queueMicrotask(() => {
      this.flushQueued = false;
      this.flush((error) => this.onError(error));
    });
  }

  /**
   * 读取 Loader 当前条目并同步刷新全部（启动初始扫描）
   *
   * @returns 本次 reconcile 收集的错误列表
   */
  flushAll(): Error[] {
    const errors: Error[] = [];
    const loader = this.getLoader();
    let entries: LoaderEntryLike[];
    try {
      entries = this.snapshotEntries(loader);
    } catch (error) {
      const normalized = error instanceof Error ? error : new Error(String(error));
      errors.push(normalized);
      return errors;
    }
    for (const entry of entries) {
      const name = this.readEntryName(entry);
      if (name) {
        this.dirty.add(name);
      }
    }
    this.flush((error) => errors.push(error));
    return errors;
  }

  /**
   * 执行一次 dirty 刷新
   *
   * @param onError 错误收集回调
   */
  flush(onError: (error: Error) => void): void {
    if (this.dirty.size === 0) {
      return;
    }
    const loader = this.getLoader();
    let entries: LoaderEntryLike[];
    try {
      entries = this.snapshotEntries(loader);
    } catch (error) {
      // info 条目不完整时保留已发布表，仅消费本轮 dirty
      this.dirty.clear();
      onError(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    const entriesByName = new Map<string, LoaderEntryLike[]>();
    for (const entry of entries) {
      const name = this.readEntryName(entry);
      if (!name) {
        continue;
      }
      const bucket = entriesByName.get(name);
      if (bucket) {
        bucket.push(entry);
      } else {
        entriesByName.set(name, [entry]);
      }
    }
    let changed = false;
    for (const entryName of [...this.dirty]) {
      this.dirty.delete(entryName);
      try {
        if (this.processOne(entryName, entriesByName.get(entryName) ?? [], onError)) {
          changed = true;
        }
      } catch (error) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    }
    // info 表行变化或首次扫描后重算同步配置（apply 不触发 changed 回调，图变化由表通知承载）
    this.syncSyncedConfig();
    if (!changed) {
      return;
    }
    this.notifyGraphChanged();
  }

  /**
   * 按当前表记录同步浏览器配置值
   */
  private syncSyncedConfig(): void {
    const rows: Array<{ id: string; config?: unknown }> = [];
    const records = new Map<string, { loaderName: string }>();
    for (const record of this.table.values()) {
      rows.push({ id: record.packageName });
      records.set(record.packageName, { loaderName: record.loaderName });
    }
    try {
      this.configPublisher.apply(rows, records);
    } catch (error) {
      aiLogger.warn(
        `[cordis] synced config apply failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * 读取指定包名当前的浏览器同步配置值
   *
   * @param packageName 包名
   * @returns 同步值；无同步字段或未登记 undefined
   */
  getSyncedConfig(packageName: string): SyncedConfigValues | undefined {
    return this.configPublisher.get(packageName);
  }

  /**
   * 按 Loader 条目名读取浏览器同步配置值
   *
   * @param loaderName Loader 条目名
   * @returns 同步值；未命中 undefined
   */
  getSyncedConfigByLoaderName(loaderName: string): SyncedConfigValues | undefined {
    const record = this.findByLoaderName(loaderName);
    return record ? this.configPublisher.get(record.packageName) : undefined;
  }

  /**
   * 列出全部已发布同步配置（包名 → 值）
   *
   * @returns 同步配置映射
   */
  listSyncedConfigs(): Map<string, SyncedConfigValues | undefined> {
    return this.configPublisher.getValues();
  }

  /**
   * 处理单个条目名对应的全部来源
   *
   * @param entryName 条目名
   * @param entries 本轮同条目名条目
   * @param onError 错误回调
   * @returns 表记录是否发生变化
   */
  private processOne(
    entryName: string,
    entries: readonly LoaderEntryLike[],
    onError: (error: Error) => void,
  ): boolean {
    const nextSources = new Map<string, ClientModuleSource>();
    for (const entry of entries) {
      if (entry.fiber === undefined || entry.disabled === true) {
        continue;
      }
      if (!entry.options || typeof entry.options.name !== 'string') {
        continue;
      }
      let meta: ClientModuleMeta | null;
      try {
        meta = resolveClientModuleMeta(entry.options.name);
      } catch (error) {
        onError(error instanceof Error ? error : new Error(String(error)));
        continue;
      }
      if (!meta) {
        continue;
      }
      const loaderId = typeof entry.options.id === 'string' ? entry.options.id : entry.options.name;
      const sourceKey = entry.options.name;
      nextSources.set(sourceKey, {
        loaderName: entryName,
        loaderId,
        sourceKey,
        meta,
      });
    }
    const affectedPackages = new Set<string>();
    for (const [sourceKey, source] of this.sources) {
      if (source.loaderName !== entryName) {
        continue;
      }
      affectedPackages.add(source.meta.packageName);
      if (!nextSources.has(sourceKey)) {
        this.sources.delete(sourceKey);
      }
    }
    for (const [sourceKey, source] of nextSources) {
      affectedPackages.add(source.meta.packageName);
      this.sources.set(sourceKey, source);
    }
    let changed = false;
    for (const packageName of affectedPackages) {
      try {
        if (this.reconcilePackage(packageName)) {
          changed = true;
        }
      } catch (error) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    }
    return changed;
  }

  /**
   * 按包名 reconcile 表记录
   *
   * @param packageName 包名
   * @returns 表记录是否发生变化
   */
  reconcilePackage(packageName: string): boolean {
    const matched: ClientModuleSource[] = [];
    for (const source of this.sources.values()) {
      if (source.meta.packageName === packageName) {
        matched.push(source);
      }
    }
    // info 同一包目录的多个活跃行共享一份包级客户端声明（如插件主入口与 bundle 子行），
    //      按包目录去重；仅不同目录解析出同名包才视为来源冲突
    const byPackageDir = new Map<string, ClientModuleSource>();
    for (const source of matched) {
      const dirKey = normalizedKey(source.meta.packageDir);
      if (!byPackageDir.has(dirKey)) {
        byPackageDir.set(dirKey, source);
      }
    }
    if (byPackageDir.size > 1) {
      const locations = matched.map((source) => `${source.loaderName} (${source.meta.packageDir})`).join(', ');
      throw new Error(`client module package "${packageName}" resolved from multiple active Loader sources: ${locations}`);
    }
    const source = [...byPackageDir.values()][0];
    if (!source) {
      return this.table.delete(packageName);
    }
    const baseline = captureBaseline(source.meta.clientPath);
    const rev = computePluginArtifactRev(source.meta.clientPath);
    if (!rev) {
      throw new Error(`client module package "${packageName}" client artifact unavailable: ${source.meta.clientPath}`);
    }
    const nextEntry: ClientModuleEntry = {
      id: packageName,
      entry: source.meta.declaration.entry,
      rev,
    };
    const current = this.table.get(packageName);
    const unchanged =
      current !== undefined &&
      current.sourceKey === source.sourceKey &&
      current.loaderName === source.loaderName &&
      isSameMeta(current.meta, source.meta) &&
      isSameEntry(current.entry, nextEntry);
    if (unchanged) {
      return false;
    }
    this.table.set(packageName, {
      packageName,
      loaderId: source.loaderId,
      loaderName: source.loaderName,
      sourceKey: source.sourceKey,
      meta: source.meta,
      entry: nextEntry,
      baseline,
    });
    return true;
  }

  /**
   * 工件重建后刷新版本号（版本未变时空操作）
   *
   * @param packageName 包名
   * @returns 当前版本号；未知包为 undefined
   */
  rebuilt(packageName: string): string | undefined {
    const record = this.table.get(packageName);
    if (!record) {
      return undefined;
    }
    const baseline = captureBaseline(record.meta.clientPath);
    const rev = computePluginArtifactRev(record.meta.clientPath);
    if (!rev || rev === record.entry.rev) {
      return record.entry.rev;
    }
    record.baseline = baseline;
    record.entry = { ...record.entry, rev };
    for (const listener of this.rebuildListeners) {
      try {
        listener(packageName, rev);
      } catch (error) {
        aiLogger.warn(`[cordis] rebuild listener failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    this.notifyGraphChanged();
    return rev;
  }

  /** 读取当前全部注册记录（表顺序） */
  list(): PluginClientModuleRecord[] {
    return [...this.table.values()].map((record) => cloneRecord(record));
  }

  /**
   * 按 Loader 条目 id 查询记录
   *
   * @param loaderId Loader 条目 id
   * @returns 记录副本；未命中为 undefined
   */
  findByLoaderId(loaderId: string): PluginClientModuleRecord | undefined {
    for (const record of this.table.values()) {
      if (record.loaderId === loaderId) {
        return cloneRecord(record);
      }
    }
    return undefined;
  }

  /**
   * 按条目名（模块路径/包名）查询记录
   *
   * @param entryName Loader 条目名
   * @returns 记录副本；未命中为 undefined
   */
  findByLoaderName(entryName: string): PluginClientModuleRecord | undefined {
    const target = normalizedKey(entryName);
    for (const record of this.table.values()) {
      if (normalizedKey(record.loaderName) === target) {
        return cloneRecord(record);
      }
    }
    return undefined;
  }

  /** 订阅图变化（返回注销函数） */
  onGraphChanged(listener: () => void): () => void {
    this.graphListeners.add(listener);
    return () => {
      this.graphListeners.delete(listener);
    };
  }

  /** 订阅工件重建（返回注销函数） */
  onRebuilt(listener: (id: string, rev: string) => void): () => void {
    this.rebuildListeners.add(listener);
    return () => {
      this.rebuildListeners.delete(listener);
    };
  }

  /** 清空全部状态（dispose 用） */
  dispose(): void {
    this.disposeListener?.();
    this.configPublisher.dispose();
    this.dirty.clear();
    this.sources.clear();
    this.table.clear();
    this.rebuildListeners.clear();
    this.graphListeners.clear();
  }

  /** 通知图记录变化 */
  private notifyGraphChanged(): void {
    this.onChanged?.();
    for (const listener of this.graphListeners) {
      try {
        listener();
      } catch (error) {
        aiLogger.warn(`[cordis] graph listener failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  /** 读取 Loader 服务 */
  private getLoader(): LoaderLike | undefined {
    return (this.ctx as unknown as { loader?: LoaderLike }).loader;
  }

  /** 读取条目名 */
  private readEntryName(entry: LoaderEntryLike): string | undefined {
    const name = entry.options?.name;
    return typeof name === 'string' && name ? name : undefined;
  }

  /** 读取 Loader 条目快照（无 entries() 时为空） */
  private snapshotEntries(loader: LoaderLike | undefined): LoaderEntryLike[] {
    if (!loader || typeof loader.entries !== 'function') {
      return [];
    }
    const snapshot: LoaderEntryLike[] = [];
    for (const entry of loader.entries()) {
      if (isRecord(entry)) {
        snapshot.push(entry as LoaderEntryLike);
      }
    }
    return snapshot;
  }
}

/**
 * 启动客户端模块注册表（幂等；已启动同 Context 时复用）
 *
 * @param ctx 根 Context
 * @returns 注册表实例
 */
export function startPluginClientModuleRegistry(ctx: Context): PluginClientModuleRegistry {
  if (sharedState.registry) {
    return sharedState.registry;
  }
  const registry = new PluginClientModuleRegistry(ctx);
  sharedState.registry = registry;
  const errors = registry.flushAll();
  for (const error of errors) {
    aiLogger.warn(`[cordis] client module initial reconcile failed: ${error.message}`);
  }
  return registry;
}

/**
 * 读取当前注册表（未启动为 undefined）
 *
 * @returns 注册表实例
 */
export function getPluginClientModuleRegistry(): PluginClientModuleRegistry | undefined {
  return sharedState.registry;
}

/**
 * 当前全部客户端模块记录快照（未启动返回空数组）
 *
 * @returns 记录清单
 */
export function listPluginClientModules(): PluginClientModuleRecord[] {
  return sharedState.registry?.list() ?? [];
}

/**
 * 按 Loader 条目 id 查询客户端模块记录
 *
 * @param loaderId Loader 条目 id
 * @returns 记录；未启动或未命中为 undefined
 */
export function findPluginClientModuleByLoaderId(loaderId: string): PluginClientModuleRecord | undefined {
  return sharedState.registry?.findByLoaderId(loaderId);
}

/**
 * 按 Loader 条目名查询客户端模块记录
 *
 * @param entryName Loader 条目名
 * @returns 记录；未启动或未命中为 undefined
 */
export function findPluginClientModuleByLoaderName(entryName: string): PluginClientModuleRecord | undefined {
  return sharedState.registry?.findByLoaderName(entryName);
}

/**
 * 停止并释放注册表（runtime dispose 时调用）
 */
export function stopPluginClientModuleRegistry(): void {
  sharedState.disposeListener?.();
  sharedState.disposeListener = undefined;
  sharedState.registry?.dispose();
  sharedState.registry = undefined;
}
