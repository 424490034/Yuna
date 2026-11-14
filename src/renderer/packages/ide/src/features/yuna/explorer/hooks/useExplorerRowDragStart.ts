/**
 * useExplorerRowDragStart — 行拖拽开始：
 * 构造在途载荷（多选整批、嵌套整组）、写自定义 MIME 与拖出 uri-list。
 */

import { useCallback, type DragEvent } from 'react';
import type { ExplorerRow } from '../flattenRows';
import type { ExplorerSelectionState } from '../behaviorTable';
import type { WorkspaceExplorerActions } from '../types';
import {
	EXPLORER_DRAG_MIME,
	EXPLORER_DRAGOUT_MIME,
	URI_LIST_MIME,
	buildFileUriList,
	serializeExplorerDragPayload,
	setExplorerDragPayload,
} from '../../utils/explorerDropImport';

/** hook 参数 */
export type UseExplorerRowDragStartParams = {
	/** 是否启用拖拽 */
	enabled: boolean;
	/** 当前选择 */
	selection: ExplorerSelectionState;
	/** 行键 → 索引映射（dragStart 整批条目定位） */
	keyIndex: Map<string, number>;
	/** 可见行 */
	rows: ExplorerRow[];
	/** 根重排回调（根行拖拽用） */
	onReorderRoots?: (sourceRootKey: string, targetRootKey: string, position: 'before' | 'after') => void;
	/** 可重排根键集合 */
	reorderableRootKeys?: readonly string[];
	/** 行相对路径 → 绝对路径解析快照 */
	resolveAbsPathRef: { current: ((rootKey: string, relPath: string) => string | null) | undefined };
	/** 动作桥解析快照 */
	actionsRef: { current: (row: ExplorerRow | null) => WorkspaceExplorerActions | null };
};

/**
 * 行拖拽开始 hook。
 * @param p 拖拽开关/选择/行索引/根重排与解析快照
 * @returns 拖拽开始事件处理器
 */
export function useExplorerRowDragStart(p: UseExplorerRowDragStartParams): (e: DragEvent, row: ExplorerRow) => void {
	const { enabled, selection, keyIndex, rows, onReorderRoots, reorderableRootKeys } = p;

	return useCallback(
		(e: DragEvent, row: ExplorerRow) => {
			if (!enabled) {
				e.preventDefault();
				return;
			}
			/**
			 * 拖出开档 uri-list 写入（仅文件条目参与：目录拖出按文件打开会产生坏 tab）；
			 * 全部条目可解析绝对路径才写，部分缺失宁可不写防开错档
			 */
			const writeDragOutUris = (items: { rootKey: string; rel: string; isDir: boolean }[]) => {
				const resolve = p.resolveAbsPathRef.current;
				if (!resolve) {
					return;
				}
				const absPaths: string[] = [];
				for (const item of items) {
					if (item.isDir) {
						continue;
					}
					const abs = resolve(item.rootKey, item.rel);
					if (!abs) {
						return;
					}
					absPaths.push(abs);
				}
				if (absPaths.length === 0) {
					return;
				}
				e.dataTransfer.setData(URI_LIST_MIME, buildFileUriList(absPaths));
				e.dataTransfer.setData(EXPLORER_DRAGOUT_MIME, '');
			};
			// 根行拖拽 = 多根工作区重排（仅参考根参与）
			const isRootRow = row.node.rel === '' && row.node.kind === 'dir';
			if (isRootRow && onReorderRoots && reorderableRootKeys?.includes(row.node.rootKey)) {
				const payload = { rootKey: row.node.rootKey, items: [], isRoot: true };
				setExplorerDragPayload(payload);
				e.dataTransfer.effectAllowed = 'move';
				e.dataTransfer.setData(EXPLORER_DRAG_MIME, serializeExplorerDragPayload(payload));
				return;
			}
			const actions = p.actionsRef.current(row);
			if (!actions || row.isTruncationMarker) {
				e.preventDefault();
				return;
			}
			const rootKey = row.node.rootKey;
			// 拖拽行在多选集合内时整批携带；跨根多选仅携带同根本行所在根的条目（跨根拖拽禁止）
			const sourceRows =
				selection.selected.has(row.key) && selection.selected.size > 1
					? [...selection.selected]
							.map((k) => keyIndex.get(k))
							.filter((i): i is number => i !== undefined)
							.map((i) => rows[i])
							.filter((r) => !r.isTruncationMarker && r.node.rootKey === rootKey)
					: [row];
			// info 折叠的嵌套父文件：整组携带其嵌套子文件（落点后由扫描自然恢复嵌套关系）
			const payloadItems = sourceRows.map((r) => ({ rel: r.node.rel, isDir: r.node.kind === 'dir' }));
			const knownRels = new Set(payloadItems.map((item) => item.rel));
			sourceRows.forEach((r) => {
				(r.nestedRels ?? []).forEach((nestedRel) => {
					if (knownRels.has(nestedRel)) {
						return;
					}
					knownRels.add(nestedRel);
					payloadItems.push({ rel: nestedRel, isDir: false });
				});
			});
			const payload = { rootKey, items: payloadItems };
			setExplorerDragPayload(payload);
			e.dataTransfer.effectAllowed = 'copyMove';
			e.dataTransfer.setData(EXPLORER_DRAG_MIME, serializeExplorerDragPayload(payload));
			// 拖出标记与 uri-list：仅文件条目参与（目录开档语义不在本功能范围）
			writeDragOutUris(
				sourceRows.map((r) => ({ rootKey: r.node.rootKey, rel: r.node.rel, isDir: r.node.kind === 'dir' })),
			);
		},
		[enabled, onReorderRoots, reorderableRootKeys, selection.selected, keyIndex, rows, p.resolveAbsPathRef, p.actionsRef],
	);
}
