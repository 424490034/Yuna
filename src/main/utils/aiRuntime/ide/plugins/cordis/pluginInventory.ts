/**
 * pluginInventory — Loader 条目只读库存投影（单一真相源读取口）。
 *
 * 口径：
 *   1. 每次直接读取根 Context 上的 Loader 条目，不维护第二份库存缓存
 *   2. 输出条目 id、模块名、启用态、fiber 阶段与失败诊断，供入口缓存签名与运行态缓存消费
 *   3. 跳过 group 分组行；Loader 缺席或枚举异常时返回空库存
 */
import type { Context } from '@deepseek-ai/cordis';

import { getRootCtx } from './cordisRuntime';

/** Loader 条目的 fiber 生命周期阶段（4 = disposed 映射为 null） */
export type PluginFiberPhase = 'pending' | 'loading' | 'active' | 'failed' | 'unloading' | null;

/** Loader 条目的只读库存描述 */
export interface PluginLoaderInventoryEntry {
  /** 条目树内稳定 id */
  entryId: string;
  /** 条目声明的模块名或文件地址 */
  moduleName: string;
  /** 条目自身与祖先分组的有效启用态 */
  enabled: boolean;
  /** 条目是否已挂载 fiber */
  hasFiber: boolean;
  /** fiber 当前生命周期阶段；无 fiber 或已销毁为 null */
  fiberPhase: PluginFiberPhase;
  /** fiber 处于 failed 阶段的错误消息 */
  diagnostic?: string;
}

/** cordis Fiber 状态码 → 阶段名映射（4 = disposed 输出 null） */
const FIBER_PHASE_BY_STATE: Record<number, PluginFiberPhase> = {
  0: 'pending',
  1: 'loading',
  2: 'active',
  3: 'failed',
  4: null,
  5: 'unloading',
};

/** 判断值是否为普通对象记录 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 读取 fiber 失败诊断文本
 *
 * @param fiber Loader 条目 fiber
 * @returns 诊断文本；无错误信息为 undefined
 */
function readFiberDiagnostic(fiber: Record<string, unknown>): string | undefined {
  const error = fiber._error;
  if (error === undefined || error === null) {
    return undefined;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === 'string' ? error : String(error);
}

/**
 * 把单个 Loader 条目投影为库存描述
 *
 * @param entry Loader 条目原始对象
 * @returns 库存描述；group 行或非法条目返回 null
 */
export function readLoaderEntryView(entry: unknown): PluginLoaderInventoryEntry | null {
  if (!isRecord(entry)) {
    return null;
  }
  const options = isRecord(entry.options) ? entry.options : undefined;
  if (!options || options.group === true) {
    return null;
  }
  const moduleName = typeof options.name === 'string' && options.name ? options.name : undefined;
  if (!moduleName) {
    return null;
  }
  const rawId = typeof entry.id === 'string' && entry.id
    ? entry.id
    : typeof options.id === 'string' && options.id
      ? options.id
      : moduleName;
  const fiber = isRecord(entry.fiber) ? entry.fiber : undefined;
  const state = typeof fiber?.state === 'number' ? fiber.state : undefined;
  const fiberPhase = fiber && state !== undefined ? FIBER_PHASE_BY_STATE[state] ?? null : null;
  const diagnostic = fiberPhase === 'failed' && fiber ? readFiberDiagnostic(fiber) : undefined;
  return {
    entryId: rawId,
    moduleName,
    enabled: entry.disabled !== true,
    hasFiber: Boolean(fiber),
    fiberPhase,
    ...(diagnostic !== undefined ? { diagnostic } : {}),
  };
}

/**
 * 读取指定 Context 的 Loader 条目库存（每次直读）
 *
 * @param ctx cordis 根 Context（缺席时返回空库存）
 * @returns 非 group Loader 条目清单（Loader 原顺序）
 */
export function readPluginLoaderInventory(ctx: Context | undefined): PluginLoaderInventoryEntry[] {
  if (!ctx) {
    return [];
  }
  const loader = (ctx as unknown as { loader?: { entries?: () => Iterable<unknown> } }).loader;
  if (!loader || typeof loader.entries !== 'function') {
    return [];
  }
  const inventory: PluginLoaderInventoryEntry[] = [];
  try {
    for (const entry of loader.entries()) {
      const view = readLoaderEntryView(entry);
      if (view) {
        inventory.push(view);
      }
    }
  } catch {
    // info Loader 枚举异常按空库存处理，避免缓存签名读取抛出
    return [];
  }
  return inventory;
}

/**
 * 读取当前运行时根 Context 的 Loader 条目库存
 *
 * @returns 库存清单（运行时未启动返回空数组）
 */
export function getPluginLoaderInventory(): PluginLoaderInventoryEntry[] {
  return readPluginLoaderInventory(getRootCtx());
}

/**
 * 计算库存快照的稳定版本签名
 *
 * @param entries 库存清单
 * @returns 版本签名字符串（条目集或阶段变化即变化）
 */
export function buildPluginInventoryVersion(entries: readonly PluginLoaderInventoryEntry[]): string {
  return JSON.stringify(
    entries.map((entry) => [
      entry.entryId,
      entry.moduleName,
      entry.enabled ? 1 : 0,
      entry.hasFiber ? 1 : 0,
      entry.fiberPhase,
      entry.diagnostic ?? '',
    ]),
  );
}

/**
 * 读取当前 Loader 条目库存的版本签名
 *
 * @returns 版本签名；运行时未启动时为空库存签名
 */
export function getPluginLoaderInventoryVersion(): string {
  return buildPluginInventoryVersion(getPluginLoaderInventory());
}
