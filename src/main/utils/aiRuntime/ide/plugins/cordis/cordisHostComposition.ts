/**
 * cordisHostComposition — 宿主与插件组合行的官方 patch 层引擎。
 *
 * 职责：
 *   1. 以官方 root Include 为唯一组合入口挂载宿主行
 *   2. 维护插件 patch 层，供启停/配置更新通过官方 recompose 流程重组合
 *   3. 官方 ESM 不可用或配置文件不可写时回落旧直挂路径
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import type { Context } from '@deepseek-ai/cordis';
import type { PatchOptions } from '@deepseek-ai/cordis-plugin-include';

import { aiLogger } from '../../../../logger';
import { getSharedPluginState } from '../sharedPluginState';
import { syncMountedBundleRowsFromLoader } from './services/cordisBundleMount';

/** 官方组合模块最小面 */
export interface HostCompositionAppBoot {
  /** 挂载 root Include 并登记官方重组合入口 */
  mountRootInclude: (
    ctx: Context,
    absoluteConfigPath: string,
    patches?: PatchOptions[],
    bareModuleBaseUrl?: string,
    binName?: string,
  ) => Promise<unknown>;
  /** 按完整 patch 列表重组合 profile */
  recomposeProfile: (
    ctx: Context,
    patches: PatchOptions[],
    binName: string,
    options?: { requiredIds?: readonly string[] },
  ) => Promise<HostCompositionRecomposeResult>;
  /** 解析官方 patch 列表文件（相对模块名按文件目录锚定） */
  loadOverlayPatches: (binName: string, file: string) => PatchOptions[];
  /** 按官方 patch 算法组合有效行 */
  composeEntries: (
    layers: readonly PatchOptions[][],
    warn?: (message: string, ...args: unknown[]) => void,
  ) => unknown[];
}

/** 官方重组合结果最小面 */
export interface HostCompositionRecomposeResult {
  /** 已有未激活条目的诊断 */
  warnings: string[];
  /** 需要重启才能完成的原因 */
  restartReason?: string;
}

/** 组合树中的 Loader 条目最小面（行位于 root Include 子树，不在根 Loader.store） */
export interface ComposedLoaderEntry {
  /** 条目选项 */
  options?: {
    /** 行 id */
    id?: unknown;
    /** 行配置 */
    config?: unknown;
  };
  /** 条目运行时模块命名空间 */
  moduleNamespace?: unknown;
  /** 条目 fiber */
  fiber?: {
    /** 状态码 */
    state?: number;
    /** 加载错误 */
    _error?: unknown;
    /** 已解析运行时 */
    runtime?: { Config?: unknown };
  };
  /** 更新该条目配置（官方条目方法） */
  update?: (options: { config?: unknown }) => Promise<void>;
}

/** 插件 patch 层 */
export interface PluginPatchLayer {
  /** 插件主入口行 id */
  mainRowId: string;
  /** 该插件贡献的完整 patch 列表 */
  patches: PatchOptions[];
}

/** 宿主组合运行态（跨 chunk 共享单例） */
interface HostCompositionState {
  /** 当前组合模式；legacy 为旧直挂回退 */
  mode: 'legacy' | 'include';
  /** 宿主基础 patch 层（含 pre/base/post 行） */
  hostPatches: PatchOptions[];
  /** 安装目录 → 插件 patch 层 */
  pluginLayers: Map<string, PluginPatchLayer>;
  /** 宿主行运行时配置覆盖（按 id，追加在全部 patch 之后） */
  rowOverrides: Map<string, unknown>;
  /** root Include 配置文件绝对路径 */
  configPath: string | undefined;
}

/** 组合状态 */
const compositionState = getSharedPluginState('cordisHostComposition.state', () => ({
  mode: 'legacy' as HostCompositionState['mode'],
  hostPatches: [] as PatchOptions[],
  pluginLayers: new Map<string, PluginPatchLayer>(),
  rowOverrides: new Map<string, unknown>(),
  configPath: undefined as string | undefined,
}));

/** 官方组合模块加载缓存（失败返回 null，避免重复告警） */
let appBootModulePromise: Promise<HostCompositionAppBoot | null> | undefined;

/**
 * 推导 root Include 配置文件路径（用户数据目录优先，失败回落系统临时目录）
 *
 * @returns 配置文件绝对路径
 */
