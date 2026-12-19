/**
 * cordisModuleReload — cordis 插件模块重载缓存与依赖追踪。
 *
 * 职责：
 *   1. 记录入口模块的静态本地依赖（重载时定位受影响入口）
 *   2. 以进程内解析 hook 给变更文件注入版本查询参数，使 Node ESM / CJS 重新求值
 *   3. 事务支持：prepare 返回 rollback（回退版本表与 require 缓存备份）与 commit
 *
 * 约束：
 *   - 只处理本地 file 模块，裸包名与内置模块不参与
 *   - 解析 hook 不可用时降级为仅入口带版本参数（不阻断加载）
 */
import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { aiLogger } from '../../../../logger';
import { getSharedPluginState } from '../sharedPluginState';
import type { CordisModuleLoader } from './cordisRuntime.types';

/** 本模块的 require 构造器（访问 CJS 模块缓存） */
const nodeRequire = createRequire(__filename);

/** 版本注入最多保留的路径数（避免长期运行无限增长） */
const MAX_REVISION_PATHS = 2000;

/** 静态依赖收集上限（防异常大图递归） */
const MAX_DEPENDENCY_DEPTH = 200;

/** 模块重载全局状态（跨 chunk 共享单例） */
const reloadState = getSharedPluginState('cordisModuleReload.state', () => ({
  /** 入口文件绝对路径 → 静态本地依赖绝对路径集合 */
  dependenciesByEntry: new Map<string, Set<string>>(),
  /** 文件绝对路径 → 当前版本号（存在则解析时注入 __yuna_rev） */
  revByPath: new Map<string, string>(),
  /** 导入期入口上下文（并发加载互不串台） */
  activeEntry: new AsyncLocalStorage<string | undefined>(),
  /** 解析 hook 注册标记 */
  hookRegistered: false,
  /** 版本号自增序号 */
  revSeq: 0,
}));

/**
 * 把本地路径归一为比较键（Windows 大小写不敏感）
 *
 * @param value 本地绝对路径
 * @returns 归一后的路径键
 */
