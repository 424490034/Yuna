/**
 * explorerSortPrefs — 资源管理器排序偏好（模块级外部 store + localStore 持久化）：
 * 排序模式与字典序选项各持独立持久化键，多实例共享同一状态、切换即时同步；非法值回落默认。
 */

import { useMemo, useSyncExternalStore } from 'react';
import type { ExplorerSortOrder } from './explorerSort';
import type { ExplorerSortLexicographic } from './fileComparers';
import { readLocal, writeLocal } from '../utils/localStore';

/** 排序模式持久化键 */
export const EXPLORER_SORT_ORDER_LS_KEY = 'yuna.explorer.sortOrder';

/** 字典序选项持久化键 */
export const EXPLORER_SORT_LEXICOGRAPHIC_LS_KEY = 'yuna.explorer.sortLexicographic';

/** 默认排序模式（文件夹在前按名，与主流编辑器语义一致） */
export const DEFAULT_EXPLORER_SORT_ORDER: ExplorerSortOrder = 'default';

/** 默认字典序选项（自然数字 + 大小写混排） */
export const DEFAULT_EXPLORER_SORT_LEXICOGRAPHIC: ExplorerSortLexicographic = 'default';

/** 全部合法排序模式集合（持久化值校验用） */
const VALID_ORDERS: ReadonlySet<string> = new Set([
	'default',
	'mixed',
	'filesFirst',
	'type',
	'modified',
	'foldersNestsFiles',
]);

/** 全部合法字典序选项集合（持久化值校验用） */
const VALID_LEXICOGRAPHIC: ReadonlySet<string> = new Set(['default', 'upper', 'lower', 'unicode']);

/**
 * 规整排序模式：非法/缺失值回落 default。
 * @param v 待校验值
 */
export function normalizeExplorerSortOrder(v: unknown): ExplorerSortOrder {
	return typeof v === 'string' && VALID_ORDERS.has(v) ? (v as ExplorerSortOrder) : DEFAULT_EXPLORER_SORT_ORDER;
}

/**
 * 规整字典序选项：非法/缺失值回落 default。
 * @param v 待校验值
 */
export function normalizeExplorerSortLexicographic(v: unknown): ExplorerSortLexicographic {
	return typeof v === 'string' && VALID_LEXICOGRAPHIC.has(v)
		? (v as ExplorerSortLexicographic)
		: DEFAULT_EXPLORER_SORT_LEXICOGRAPHIC;
}

/** 读取持久化排序模式（非法值回落默认） */
export function readExplorerSortOrder(): ExplorerSortOrder {
	return normalizeExplorerSortOrder(readLocal<unknown>(EXPLORER_SORT_ORDER_LS_KEY));
}

/** 写入持久化排序模式 */
export function writeExplorerSortOrder(order: ExplorerSortOrder): void {
	writeLocal(EXPLORER_SORT_ORDER_LS_KEY, order);
}

/** 读取持久化字典序选项（非法值回落默认） */
export function readExplorerSortLexicographic(): ExplorerSortLexicographic {
	return normalizeExplorerSortLexicographic(readLocal<unknown>(EXPLORER_SORT_LEXICOGRAPHIC_LS_KEY));
}

/** 写入持久化字典序选项 */
export function writeExplorerSortLexicographic(mode: ExplorerSortLexicographic): void {
	writeLocal(EXPLORER_SORT_LEXICOGRAPHIC_LS_KEY, mode);
}

/** 排序模式模块级共享状态（多实例订阅同一引用，更新时整体替换触发重渲） */
let sortOrderState: ExplorerSortOrder = readExplorerSortOrder();

/** 字典序选项模块级共享状态 */
let lexicographicState: ExplorerSortLexicographic = readExplorerSortLexicographic();

/** 排序模式订阅者集合 */
const sortOrderListeners = new Set<() => void>();

/** 字典序选项订阅者集合 */
const lexicographicListeners = new Set<() => void>();

/**
 * 通知订阅者重渲。
 * @param listeners 订阅者集合
 */
function notify(listeners: Set<() => void>): void {
	for (const listener of listeners) {
		listener();
	}
}

/**
 * 更新排序模式并持久化（同值短路，引用替换触发订阅者重渲）。
 * @param order 目标排序模式
 */
function setSortOrder(order: ExplorerSortOrder): void {
	if (sortOrderState === order) {
		return;
	}
	sortOrderState = order;
	writeExplorerSortOrder(order);
	notify(sortOrderListeners);
}

/**
 * 更新字典序选项并持久化（同值短路）。
 * @param mode 目标字典序选项
 */
function setLexicographic(mode: ExplorerSortLexicographic): void {
	if (lexicographicState === mode) {
		return;
	}
	lexicographicState = mode;
	writeExplorerSortLexicographic(mode);
	notify(lexicographicListeners);
}

/**
 * 排序模式外部 store 订阅（useSyncExternalStore 协议）。
 * @param listener 订阅回调
 */
function subscribeSortOrder(listener: () => void): () => void {
	sortOrderListeners.add(listener);
	return () => {
		sortOrderListeners.delete(listener);
	};
}

/**
 * 字典序选项外部 store 订阅（useSyncExternalStore 协议）。
 * @param listener 订阅回调
 */
function subscribeLexicographic(listener: () => void): () => void {
	lexicographicListeners.add(listener);
	return () => {
		lexicographicListeners.delete(listener);
	};
}

/** 资源管理器排序模式偏好 hook：返回当前模式与稳定 setter */
export function useExplorerSortPrefs(): { sortOrder: ExplorerSortOrder; setSortOrder: (order: ExplorerSortOrder) => void } {
	const sortOrder = useSyncExternalStore(subscribeSortOrder, () => sortOrderState);
	return useMemo(() => ({ sortOrder, setSortOrder }), [sortOrder]);
}

/** 资源管理器字典序偏好 hook：返回当前选项与稳定 setter */
export function useExplorerSortLexicographic(): {
	lexicographic: ExplorerSortLexicographic;
	setLexicographic: (mode: ExplorerSortLexicographic) => void;
} {
	const lexicographic = useSyncExternalStore(subscribeLexicographic, () => lexicographicState);
	return useMemo(() => ({ lexicographic, setLexicographic }), [lexicographic]);
}

export type { ExplorerSortLexicographic };
