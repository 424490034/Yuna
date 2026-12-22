/**
 * cordisPluginComposition — 用户插件 bundle patch 层与官方组合引擎的接线。
 *
 * 职责：
 *   1. 用官方 loadOverlayPatches/composeEntries 读取并解析插件 patch 层
 *   2. 定位主入口行、合并保存配置、生成 override patch
 *   3. 通过增删 patch 层 + recomposeHostRows 完成插件启停与配置更新
 */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { PatchOptions } from '@deepseek-ai/cordis-plugin-include';
import type { EntryOptions } from '@deepseek-ai/cordis-plugin-loader';

import { aiLogger } from '../../../../logger';
import { readCordisPackageMetaSync } from '../pluginFs';
import { resolvePluginEntryModulePath } from '../pluginEntryResolve';
import { readDshBundlePatchPaths } from '../pluginBundleRowsMount';
import { cordisPluginIdFor } from './cordisPluginId';
import {
  getRootCtx,
  readPluginExports,
} from './cordisRuntime';
import {
  findComposedLoaderEntry,
  getPluginPatchLayer,
  loadHostCompositionAppBoot,
  isHostCompositionActive,
  recomposeHostRows,
  removePluginPatchLayer,
  setPluginPatchLayer,
  updatePluginPatchLayerConfig,
} from './cordisHostComposition';
import {
  registerCordisPluginRoot,
  unregisterCordisPluginRoot,
} from './cordisResolveHook';
import {
  getActivationRecord,
  setActivationRecord,
} from './cordisActivationRegistry';
import { readPluginConfig, registerPluginConfigSchema } from './pluginConfigStore';

/** 官方组合后的行最小面 */
interface ComposedRow {
  /** 行 id */
  id?: unknown;
  /** 模块名 */
  name?: unknown;
  /** 行配置 */
  config?: unknown;
  /** 组行标记 */
  group?: unknown;
}

/** 插件 patch 层输入 */
export interface PluginCompositionInput {
  /** 插件安装目录 */
  installDir: string;
  /** 主入口模块绝对路径 */
  entryModulePath: string;
  /** 插件作用域 */
  scope?: 'user' | 'project';
}

/** 解析后的插件 patch 层 */
export interface LoadedPluginPatchLayer {
  /** 主入口行 id */
  mainRowId: string;
  /** 主入口合并后的配置 */
  config: unknown;
  /** 完整 patch 列表（含主入口 override） */
  patches: PatchOptions[];
  /** 包名 */
  packageName?: string;
}

/** 官方组合结果 */
export interface PluginCompositionResult {
  /** 是否成功进入运行时 */
  ok: boolean;
  /** 主入口 fiber 是否 ACTIVE */
  active: boolean;
  /** 失败原因 */
  reason?: string;
}

/** 路径比较键（Windows 大小写不敏感） */
function modulePathKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * 把组合行的 name 解析为本地模块绝对路径（仅插件根内可解析的模块）
 *
 * @param installDir 插件安装目录
 * @param name 行模块名
 * @returns 本地模块路径；不可解析或越界时 null
 */
function resolveRowModulePath(installDir: string, name: unknown): string | null {
  if (typeof name !== 'string' || !name.trim()) {
    return null;
  }
  try {
    if (name.startsWith('file:')) {
      return path.resolve(fileURLToPath(name));
    }
    if (path.isAbsolute(name) || /^[A-Za-z]:[\\/]/.test(name)) {
      return path.resolve(name);
    }
    const resolved = resolvePluginEntryModulePath(installDir, name);
    return resolved ? path.resolve(resolved) : null;
  } catch {
    return null;
  }
}

/**
 * 递归查找与主入口模块匹配的行（含组行子行）
 *
 * @param rows 组合后的行
 * @param installDir 插件安装目录
 * @param entryModulePath 主入口绝对路径
 * @returns 匹配行；不存在时 null
 */
function findMainRow(
  rows: readonly ComposedRow[],
  installDir: string,
  entryModulePath: string,
): ComposedRow | null {
  const target = modulePathKey(entryModulePath);
  for (const row of rows) {
    const resolved = resolveRowModulePath(installDir, row.name);
    if (resolved && modulePathKey(resolved) === target) {
      return row;
    }
    if (Array.isArray(row.config)) {
      const nested = findMainRow(row.config as ComposedRow[], installDir, entryModulePath);
      if (nested) {
        return nested;
      }
    }
  }
  return null;
}

/**
 * 读取已保存的插件配置（对象形态；非对象回落空对象）
 *
 * @param installDir 插件安装目录
 * @returns 已保存配置
 */
function readSavedPluginConfig(installDir: string): Record<string, unknown> {
  const saved = readPluginConfig(installDir);
  return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
}

/**
 * 合并主入口行默认配置与用户保存配置
 *
 * @param rowConfig 行默认配置
 * @param savedConfig 用户保存配置
 * @returns 合并后的配置
 */