export function resolveHostCompositionConfigPath(): string {
  try {
    const userData = app?.getPath?.('userData');
    if (userData) {
      return path.join(userData, 'cordis.runtime.yml');
    }
  } catch {
    // info 非 Electron 环境回落系统临时目录
  }
  return path.join(os.tmpdir(), 'yuna-cordis-runtime.yml');
}

/**
 * 动态加载官方组合模块（纯 ESM；jest 环境失败时返回 null）
 *
 * @returns 官方组合模块；不可用时 null
 */
export async function loadHostCompositionAppBoot(): Promise<HostCompositionAppBoot | null> {
  if (!appBootModulePromise) {
    appBootModulePromise = import(/* @vite-ignore */ '@deepseek-ai/dsh-app-boot')
      .then((module) => module as unknown as HostCompositionAppBoot)
      .catch((error: unknown) => {
        aiLogger.warn(
          `[cordis] 官方组合模块不可用，回落旧直挂路径: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        return null;
      });
  }
  return appBootModulePromise;
}

/**
 * 注入官方组合模块替身（仅测试用）
 *
 * @param module 官方组合模块替身；null 模拟不可用
 */
export function setHostCompositionAppBootForTest(module: HostCompositionAppBoot | null): void {
  appBootModulePromise = Promise.resolve(module);
}

/**
 * 规范化安装目录键
 *
 * @param installDir 插件安装目录
 * @returns 规范化路径
 */
function installDirKey(installDir: string): string {
  return path.resolve(installDir);
}

/**
 * 确保 root Include 配置文件存在
 *
 * @param configPath 配置文件绝对路径
 */
function ensureIncludeConfigFile(configPath: string): void {
  const absolutePath = path.resolve(configPath);
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  if (!fs.existsSync(absolutePath)) {
    fs.writeFileSync(absolutePath, '[]\n', 'utf8');
  }
}

/**
 * 读取 root Loader 服务
 *
 * @param ctx 根 Context
 * @returns Loader 服务最小面
 */
function getLoader(ctx: Context): { remove?: (id: string) => Promise<void> } | undefined {
  return (ctx as unknown as { loader?: { remove?: (id: string) => Promise<void> } }).loader;
}

/**
 * 挂载宿主行（官方 root Include 主路径；不可用时回落旧直挂）
 *
 * @param ctx 根 Context
 * @param rows 宿主完整行数组
 * @param configPath root Include 配置文件绝对路径
 * @returns 挂载模式与统计
 */
export async function mountHostRows(
  ctx: Context,
  rows: readonly unknown[],
  configPath: string,
): Promise<{ mode: 'include' | 'legacy'; created: number; failed: number }> {
  compositionState.pluginLayers.clear();
  compositionState.rowOverrides.clear();
  compositionState.hostPatches = [{ insert: rows as PatchOptions['insert'] }];
  compositionState.configPath = path.resolve(configPath);
  let includeAttempted = false;
  try {
    ensureIncludeConfigFile(compositionState.configPath);
    const appBoot = await loadHostCompositionAppBoot();
    if (!appBoot) {
      compositionState.mode = 'legacy';
      return { mode: 'legacy', created: 0, failed: 0 };
    }
    includeAttempted = true;
    const entry = await appBoot.mountRootInclude(
      ctx,
      compositionState.configPath,
      compositionState.hostPatches,
      undefined,
      'yuna',
    );
    if (!entry) {
      compositionState.mode = 'legacy';
      return { mode: 'legacy', created: 0, failed: 0 };
    }
    // info root Include 创建完成不代表子行已激活，等待 Loader 队列收敛
    await (ctx as unknown as { loader?: { await?: () => Promise<void> } }).loader?.await?.();
    syncMountedBundleRowsFromLoader(ctx);
    compositionState.mode = 'include';
    return { mode: 'include', created: rows.length, failed: 0 };
  } catch (error) {
    if (includeAttempted) {
      await getLoader(ctx)?.remove?.('include')?.catch(() => undefined);
    }
    compositionState.mode = 'legacy';
    aiLogger.warn(
      `[cordis] root Include 挂载失败，回落旧直挂路径: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return { mode: 'legacy', created: 0, failed: 0 };
  }
}

/**
 * 当前是否走官方 root Include 组合模式
 *
 * @returns 是否启用官方组合
 */
export function isHostCompositionActive(): boolean {
  return compositionState.mode === 'include';
}

/**
 * 在 Loader 条目树中按行 id 查找条目（含 root Include 子行）
 *
 * @param ctx 根 Context
 * @param rowId 行 id
 * @returns 匹配条目；不存在时 undefined
 */
export function findComposedLoaderEntry(
  ctx: Context,
  rowId: string,
): ComposedLoaderEntry | undefined {
  const loader = (ctx as unknown as {
    loader?: { entries?: () => Iterable<ComposedLoaderEntry> };
  }).loader;
  if (!loader?.entries) {
    return undefined;
  }
  for (const entry of loader.entries()) {
    if (entry.options?.id === rowId) {
      return entry;
    }
  }
  return undefined;
}

/**
 * 读取当前 root Include 配置文件路径
 *
 * @returns 配置文件绝对路径；未启用时 undefined
 */
export function getHostCompositionConfigPath(): string | undefined {
  return compositionState.configPath;
}

/**
 * 读取完整运行时 patch 列表（宿主层在前，插件层按登记顺序追加）
 *
 * @returns 完整 patch 列表
 */
export function composeHostCompositionPatches(): PatchOptions[] {
  const pluginPatches = [...compositionState.pluginLayers.values()].flatMap((layer) => layer.patches);
  const overrides: PatchOptions[] = [...compositionState.rowOverrides].map(([id, config]) => ({
    id,
    config,
  }));
  return [...compositionState.hostPatches, ...pluginPatches, ...overrides];
}

/**
 * 登记宿主行运行时配置覆盖（追加在全部 patch 之后，下次 recompose 仍生效）
 *
 * @param rowId 行 id
 * @param config 新配置
 */
export function setHostCompositionRowOverride(rowId: string, config: unknown): void {
  compositionState.rowOverrides.set(rowId, config);
}

/**
 * 登记插件 patch 层（覆盖同目录旧层）
 *
 * @param installDir 插件安装目录
 * @param layer 插件 patch 层
 */
export function setPluginPatchLayer(installDir: string, layer: PluginPatchLayer): void {
  compositionState.pluginLayers.set(installDirKey(installDir), layer);
}

/**
 * 移除插件 patch 层
 *
 * @param installDir 插件安装目录
 * @returns 是否存在并移除
 */
export function removePluginPatchLayer(installDir: string): boolean {
  return compositionState.pluginLayers.delete(installDirKey(installDir));
}

/**
 * 读取插件 patch 层
 *
 * @param installDir 插件安装目录
 * @returns 插件 patch 层；不存在时 undefined
 */
export function getPluginPatchLayer(installDir: string): PluginPatchLayer | undefined {
  return compositionState.pluginLayers.get(installDirKey(installDir));
}

/**
 * 更新插件主入口配置（改写该层最后一个 override patch）
 *
 * @param installDir 插件安装目录
 * @param config 新配置
 * @returns 是否命中插件层
 */
export function updatePluginPatchLayerConfig(installDir: string, config: unknown): boolean {
  const layer = getPluginPatchLayer(installDir);
  if (!layer) {
    return false;
  }
  const overridePatch: PatchOptions = { id: layer.mainRowId, config };
  const lastIndex = layer.patches.length - 1;
  const last = lastIndex >= 0 ? layer.patches[lastIndex] : undefined;
  if (last && last.id === layer.mainRowId && !last.insert) {
    layer.patches[lastIndex] = overridePatch;
  } else {
    layer.patches.push(overridePatch);
  }
  return true;
}

/**
 * 按完整 patch 列表重组合宿主与插件行
 *
 * @param ctx 根 Context
 * @param options 重组合选项
 * @returns 官方重组合结果
 */
export async function recomposeHostRows(
  ctx: Context,
  options: { requiredIds?: readonly string[] } = {},
): Promise<HostCompositionRecomposeResult> {
  if (compositionState.mode !== 'include') {
    throw new Error('host composition is not active');
  }
  const appBoot = await loadHostCompositionAppBoot();
  if (!appBoot) {
    throw new Error('host composition module is unavailable');
  }
  const result = await appBoot.recomposeProfile(
    ctx,
    composeHostCompositionPatches(),
    'yuna',
    options.requiredIds ? { requiredIds: options.requiredIds } : {},
  );
  syncMountedBundleRowsFromLoader(ctx);
  return result;
}

/** 清空组合状态（runtime dispose 时调用） */
export function resetHostCompositionState(): void {
  compositionState.mode = 'legacy';
  compositionState.hostPatches = [];
  compositionState.pluginLayers.clear();
  compositionState.rowOverrides.clear();
  compositionState.configPath = undefined;
}
