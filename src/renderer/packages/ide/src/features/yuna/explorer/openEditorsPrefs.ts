/**
 * openEditorsPrefs — 「已打开的编辑器」排序模式偏好（模块级外部 store + localStore 持久化）：
 * 多实例共享同一状态，切换即时同步；非法持久化值回落默认 editorOrder。
 */

import { useMemo, useSyncExternalStore } from 'react';
import type { OpenEditorsSortOrder } from './openEditorsCore';
import { readLocal, writeLocal } from '../utils/localStore';

/** localStore 持久化键 */
export const OPEN_EDITORS_SORT_ORDER_LS_KEY = 'yuna.explorer.openEditors.sortOrder';

/** 默认排序模式（按编辑器打开顺序） */
export const DEFAULT_OPEN_EDITORS_SORT_ORDER: OpenEditorsSortOrder = 'editorOrder';

/** 循环切换顺序（分节头排序按钮依次轮换） */
export const OPEN_EDITORS_SORT_ORDER_SEQUENCE: readonly OpenEditorsSortOrder[] = [
	'editorOrder',
	'alphabetical',
	'fullPath',
];

/** 全部合法排序模式集合（持久化值校验用） */
const VALID_ORDERS: ReadonlySet<string> = new Set(OPEN_EDITORS_SORT_ORDER_SEQUENCE);

/** 各排序模式的按钮标题文案键 */
export const OPEN_EDITORS_SORT_LABEL_KEYS: Record<OpenEditorsSortOrder, string> = {
	editorOrder: 'explorer.openEditorsSortEditorOrder',
	alphabetical: 'explorer.openEditorsSortAlphabetical',
	fullPath: 'explorer.openEditorsSortFullPath',
};

/** 模块状态初始化（测试可经 jest.resetModules 隔离） */
function loadState(): OpenEditorsSortOrder {
	return normalizeOpenEditorsSortOrder(readLocal<unknown>(OPEN_EDITORS_SORT_ORDER_LS_KEY));
}

/**
 * 规整排序模式：非法/缺失值回落 editorOrder。
 * @param v 待校验值
 */
export function normalizeOpenEditorsSortOrder(v: unknown): OpenEditorsSortOrder {
	return typeof v === 'string' && VALID_ORDERS.has(v) ? (v as OpenEditorsSortOrder) : DEFAULT_OPEN_EDITORS_SORT_ORDER;
}

/** 读取持久化排序模式（非法值回落默认） */
export function readOpenEditorsSortOrder(): OpenEditorsSortOrder {
	return normalizeOpenEditorsSortOrder(readLocal<unknown>(OPEN_EDITORS_SORT_ORDER_LS_KEY));
}

/** 写入持久化排序模式 */
export function writeOpenEditorsSortOrder(order: OpenEditorsSortOrder): void {
	writeLocal(OPEN_EDITORS_SORT_ORDER_LS_KEY, order);
}

/**
 * 计算下一个排序模式：editorOrder → alphabetical → fullPath → editorOrder。
 * @param order 当前模式
 */
export function nextOpenEditorsSortOrder(order: OpenEditorsSortOrder): OpenEditorsSortOrder {
	const index = OPEN_EDITORS_SORT_ORDER_SEQUENCE.indexOf(order);
	return OPEN_EDITORS_SORT_ORDER_SEQUENCE[(index + 1) % OPEN_EDITORS_SORT_ORDER_SEQUENCE.length];
}

// 模块级共享状态（多实例订阅同一引用，更新时整体替换触发重渲）
let state: OpenEditorsSortOrder = loadState();
const listeners = new Set<() => void>();

/** 更新排序模式并持久化（引用替换触发订阅者重渲） */
function setState(order: OpenEditorsSortOrder): void {
	if (state === order) {
		return;
	}
	state = order;
	writeOpenEditorsSortOrder(order);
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

/** 排序偏好 hook：返回当前模式与稳定 setter */
export function useOpenEditorsSortPrefs(): {
	sortOrder: OpenEditorsSortOrder;
	setSortOrder: (order: OpenEditorsSortOrder) => void;
} {
	const sortOrder = useSyncExternalStore(subscribe, () => state);
	return useMemo(() => ({ sortOrder, setSortOrder: setState }), [sortOrder]);
}
