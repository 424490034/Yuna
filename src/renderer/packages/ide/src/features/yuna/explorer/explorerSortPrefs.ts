/**
 * explorerSortPrefs — 资源管理器排序模式偏好（模块级外部 store + localStore 持久化）：
 * 多实例（主树/参考树/后续面板）共享同一状态，切换即时同步；非法持久化值回落 default。
 */

import { useMemo, useSyncExternalStore } from 'react';
import type { ExplorerSortOrder } from './explorerSort';
import { readLocal, writeLocal } from '../utils/localStore';

/** localStore 持久化键 */
export const EXPLORER_SORT_ORDER_LS_KEY = 'yuna.explorer.sortOrder';

/** 默认排序模式（文件夹在前按名，与主流编辑器语义一致） */
export const DEFAULT_EXPLORER_SORT_ORDER: ExplorerSortOrder = 'default';

/** 全部合法排序模式集合（持久化值校验用） */
const VALID_ORDERS: ReadonlySet<string> = new Set(['default', 'mixed', 'filesFirst', 'type', 'modified']);

/** 模块状态初始化（测试可经 jest.resetModules 隔离） */
function loadState(): ExplorerSortOrder {
  return normalizeExplorerSortOrder(readLocal<unknown>(EXPLORER_SORT_ORDER_LS_KEY));
}

/**
 * 规整排序模式：非法/缺失值回落 default。
 * @param v 待校验值
 */
export function normalizeExplorerSortOrder(v: unknown): ExplorerSortOrder {
  return typeof v === 'string' && VALID_ORDERS.has(v) ? (v as ExplorerSortOrder) : DEFAULT_EXPLORER_SORT_ORDER;
}

/** 读取持久化排序模式（非法值回落默认） */
export function readExplorerSortOrder(): ExplorerSortOrder {
  return normalizeExplorerSortOrder(readLocal<unknown>(EXPLORER_SORT_ORDER_LS_KEY));
}

/** 写入持久化排序模式 */
export function writeExplorerSortOrder(order: ExplorerSortOrder): void {
  writeLocal(EXPLORER_SORT_ORDER_LS_KEY, order);
}

// 模块级共享状态（多实例订阅同一引用，更新时整体替换触发重渲）
let state: ExplorerSortOrder = loadState();
const listeners = new Set<() => void>();

/** 更新排序模式并持久化（引用替换触发订阅者重渲） */
function setState(order: ExplorerSortOrder): void {
  if (state === order) {
    return;
  }
  state = order;
  writeExplorerSortOrder(order);
  for (const listener of listeners) {
    listener();
  }
}

/** 外部 store 订阅（useSyncExternalStore 协议） */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 资源管理器排序偏好 hook：返回当前模式与稳定 setter */
export function useExplorerSortPrefs(): { sortOrder: ExplorerSortOrder; setSortOrder: (order: ExplorerSortOrder) => void } {
  const sortOrder = useSyncExternalStore(subscribe, () => state);
  return useMemo(() => ({ sortOrder, setSortOrder: setState }), [sortOrder]);
}
