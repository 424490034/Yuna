/**
 * compareSelection — 资源管理器「选择以进行比较」域级暂存状态（模块级外部 store）：
 * 主树/参考树多实例共享同一基线文件；会话级状态不持久化，窗口刷新即清空。
 */

import { useSyncExternalStore } from 'react';

/** 比较基线文件（暂存一条：根键 + 相对路径 + 展示名） */
export type ExplorerCompareSelection = {
	/** 基线文件归属根键 */
	rootKey: string;
	/** 基线文件相对路径（正斜杠） */
	relPath: string;
	/** 菜单文案展示名（文件名） */
	displayName: string;
};

/** 「与选中项比较」菜单项可用性（hidden=不展示 / disabled=置灰 / enabled=可点） */
export type CompareAvailability = 'hidden' | 'disabled' | 'enabled';

/** 相对路径归一（反斜杠转正斜杠，消除来源差异） */
function normRel(rel: string): string {
	return rel.replace(/\\/g, '/');
}

/**
 * 判定目标文件相对当前基线的比较可用性：
 * 无基线或目标即基线自身 → hidden；基线跨根 → disabled（跨根比较置灰禁用）；同根异文件 → enabled。
 * @param sel 当前基线（null=未暂存）
 * @param targetRootKey 目标文件归属根键
 * @param targetRel 目标文件相对路径
 */
export function resolveCompareAvailability(
	sel: ExplorerCompareSelection | null,
	targetRootKey: string,
	targetRel: string,
): CompareAvailability {
	if (!sel) {
		return 'hidden';
	}
	if (sel.rootKey === targetRootKey && normRel(sel.relPath) === normRel(targetRel)) {
		return 'hidden';
	}
	if (sel.rootKey !== targetRootKey) {
		return 'disabled';
	}
	return 'enabled';
}

// 模块级共享状态（多实例订阅同一引用，更新时整体替换触发重渲）
let state: ExplorerCompareSelection | null = null;
const listeners = new Set<() => void>();

/**
 * 写入比较基线（覆盖旧值；引用替换触发订阅者重渲）。
 * @param sel 待暂存的基线文件
 */
export function setCompareSelection(sel: ExplorerCompareSelection): void {
	state = { rootKey: sel.rootKey, relPath: normRel(sel.relPath), displayName: sel.displayName };
	for (const listener of listeners) {
		listener();
	}
}

/** 清空比较基线（比较派发后回收，暂存为一次性消费语义） */
export function clearCompareSelection(): void {
	if (state === null) {
		return;
	}
	state = null;
	for (const listener of listeners) {
		listener();
	}
}

/**
 * 外部 store 订阅（useSyncExternalStore 协议）。
 * @param listener 订阅回调
 */
function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** 比较基线 hook：返回当前暂存（null=未暂存），多实例共享同步 */
export function useCompareSelection(): ExplorerCompareSelection | null {
	return useSyncExternalStore(subscribe, () => state);
}
