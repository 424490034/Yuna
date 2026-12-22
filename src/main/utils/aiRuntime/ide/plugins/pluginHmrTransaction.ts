/**
 * pluginHmrTransaction — 插件文件变更的串行热重载事务与失败回滚。
 *
 * 口径：
 * - 所有热重载任务排入 cordis 接入串行链（与启停共用队列，同一时刻只执行一个事务）；
 * - 每个受影响插件独立准备模块重载事务并直接就地重载，失败时回滚版本号/模块缓存并恢复旧激活记录；
 * - 事务结束后统一失效扫描/运行态/目录快照缓存并通知客户端入口刷新。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { aiLogger } from '../../../logger';
import { bumpPluginDiscoveryVersion } from './pluginDiscoveryVersion';
import { invalidatePluginRuntimeCache } from './pluginRuntimeService';
import { invalidatePluginDirSnapshot } from './pluginDirSnapshot';
import { isRecognizedPluginDirectorySync } from './pluginFs';
import { convertPluginManifest } from './cordis/pluginManifestConvert';
import { resolvePluginEntryModulePath } from './pluginEntryResolve';
import { listCordisActivations } from './cordis/cordisActivation';
import { getActivationRecord, setActivationRecord } from './cordis/cordisActivationRegistry';
import { insertPlugin, readPluginExports } from './cordis/cordisRuntime';
import {
  persistPluginConfig,
  readPluginConfig,
  registerPluginConfigSchema,
} from './cordis/pluginConfigStore';
import { prepareCordisModuleReload } from './cordis/cordisModuleReload';
import { getPluginClientModuleRegistry } from './cordis/pluginClientModuleRegistry';
import {
  collectPluginBundleRows,
  mountPluginBundleRows,
} from './pluginBundleRowsMount';
import {
  getPluginPatchLayer,
  isHostCompositionActive,
  recomposeHostRows,
  setPluginPatchLayer,
  type PluginPatchLayer,
} from './cordis/cordisHostComposition';
import { reloadComposedPluginLayer } from './cordis/cordisPluginComposition';
import {
  deactivatePluginInPlace,
  enqueueCordisSync,
  getPluginActivation,
  listPluginActivations,
  notifyPluginClientEntriesChanged,
  reloadPluginInPlace,
  rememberPluginBundleRowIds,
  restorePluginActivationSnapshot,
  type PluginRuntimeActivation,
  type PluginRuntimeScope,
} from './pluginRuntimeController';
import type { CordisActivationRecord } from './cordis/cordisActivationRegistry';

/** 热重载批次选项 */
export interface PluginHmrBatchOptions {
  /** 事件缺失文件名/超界等全量兜底标记 */
  overflow?: boolean;
  /** 当前监听的插件根（判定新增/删除插件目录用） */
  roots?: readonly string[];
  /** 扫描缓存失效回调（由插件管理服务注入，避免反向依赖） */
  invalidateScanCache?: () => void;
}

/** 活跃插件目录描述 */
interface ActivePluginDir {
  /** 规范化安装目录 */
  installDir: string;
  /** 安装域 */
  scope: PluginRuntimeScope;
}