function mergeMainRowConfig(rowConfig: unknown, savedConfig: Record<string, unknown>): unknown {
  if (Array.isArray(rowConfig)) {
    return rowConfig;
  }
  const rowObject =
    rowConfig && typeof rowConfig === 'object' ? (rowConfig as Record<string, unknown>) : {};
  if (Object.keys(savedConfig).length > 0) {
    return { ...rowObject, ...savedConfig };
  }
  if (Object.keys(rowObject).length > 0) {
    return rowObject;
  }
  return savedConfig;
}

/**
 * 解析插件 patch 层并定位主入口行
 *
 * @param input 插件组合输入
 * @returns 解析后的 patch 层；官方组合模块不可用时 null
 */
export async function loadPluginPatchLayer(
  input: PluginCompositionInput,
): Promise<LoadedPluginPatchLayer | null> {
  const appBoot = await loadHostCompositionAppBoot();
  if (!appBoot) {
    return null;
  }
  const installDir = path.resolve(input.installDir);
  const entryModulePath = path.resolve(input.entryModulePath);
  const packageName = readCordisPackageMetaSync(installDir)?.name;
  const patches: PatchOptions[] = [];
  for (const patchPath of readDshBundlePatchPaths(installDir)) {
    try {
      patches.push(...appBoot.loadOverlayPatches('yuna-plugin', patchPath));
    } catch (error) {
      aiLogger.warn(
        `[cordis] 插件 patch 解析失败 ${patchPath}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }
  let rows = appBoot.composeEntries([patches]) as ComposedRow[];
  let mainRow = findMainRow(rows, installDir, entryModulePath);
  if (!mainRow) {
    const fallbackId = cordisPluginIdFor(installDir, {
      ...(packageName !== undefined ? { packageName } : {}),
      ...(input.scope !== undefined ? { scope: input.scope } : {}),
    });
    const fallbackRow: ComposedRow = {
      id: fallbackId,
      name: pathToFileURL(entryModulePath).href,
    };
    patches.push({ insert: [fallbackRow as EntryOptions] });
    rows = appBoot.composeEntries([patches]) as ComposedRow[];
    mainRow = findMainRow(rows, installDir, entryModulePath) ?? fallbackRow;
  }
  const mainRowId = typeof mainRow.id === 'string' && mainRow.id ? mainRow.id : '';
  if (!mainRowId) {
    return null;
  }
  const savedConfig = readSavedPluginConfig(installDir);
  const config = mergeMainRowConfig(mainRow.config, savedConfig);
  if (Array.isArray(mainRow.config) || Object.keys(savedConfig).length > 0 || mainRow.config !== undefined) {
    patches.push({ id: mainRowId, config });
  }
  return {
    mainRowId,
    config,
    patches,
    ...(packageName !== undefined ? { packageName } : {}),
  };
}

/**
 * 读取已组合条目的 fiber 状态与错误
 *
 * @param mainRowId 主入口行 id
 * @returns 状态与错误
 */
function readComposedRowState(mainRowId: string): {
  state: number | undefined;
  error: string | undefined;
} {
  const ctx = getRootCtx();
  if (!ctx) {
    return { state: undefined, error: undefined };
  }
  try {
    const entry = findComposedLoaderEntry(ctx, mainRowId);
    const state = typeof entry?.fiber?.state === 'number' ? entry.fiber.state : undefined;
    const error =
      entry?.fiber?._error instanceof Error
        ? entry.fiber._error.message
        : entry?.fiber?._error !== undefined
          ? String(entry.fiber._error)
          : undefined;
    return { state, error };
  } catch {
    return { state: undefined, error: undefined };
  }
}

/**
 * 以 patch 层方式激活 bundle 插件
 *
 * @param input 插件组合输入
 * @returns 组合激活结果；非组合模式返回 null 由旧路径接管
 */
export async function activateComposedPlugin(
  input: PluginCompositionInput,
): Promise<PluginCompositionResult | null> {
  const ctx = getRootCtx();
  if (!ctx || !isHostCompositionActive()) {
    return null;
  }
  const installDir = path.resolve(input.installDir);
  const layer = await loadPluginPatchLayer(input);
  if (!layer) {
    return { ok: false, active: false, reason: 'plugin-patch-unavailable' };
  }
  if (layer.packageName) {
    registerCordisPluginRoot(layer.packageName, installDir);
  }
  setPluginPatchLayer(installDir, { mainRowId: layer.mainRowId, patches: layer.patches });
  try {
    await recomposeHostRows(ctx, { requiredIds: [layer.mainRowId] });
    const state = readComposedRowState(layer.mainRowId);
    if (state.state !== 2) {
      removePluginPatchLayer(installDir);
      await recomposeHostRows(ctx).catch(() => undefined);
      if (layer.packageName) {
        unregisterCordisPluginRoot(layer.packageName);
      }
      return {
        ok: true,
        active: false,
        reason: state.error ?? `fiber state=${String(state.state)} (not active)`,
      };
    }
    setActivationRecord(installDir, {
      pluginId: layer.mainRowId,
      modulePath: pathToFileURL(path.resolve(input.entryModulePath)).href,
      config: layer.config,
      ...(input.scope !== undefined ? { scope: input.scope } : {}),
    });
    registerPluginConfigSchema(installDir, readPluginExports(layer.mainRowId)?.Config);
    return { ok: true, active: true };
  } catch (error) {
    removePluginPatchLayer(installDir);
    await recomposeHostRows(ctx).catch(() => undefined);
    if (layer.packageName) {
      unregisterCordisPluginRoot(layer.packageName);
    }
    const reason = error instanceof Error ? error.message : String(error);
    aiLogger.warn(`[cordis] 插件组合激活失败 ${installDir}: ${reason}`);
    return { ok: false, active: false, reason };
  }
}

/**
 * 以移除 patch 层方式停用 bundle 插件
 *
 * @param installDir 插件安装目录
 * @returns 是否命中并移除了插件 patch 层
 */
export async function deactivateComposedPlugin(installDir: string): Promise<boolean> {
  const ctx = getRootCtx();
  if (!ctx || !isHostCompositionActive()) {
    return false;
  }
  const resolved = path.resolve(installDir);
  if (!removePluginPatchLayer(resolved)) {
    return false;
  }
  const packageName = readCordisPackageMetaSync(resolved)?.name;
  try {
    await recomposeHostRows(ctx);
  } catch (error) {
    aiLogger.warn(
      `[cordis] 插件组合停用失败 ${resolved}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  if (packageName) {
    unregisterCordisPluginRoot(packageName);
  }
  registerPluginConfigSchema(resolved, undefined);
  return true;
}

/**
 * 更新已组合插件的主入口配置（同步 patch 层并触发行更新）
 *
 * @param installDir 插件安装目录
 * @param config 新配置
 * @returns 是否命中插件 patch 层
 */
export async function updateComposedPluginConfig(
  installDir: string,
  config: unknown,
): Promise<boolean> {
  const ctx = getRootCtx();
  if (!ctx || !isHostCompositionActive()) {
    return false;
  }
  const resolved = path.resolve(installDir);
  const record = getActivationRecord(resolved);
  if (!record || !updatePluginPatchLayerConfig(resolved, config)) {
    return false;
  }
  const entry = findComposedLoaderEntry(ctx, record.pluginId);
  if (!entry?.update) {
    return false;
  }
  await entry.update({ config });
  await (ctx as unknown as { loader?: { await?: () => Promise<void> } }).loader?.await?.();
  setActivationRecord(resolved, { ...record, config });
  return true;
}

/**
 * 重新读取插件 patch 层并重组合（bundle 子行配置/开关写盘后的官方热更入口）
 *
 * @param installDir 插件安装目录
 * @param scope 插件作用域（缺省取激活记录）
 * @returns 是否命中组合插件并完成重组
 */
export async function reloadComposedPluginLayer(
  installDir: string,
  scope?: 'user' | 'project',
): Promise<boolean> {
  const ctx = getRootCtx();
  if (!ctx || !isHostCompositionActive()) {
    return false;
  }
  const resolved = path.resolve(installDir);
  const record = getActivationRecord(resolved);
  if (!record) {
    return false;
  }
  let entryModulePath: string;
  try {
    entryModulePath = record.modulePath.startsWith('file:')
      ? fileURLToPath(record.modulePath)
      : path.resolve(record.modulePath);
  } catch {
    return false;
  }
  const nextScope = scope ?? record.scope;
  const layer = await loadPluginPatchLayer({
    installDir: resolved,
    entryModulePath,
    ...(nextScope ? { scope: nextScope } : {}),
  });
  if (!layer) {
    return false;
  }
  const previousLayer = getPluginPatchLayer(resolved);
  setPluginPatchLayer(resolved, { mainRowId: layer.mainRowId, patches: layer.patches });
  try {
    await recomposeHostRows(ctx, { requiredIds: [layer.mainRowId] });
    setActivationRecord(resolved, {
      ...record,
      pluginId: layer.mainRowId,
      config: layer.config,
      ...(nextScope ? { scope: nextScope } : {}),
    });
    registerPluginConfigSchema(resolved, readPluginExports(layer.mainRowId)?.Config);
    return true;
  } catch (error) {
    // info 新 patch 层组合失败：恢复旧层并重组合，保持运行中的旧插件可用
    if (previousLayer) {
      setPluginPatchLayer(resolved, previousLayer);
    } else {
      removePluginPatchLayer(resolved);
    }
    await recomposeHostRows(ctx).catch(() => undefined);
    aiLogger.warn(
      `[cordis] 插件 patch 层重组合失败 ${resolved}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return false;
  }
}
