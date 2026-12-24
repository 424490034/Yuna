/**
 * useExplorerRowState — 资源管理器行状态与定位原语（事件定位、焦点索引、展开态与父行上溯）。
 * 供鼠标事件编排与键盘分派共用，不直接处理 DOM 事件。
 */

import { useCallback } from 'react';
import type { ExplorerSelectionState } from '../behaviorTable';
import type { ExplorerRow } from '../flattenRows';
import { buildExpandedKey, nestCollapsedKey } from '../flattenRows';

/** hook 参数 */
export type UseExplorerRowStateParams = {
	/** 当前可见行 */
	visibleRows: ExplorerRow[];
	/** 选择状态 */
	selection: ExplorerSelectionState;
	/** 更新选择状态 */
	setSelection: (s: ExplorerSelectionState) => void;
	/** 行 key → 可见行索引 */
	keyIndex: Map<string, number>;
	/** 展开状态键集合 */
	expanded: ReadonlySet<string>;
	/** 切换目录展开（懒加载） */
	toggleDir: (rootKey: string, rel: string) => void;
	/** 切换展开键（文件嵌套行） */
	toggleExpandedKey: (key: string) => void;
	/** 标记目录行加载中 */
	markPendingDir: (key: string) => void;
	/** 文件嵌套默认展开 */
	fileNestingExpand: boolean;
};

/** hook 产出 */
export type ExplorerRowState = {
	/** 由事件目标定位行 */
	rowFromEvent: (e: { target: EventTarget | null }) => { index: number; row: ExplorerRow } | null;
	/** 聚焦并单选指定索引行 */
	focusIndex: (index: number) => void;
	/** 行是否处于展开态 */
	isRowExpanded: (row: ExplorerRow) => boolean;
	/** 切换行展开 */
	toggleRowExpanded: (row: ExplorerRow) => void;
	/** 点击是否落在展开箭头上 */
	isTwistieTarget: (target: EventTarget | null) => boolean;
	/** 焦点移到当前行的父行 */
	focusParentOf: (row: ExplorerRow) => void;
};

/**
 * 创建行状态与定位原语。
 * @param p 行数据、选择与展开状态
 */
export function useExplorerRowState(p: UseExplorerRowStateParams): ExplorerRowState {
	/** 由事件目标定位行（容器级事件委托） */
	const rowFromEvent = useCallback(
		(e: { target: EventTarget | null }): { index: number; row: ExplorerRow } | null => {
			const el = (e.target as HTMLElement | null)?.closest('[data-key]');
			if (!el) {
				return null;
			}
			const idx = p.keyIndex.get(el.getAttribute('data-key') ?? '');
			return idx === undefined ? null : { index: idx, row: p.visibleRows[idx] };
		},
		[p.keyIndex, p.visibleRows],
	);

	/** 聚焦并单选指定索引行 */
	const focusIndex = useCallback(
		(index: number) => {
			const row = p.visibleRows[Math.max(0, Math.min(p.visibleRows.length - 1, index))];
			if (row) {
				p.setSelection({ focusKey: row.key, selected: new Set([row.key]), anchorKey: row.key });
			}
		},
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[p.visibleRows, p.setSelection],
	);

	/** 行是否处于展开态（目录查展开集合；文件嵌套按 expand 默认值切换折叠标记） */
	const isRowExpanded = useCallback(
		(row: ExplorerRow): boolean => {
			if (row.isTruncationMarker) {
				return false;
			}
			if (row.node.kind === 'dir') {
				return p.expanded.has(row.key);
			}
			if (row.nestedCount > 0) {
				return p.fileNestingExpand ? !p.expanded.has(nestCollapsedKey(row.key)) : p.expanded.has(row.key);
			}
			return false;
		},
		[p.expanded, p.fileNestingExpand],
	);

	/** 切换行展开（目录走懒加载；文件嵌套行仅改展开集合） */
	const toggleRowExpanded = useCallback(
		(row: ExplorerRow) => {
			if (row.isTruncationMarker) {
				return;
			}
			if (row.node.kind === 'dir') {
				// 展开未加载目录：先标记行加载中（模型加载完成后按 loaded 收口）
				if (!p.expanded.has(row.key) && !row.node.loaded) {
					p.markPendingDir(row.key);
				}
				p.toggleDir(row.node.rootKey, row.node.rel);
				return;
			}
			if (row.nestedCount > 0) {
				p.toggleExpandedKey(p.fileNestingExpand ? nestCollapsedKey(row.key) : row.key);
			}
		},
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[p.toggleDir, p.toggleExpandedKey, p.fileNestingExpand, p.expanded, p.markPendingDir],
	);

	/** 点击是否落在展开箭头上（arrow 区域优先展开/折叠，不触发打开） */
	const isTwistieTarget = useCallback(
		(target: EventTarget | null) => Boolean((target as HTMLElement | null)?.closest('.monaco-tl-twistie')),
		[],
	);

	/** 焦点移到当前行的父行（压缩链祖先向上爬到首个有行的节点） */
	const focusParentOf = useCallback(
		(row: ExplorerRow) => {
			/** 祖先节点游标 */
			let ancestor = row.node.parent;
			while (ancestor) {
				const idx = p.keyIndex.get(buildExpandedKey(ancestor.rootKey, ancestor.rel));
				if (idx !== undefined) {
					focusIndex(idx);
					return;
				}
				ancestor = ancestor.parent;
			}
		},
		[p.keyIndex, focusIndex],
	);

	return { rowFromEvent, focusIndex, isRowExpanded, toggleRowExpanded, isTwistieTarget, focusParentOf };
}