/** 路径比较键（Windows 大小写不敏感） */
function pathKey(value: string): string {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** 判断目标路径是否等于目录或位于目录内部 */
function isSameOrInside(target: string, dir: string): boolean {
  const targetKey = pathKey(target);
  const dirKey = pathKey(dir);
  const prefix = dirKey.endsWith(path.sep) ? dirKey : `${dirKey}${path.sep}`;
  return targetKey === dirKey || targetKey.startsWith(prefix);
}

/** 允许触发开发态热重载的文件名集合（清单与 patch 层） */
const RELOAD_MANIFEST_NAMES: ReadonlySet<string> = new Set([
  'package.json',
  'cordis.patch.yml',
  'cordis.patch.yaml',
  'plugin.json',
  'async.plugin.json',
]);

/**
 * 判断变更文件是否属于插件清单/patch 层（源码、数据、日志、数据库均不触发自动重载）
 *
 * @param file 变更文件绝对路径
 * @returns 是否为可重载候选文件
 */
function isReloadCandidateFile(file: string): boolean {
  const base = path.basename(file).toLowerCase();
  return RELOAD_MANIFEST_NAMES.has(base);
}

/** 汇总当前活跃插件目录（运行时激活表 + cordis 激活记录） */
function collectActiveDirs(): Map<string, ActivePluginDir> {
  const map = new Map<string, ActivePluginDir>();
  for (const record of listPluginActivations()) {
    const installDir = path.resolve(record.installDir);
    map.set(pathKey(installDir), { installDir, scope: record.scope });
  }
  for (const record of listCordisActivations()) {
    const installDir = path.resolve(record.installDir);
    const key = pathKey(installDir);
    if (!map.has(key)) {
      map.set(key, { installDir, scope: record.scope ?? 'user' });
    }
  }
  return map;
}

/** 收集插件入口及 bundle 子行模块绝对路径（模块重载候选入口；仅保留插件根内路径） */
function collectEntryPaths(installDir: string): string[] {
  let entryPath: string | undefined;
  try {
    const converted = convertPluginManifest(installDir);
    if (converted.format === 'dsh-bundle' && converted.entryModule) {
      entryPath = resolvePluginEntryModulePath(installDir, converted.entryModule) ?? undefined;
    }
  } catch {
    // info 清单不可识别时仅按已有 bundle 行收集
  }
  const paths: string[] = [];
  if (entryPath) {
    paths.push(entryPath);
  }
  try {
    for (const row of collectPluginBundleRows(installDir, entryPath).rows) {
      if (typeof row.name === 'string' && row.name) {
        paths.push(row.name);
      }
    }
  } catch {
    // info bundle patch 解析失败时以入口为候选
  }
  // info 宿主 node_modules 包路径不进入重载事务（只监听插件根内文件变化）
  return [...new Set(paths.map((item) => path.resolve(item)))].filter((item) => isSameOrInside(item, installDir));
}

/** 判定变更文件是否命中插件目录 */
function findAffectedDirs(
  files: readonly string[],
  active: Map<string, ActivePluginDir>,
  overflow: boolean,
): ActivePluginDir[] {
  if (overflow) {
    return [];
  }
  const affected: ActivePluginDir[] = [];
  for (const entry of active.values()) {
    if (files.some((file) => isSameOrInside(file, entry.installDir) && isReloadCandidateFile(file))) {
      affected.push(entry);
    }
  }
  return affected;
}

/** 判断变更文件是否落在监听根直接子目录/子树（新增/删除/未激活插件变更） */
function hasDiscoveryChange(files: readonly string[], roots: readonly string[]): boolean {
  for (const file of files) {
    for (const root of roots) {
      if (!isSameOrInside(file, root)) {
        continue;
      }
      const rel = path.relative(path.resolve(root), path.resolve(file));
      const firstSegment = rel.split(path.sep)[0];
      if (firstSegment && firstSegment !== '.' && firstSegment !== '..') {
        return true;
      }
    }
  }
  return false;
}

/** 回滚失败事务的运行时/持久化状态（激活记录、cordis 激活记录、bundle 子行与配置） */
async function rollbackPluginState(params: {
  installDir: string;
  previousRuntime: PluginRuntimeActivation | undefined;
  previousCordis: CordisActivationRecord | undefined;
  previousConfig: Record<string, unknown>;
  error: string;
  previousLayer?: PluginPatchLayer;
}): Promise<void> {
  const { installDir, previousRuntime, previousCordis, previousConfig, error, previousLayer } = params;
  await deactivatePluginInPlace(installDir).catch(() => undefined);
  if (previousLayer && isHostCompositionActive()) {
    // info 官方组合路径：恢复旧 patch 层并重组合，不再走直挂 insertPlugin
    setPluginPatchLayer(installDir, previousLayer);
    const { getRootCtx } = await import('./cordis/cordisRuntime');
    const ctx = getRootCtx();
    if (ctx) {
      await recomposeHostRows(ctx).catch((recomposeError: unknown) => {
        aiLogger.warn(
          `[ide-plugin] HMR 回滚组合失败 ${installDir}: ${
            recomposeError instanceof Error ? recomposeError.message : String(recomposeError)
          }`,
        );
      });
    }
    restorePluginActivationSnapshot(installDir, previousRuntime, error);
    if (previousCordis) {
      setActivationRecord(installDir, previousCordis);
      const exported = readPluginExports(previousCordis.pluginId);
      registerPluginConfigSchema(installDir, exported?.Config);
    }
    try {
      const currentConfig = readPluginConfig(installDir);
      if (JSON.stringify(currentConfig) !== JSON.stringify(previousConfig)) {
        persistPluginConfig(installDir, previousConfig);
      }
    } catch (configError: unknown) {
      aiLogger.warn(
        `[ide-plugin] HMR 回滚配置恢复失败 ${installDir}: ${
          configError instanceof Error ? configError.message : String(configError)
        }`,
      );
    }
    return;
  }
  restorePluginActivationSnapshot(installDir, previousRuntime, error);
  if (previousCordis) {
    setActivationRecord(installDir, previousCordis);
    try {
      const inserted = await insertPlugin({
        id: previousCordis.pluginId,
        modulePath: previousCordis.modulePath,
        config: previousCordis.config,
        enabled: true,
      });
      if (inserted.active) {
        const exported = readPluginExports(previousCordis.pluginId);
        registerPluginConfigSchema(installDir, exported?.Config);
        let skipModulePath: string | undefined;
        try {
          skipModulePath = previousCordis.modulePath.startsWith('file:')
            ? path.resolve(fileURLToPath(previousCordis.modulePath))
            : undefined;
        } catch {
          skipModulePath = undefined;
        }
        const mounted = await mountPluginBundleRows(installDir, skipModulePath).catch((mountError: unknown) => {
          aiLogger.warn(
            `[ide-plugin] HMR 回滚子行挂载失败 ${installDir}: ${
              mountError instanceof Error ? mountError.message : String(mountError)
            }`,
          );
          return undefined;
        });
        // info 只记录实际挂载成功的子行，失败行不进入后续回收集合
        rememberPluginBundleRowIds(installDir, mounted?.created ?? []);
      } else {
        aiLogger.warn(
          `[ide-plugin] HMR 回滚旧插件未激活 ${installDir}: ${inserted.reason ?? 'unknown'}`,
        );
      }
    } catch (restoreError: unknown) {
      aiLogger.warn(
        `[ide-plugin] HMR 回滚旧插件恢复失败 ${installDir}: ${
          restoreError instanceof Error ? restoreError.message : String(restoreError)
        }`,
      );
    }
  }
  try {
    const currentConfig = readPluginConfig(installDir);
    if (JSON.stringify(currentConfig) !== JSON.stringify(previousConfig)) {
      persistPluginConfig(installDir, previousConfig);
    }
  } catch (configError: unknown) {
    aiLogger.warn(
      `[ide-plugin] HMR 回滚配置恢复失败 ${installDir}: ${
        configError instanceof Error ? configError.message : String(configError)
      }`,
    );
  }
}

/**
 * 重载单个受影响插件目录（就地执行事务，失败回滚并保留上一可用状态）
 *
 * @param entry 活跃插件目录
 * @param files 本批变更文件
 * @param overflow 是否全量兜底
 * @returns 是否发生状态变化（需刷新缓存与通知）
 */
async function reloadOneDir(
  entry: ActivePluginDir,
  files: readonly string[],
): Promise<boolean> {
  const { installDir, scope } = entry;
  try {
    if (!fs.existsSync(installDir) || !isRecognizedPluginDirectorySync(installDir)) {
      await deactivatePluginInPlace(installDir);
      invalidatePluginDirSnapshot(installDir);
      return true;
    }
    const previousRuntime = getPluginActivation(installDir);
    const previousCordis = getActivationRecord(installDir);
    const previousLayer = getPluginPatchLayer(installDir);
    if (isHostCompositionActive() && previousLayer) {
      // info 官方组合模式：只重读插件 patch 层并重组合，不再拆掉主入口与子行整个重启
      const reloaded = await reloadComposedPluginLayer(installDir, scope);
      invalidatePluginDirSnapshot(installDir);
      if (!reloaded) {
        aiLogger.warn(`[ide-plugin] HMR patch 层重组合失败，已保留旧版本 ${installDir}`);
      }
      return reloaded;
    }
    if (!previousRuntime && !previousCordis) {
      invalidatePluginDirSnapshot(installDir);
      return false;
    }
    const previousConfig = readPluginConfig(installDir);
    const entryPaths = collectEntryPaths(installDir);
    const relevantFiles = files.filter(
      (file) => isSameOrInside(file, installDir) && isReloadCandidateFile(file),
    );
    // info 入口自身一并纳入变更集：清单/patch 变更也能触发模块版本号升级
    const tx = prepareCordisModuleReload([...relevantFiles, ...entryPaths], entryPaths);
    const result = await reloadPluginInPlace({ installDir, scope });
    if (result.ok) {
      tx.commit();
      invalidatePluginDirSnapshot(installDir);
      return true;
    }
    tx.rollback();
    await rollbackPluginState({
      installDir,
      previousRuntime,
      previousCordis,
      previousConfig,
      error: result.error,
      ...(previousLayer ? { previousLayer } : {}),
    });
    invalidatePluginDirSnapshot(installDir);
    aiLogger.warn(`[ide-plugin] HMR 重载失败已回滚 ${installDir}: ${result.error}`);
    return false;
  } catch (error: unknown) {
    invalidatePluginDirSnapshot(installDir);
    aiLogger.warn(
      `[ide-plugin] HMR 重载异常 ${installDir}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
}

/** 刷新客户端模块注册表（受影响包重算版本后整体 flush 同步） */
function refreshClientModuleRegistry(affectedDirs: readonly string[]): void {
  const registry = getPluginClientModuleRegistry();
  if (!registry) {
    return;
  }
  try {
    for (const record of registry.list()) {
      if (affectedDirs.some((dir) => isSameOrInside(record.meta.packageDir, dir))) {
        try {
          registry.rebuilt(record.packageName);
        } catch (error: unknown) {
          aiLogger.warn(
            `[ide-plugin] HMR 客户端模块版本刷新失败 ${record.packageName}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
    }
    registry.flushAll();
  } catch (error: unknown) {
    aiLogger.warn(
      `[ide-plugin] HMR 客户端模块注册表刷新失败: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

/**
 * 执行一次热重载批次（不排队；仅由串行队列任务调用）
 *
 * @param files 变更文件绝对路径列表
 * @param options 批次选项
 */
async function runPluginHmrBatchUnsafe(
  files: readonly string[],
  options: PluginHmrBatchOptions,
): Promise<void> {
  const active = collectActiveDirs();
  const affected = findAffectedDirs(files, active, options.overflow === true);
  // info 活跃插件源码变更走就地重载；未命中活跃插件时按根内新目录/删除判定发现变更
  const discoveryChanged =
    affected.length === 0 && hasDiscoveryChange(files, options.roots ?? []);
  if (affected.length === 0 && !discoveryChanged) {
    return;
  }
  let changed = false;
  const affectedDirs: string[] = [];
  for (const entry of affected) {
    affectedDirs.push(entry.installDir);
    if (await reloadOneDir(entry, files)) {
      changed = true;
    }
  }
  if (!changed && !discoveryChanged) {
    return;
  }
  bumpPluginDiscoveryVersion();
  invalidatePluginRuntimeCache();
  options.invalidateScanCache?.();
  if (affectedDirs.length > 0) {
    refreshClientModuleRegistry(affectedDirs);
  }
  notifyPluginClientEntriesChanged();
}

/**
 * 把热重载批次排入 cordis 接入串行链（与插件启停严格串行）
 *
 * @param files 变更文件绝对路径列表
 * @param options 批次选项
 * @returns 事务收敛 Promise
 */
export function runPluginHmrBatchQueued(
  files: readonly string[],
  options: PluginHmrBatchOptions = {},
): Promise<void> {
  const normalized = [...new Set(files.map((file) => path.resolve(file)))];
  if (normalized.length === 0 && options.overflow !== true) {
    return Promise.resolve();
  }
  return enqueueCordisSync('plugin-hmr', () => runPluginHmrBatchUnsafe(normalized, options));
}