function normalizePathKey(value: string): string {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * 判断本地路径是否存在（含扩展名补全）
 *
 * @param candidate 候选路径
 * @returns 实际存在的路径；不存在 null
 */
function resolveExistingFile(candidate: string): string | null {
  if (fs.existsSync(candidate)) {
    try {
      if (fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      return null;
    }
  }
  for (const suffix of ['.js', '.cjs', '.mjs', '.ts', '.json']) {
    if (fs.existsSync(candidate + suffix)) {
      return candidate + suffix;
    }
  }
  return null;
}

/**
 * 把 file URL 或绝对路径归一为本地绝对路径（剥离查询串）
 *
 * @param value file URL 或绝对路径
 * @returns 本地绝对路径；无法归一为 null
 */
function toLocalPath(value: string): string | null {
  if (value.startsWith('file:')) {
    try {
      return path.resolve(fileURLToPath(value));
    } catch {
      return null;
    }
  }
  if (path.isAbsolute(value) || /^[a-zA-Z]:[\\/]/.test(value)) {
    return path.resolve(value);
  }
  return null;
}

/**
 * 收集入口文件静态依赖的本地路径（递归有界）
 *
 * @param filePath 当前分析文件绝对路径
 * @param visited 已访问路径（去重与环路保护）
 * @returns 依赖本地绝对路径列表（不含入口自身）
 */
export function collectStaticLocalDependencies(
  filePath: string,
  visited: string[] = [filePath],
): string[] {
  const collected: string[] = [];
  if (visited.length > MAX_DEPENDENCY_DEPTH) {
    return collected;
  }
  let source = '';
  try {
    source = fs.readFileSync(filePath, 'utf8');
  } catch {
    return collected;
  }
  const pattern = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]/gm;
  let match: RegExpExecArray | null = pattern.exec(source);
  while (match) {
    const specifier = match[1] ?? match[2] ?? '';
    if (
      specifier &&
      (specifier.startsWith('.') || path.isAbsolute(specifier)) &&
      !specifier.includes('node_modules')
    ) {
      const resolved = resolveExistingFile(path.resolve(path.dirname(filePath), specifier));
      if (resolved && !visited.some((item) => normalizePathKey(item) === normalizePathKey(resolved))) {
        visited.push(resolved);
        collected.push(resolved);
        collected.push(...collectStaticLocalDependencies(resolved, visited));
      }
    }
    match = pattern.exec(source);
  }
  return collected;
}

/**
 * 记录一次模块导入产生的入口→依赖边
 *
 * @param entryUrl 模块入口 file URL 或绝对路径
 * @param dependencyUrl 被依赖模块 file URL 或绝对路径
 */
export function recordCordisModuleDependency(entryUrl: string, dependencyUrl: string): void {
  const entryPath = toLocalPath(entryUrl);
  const dependencyPath = toLocalPath(dependencyUrl);
  if (!entryPath || !dependencyPath) {
    return;
  }
  let deps = reloadState.dependenciesByEntry.get(entryPath);
  if (!deps) {
    deps = new Set<string>();
    reloadState.dependenciesByEntry.set(entryPath, deps);
  }
  deps.add(dependencyPath);
}

/**
 * 读取某入口此前导入过的依赖路径
 *
 * @param entryUrl 入口 file URL 或绝对路径
 * @returns 依赖绝对路径列表
 */
export function readCordisModuleDependencies(entryUrl: string): string[] {
  const entryPath = toLocalPath(entryUrl);
  if (!entryPath) {
    return [];
  }
  const deps = reloadState.dependenciesByEntry.get(entryPath);
  return deps ? [...deps] : [];
}

/**
 * 给模块地址追加版本查询参数（使模块缓存失效）
 *
 * @param url 原始模块地址
 * @param rev 版本号（空值不追加）
 * @returns 追加版本后的地址
 */
export function appendCordisModuleRev(url: string, rev: string): string {
  if (!rev) {
    return url;
  }
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}__yuna_rev=${encodeURIComponent(rev)}`;
}

/**
 * 在解析钩子中为命中版本表的本地模块注入查询参数
 *
 * @param url 已解析的模块 URL
 * @returns 注入版本后的 URL
 */
function applyRevisionToUrl(url: string): string {
  if (!url.startsWith('file:')) {
    return url;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  const localPath = toLocalPath(parsed.href);
  if (!localPath) {
    return url;
  }
  const rev = lookupRevision(localPath);
  if (!rev || parsed.searchParams.has('__yuna_rev')) {
    return url;
  }
  parsed.searchParams.set('__yuna_rev', rev);
  return parsed.href;
}

/**
 * 应用版本号到已解析的本地模块 URL（解析 hook 核心逻辑，导出供测试）
 *
 * @param url 已解析的模块 URL
 * @returns 注入版本后的 URL
 */
export function applyCordisModuleRevision(url: string): string {
  return applyRevisionToUrl(url);
}

/**
 * 按路径键查找版本号（Windows 大小写不敏感）
 *
 * @param localPath 本地绝对路径
 * @returns 版本号；未命中 undefined
 */
function lookupRevision(localPath: string): string | undefined {
  const direct = reloadState.revByPath.get(localPath);
  if (direct !== undefined) {
    return direct;
  }
  const key = normalizePathKey(localPath);
  for (const [registered, rev] of reloadState.revByPath) {
    if (normalizePathKey(registered) === key) {
      return rev;
    }
  }
  return undefined;
}

/**
 * 写入版本号（同时清理同键的旧大小写形式）
 *
 * @param localPath 本地绝对路径
 * @param rev 版本号
 */
function setRevision(localPath: string, rev: string): void {
  const key = normalizePathKey(localPath);
  for (const registered of [...reloadState.revByPath.keys()]) {
    if (normalizePathKey(registered) === key && registered !== localPath) {
      reloadState.revByPath.delete(registered);
    }
  }
  reloadState.revByPath.set(localPath, rev);
}

/**
 * 注册进程内解析钩子（幂等；仅 Node 24+ 支持）
 */
export function ensureCordisModuleReloadHook(): void {
  if (reloadState.hookRegistered) {
    return;
  }
  if (typeof registerHooks !== 'function') {
    aiLogger.warn('[cordis] 当前运行时无 registerHooks，依赖模块热更降级为仅入口失效');
    reloadState.hookRegistered = true;
    return;
  }
  try {
    registerHooks({
      resolve(specifier, context, nextResolve) {
        const resolved = nextResolve(specifier, context);
        const rewritten = applyRevisionToUrl(resolved.url);
        if (rewritten !== resolved.url) {
          return { ...resolved, url: rewritten };
        }
        return resolved;
      },
    });
    reloadState.hookRegistered = true;
  } catch (error) {
    aiLogger.warn(
      `[cordis] 模块重载解析钩子注册失败: ${error instanceof Error ? error.message : String(error)}`,
    );
    reloadState.hookRegistered = true;
  }
}

/**
 * 在指定入口上下文内执行导入（依赖记录归属该入口）
 *
 * @param entryUrl 入口 file URL 或绝对路径
 * @param task 导入任务
 * @returns 任务结果
 */
export function runWithCordisModuleEntry<T>(entryUrl: string, task: () => Promise<T>): Promise<T> {
  return reloadState.activeEntry.run(entryUrl, task);
}

/**
 * 解析导入 specifier 对应的本地路径（非本地返回 null）
 *
 * @param specifier 模块地址
 * @param baseUrl 解析基址（目录或父模块 URL）
 * @returns 本地绝对路径；非本地 null
 */
function resolveImportLocalPath(specifier: string, baseUrl?: string): string | null {
  const direct = toLocalPath(specifier);
  if (direct) {
    return direct;
  }
  if (specifier.startsWith('.') && baseUrl) {
    const baseLocal = toLocalPath(baseUrl);
    if (baseLocal) {
      // info 基址可能是目录（Loader baseUrl）或父模块文件 URL：文件基址按目录解析
      try {
        const stat = fs.statSync(baseLocal);
        if (stat.isFile()) {
          return path.resolve(path.dirname(baseLocal), specifier);
        }
      } catch {
        // info 不存在时按目录基址处理
      }
      return path.resolve(baseLocal, specifier);
    }
    if (baseUrl.startsWith('file:')) {
      try {
        return path.resolve(fileURLToPath(new URL(specifier, baseUrl)));
      } catch {
        return null;
      }
    }
    return path.resolve(baseUrl, specifier);
  }
  return null;
}

/**
 * 创建可追踪模块加载器：记录依赖并应用版本查询参数
 *
 * @param baseLoader 基础模块加载器
 * @returns 带依赖追踪与版本失效能力的加载器
 */
export function createTrackedModuleLoader(baseLoader: CordisModuleLoader): CordisModuleLoader {
  return {
    async import(specifier: string, baseUrl?: string): Promise<unknown> {
      const explicitEntryUrl = reloadState.activeEntry.getStore();
      const localPath = resolveImportLocalPath(specifier, baseUrl);
      const entryUrl = explicitEntryUrl ?? (localPath ? pathToFileURL(localPath).href : undefined);
      let effectiveSpecifier = specifier;
      if (localPath) {
        const rev = lookupRevision(localPath);
        if (rev) {
          // info 本地入口带版本：file URL 追加查询参数，绝对路径转 file URL；CJS 由 prepare 阶段清缓存
          const baseUrlHref = specifier.startsWith('file:') ? specifier : pathToFileURL(localPath).href;
          effectiveSpecifier = appendCordisModuleRev(baseUrlHref, rev);
        }
      }
      let loaded: unknown;
      try {
        loaded = await baseLoader.import(effectiveSpecifier, baseUrl);
      } catch (error) {
        // info 导入失败也登记入口自身，便于后续修复文件触发重载
        if (entryUrl && localPath) {
          const entryPath = toLocalPath(entryUrl);
          if (entryPath) {
            recordCordisModuleDependency(entryPath, entryPath);
          }
        }
        throw error;
      }
      if (entryUrl && localPath) {
        const entryPath = toLocalPath(entryUrl);
        if (entryPath) {
          // info 先登记入口自身（无静态依赖的入口也能被变更定位）
          recordCordisModuleDependency(entryPath, entryPath);
          for (const dep of collectStaticLocalDependencies(entryPath, [entryPath])) {
            recordCordisModuleDependency(entryPath, dep);
          }
          recordCordisModuleDependency(entryPath, localPath);
        } else {
          recordCordisModuleDependency(entryUrl, localPath);
        }
      }
      return loaded;
    },
  };
}

/** 插件重载依赖清单（由模块加载器在导入期累积的依赖路径） */
export interface CordisPluginModuleDependencies {
  /** 入口模块 file URL */
  entryUrl: string;
  /** 入口及其静态依赖的全部 file URL */
  urls: string[];
}

/** 模块重载事务句柄 */
export interface CordisModuleReloadTransaction {
  /** 本次受影响并已升版的本地文件绝对路径 */
  affectedPaths: string[];
  /** 本次受影响入口的 file URL 列表 */
  affectedEntries: string[];
  /** 失败回滚：恢复版本表与 CJS 模块缓存备份 */
  rollback: () => void;
  /** 成功提交：释放缓存备份 */
  commit: () => void;
}

/** CJS 模块缓存直接读写（不拦截缓存命中检查：Module._load 运行时优先查 require.cache 同口径内部表） */
type CjsCacheRecord = Record<string, NodeModule | undefined>;

/** 访问 CJS 模块缓存（优先 Node 内部 Module._cache，保证与 require 真实查表同口径） */
function cjsCache(): CjsCacheRecord {
  const moduleInternals = nodeRequire('node:module') as { _cache?: CjsCacheRecord };
  if (moduleInternals._cache) {
    return moduleInternals._cache;
  }
  const loaderAny = nodeRequire as unknown as { cache?: CjsCacheRecord };
  return (loaderAny.cache ?? {}) as CjsCacheRecord;
}

/**
 * 判断某入口是否受变更文件影响（自身或已记录依赖命中）
 *
 * @param entryPath 入口绝对路径
 * @param changedKeys 变更文件的归一化键集合
 * @returns 是否命中
 */
function entryAffectedByChanged(entryPath: string, changedKeys: ReadonlySet<string>): boolean {
  if (changedKeys.has(normalizePathKey(entryPath))) {
    return true;
  }
  const deps = reloadState.dependenciesByEntry.get(entryPath);
  if (!deps) {
    return false;
  }
  for (const dep of deps) {
    if (changedKeys.has(normalizePathKey(dep))) {
      return true;
    }
  }
  return false;
}

/**
 * 准备一次模块重载事务：按变更文件定位受影响入口并升版
 *
 * @param changedFiles 变更的本地文件路径列表
 * @param extraEntryPaths 额外候选入口（未经过追踪加载器记录的入口；例如首次热更）
 * @returns 事务句柄；无受影响入口时 affectedPaths 为空
 */
export function prepareCordisModuleReload(
  changedFiles: readonly string[],
  extraEntryPaths: readonly string[] = [],
): CordisModuleReloadTransaction {
  ensureCordisModuleReloadHook();
  const changedKeys = new Set<string>();
  for (const raw of changedFiles) {
    const local = toLocalPath(raw);
    if (local) {
      changedKeys.add(normalizePathKey(local));
    }
  }
  // info 候选入口 = 已记录入口 + 调用方补充入口
  const candidateEntries = new Set<string>(reloadState.dependenciesByEntry.keys());
  for (const extra of extraEntryPaths) {
    const local = toLocalPath(extra);
    if (local) {
      candidateEntries.add(local);
    }
  }
  const affectedEntries: string[] = [];
  const affectedPaths = new Set<string>();
  if (changedKeys.size > 0) {
    for (const entryPath of candidateEntries) {
      const deps = reloadState.dependenciesByEntry.get(entryPath);
      // info 未记录依赖的候选入口：入口自身或静态依赖命中即视为受影响
      let hit = entryAffectedByChanged(entryPath, changedKeys);
      if (!hit && !deps) {
        for (const dep of collectStaticLocalDependencies(entryPath, [entryPath])) {
          if (changedKeys.has(normalizePathKey(dep))) {
            hit = true;
            break;
          }
        }
      }
      if (!hit) {
        continue;
      }
      affectedEntries.push(entryPath);
      affectedPaths.add(entryPath);
      if (deps) {
        for (const dep of deps) {
          affectedPaths.add(dep);
        }
      } else {
        for (const dep of collectStaticLocalDependencies(entryPath, [entryPath])) {
          affectedPaths.add(dep);
        }
      }
    }
  }
  // info 快照回滚必须早于版本表写入
  const revSnapshot = new Map(reloadState.revByPath);
  const cache = cjsCache();
  const cacheBackup = new Map<string, NodeModule | undefined>();
  let committed = false;
  if (affectedPaths.size > 0) {
    reloadState.revSeq += 1;
    const rev = String(reloadState.revSeq);
    for (const affected of affectedPaths) {
      setRevision(affected, rev);
      const cacheKey = Object.keys(cache).find(
        (key) => normalizePathKey(key) === normalizePathKey(affected),
      );
      if (cacheKey !== undefined && cache[cacheKey] !== undefined) {
        cacheBackup.set(cacheKey, cache[cacheKey]);
        delete cache[cacheKey];
      }
    }
    while (reloadState.revByPath.size > MAX_REVISION_PATHS) {
      const oldestKey = reloadState.revByPath.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      reloadState.revByPath.delete(oldestKey);
    }
  }
  return {
    affectedPaths: [...affectedPaths],
    affectedEntries: affectedEntries.map((entryPath) => pathToFileURL(entryPath).href),
    rollback: () => {
      if (committed) {
        return;
      }
      committed = true;
      reloadState.revByPath.clear();
      for (const [key, value] of revSnapshot) {
        reloadState.revByPath.set(key, value);
      }
      const currentCache = cjsCache();
      for (const [filePath, moduleRecord] of cacheBackup) {
        if (moduleRecord) {
          currentCache[filePath] = moduleRecord;
        } else {
          delete currentCache[filePath];
        }
      }
    },
    commit: () => {
      committed = true;
      cacheBackup.clear();
    },
  };
}

/**
 * 清理重载状态（运行时停止时回收版本表与依赖记录）
 */
export function resetCordisModuleReloadState(): void {
  reloadState.dependenciesByEntry.clear();
  reloadState.revByPath.clear();
  reloadState.revSeq = 0;
}

/** 清理重载状态（测试用） */
export function resetCordisModuleReloadStateForTest(): void {
  resetCordisModuleReloadState();
}
