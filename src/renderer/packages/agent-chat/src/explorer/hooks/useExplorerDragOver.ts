/**
 * useExplorerDragOver — 行/空白区拖入判定：
 * 内部/仓外类型识别、根重排插入线、只读目标拒绝、跨窗口在途载荷不可读时按目标可投性放行。
 */

import { useCallback, useRef, type DragEvent } from 'react';
import { buildExpandedKey, type ExplorerRow } from '../flattenRows';
import type { WorkspaceExplorerActions } from '../types';
import {
	canDropInternalInto,
	getExplorerDragPayload,
	isExternalFilesDrag,
	isInternalExplorerDrag,
	type ExplorerDragPayload,
} from '../../utils/explorerDropImport';
import { destDirForRow, parentRelOf, segmentIndexFromEvent } from './explorerDragTargets';

/** hook 参数 */
export type UseExplorerDragOverParams = {
	/** 是否启用拖拽 */
	enabled: boolean;
	/** 动作桥解析（按行所属根） */
	actionsOfRow: (row: ExplorerRow | null) => WorkspaceExplorerActions | null;
	/** 行所属根键解析 */
	rootKeyOfRow: (row: ExplorerRow | null) => string;
	/** 只读判定 */
	isReadonlyRel?: (rootKey: string, rel: string, isDir: boolean) => boolean;
	/** 设置投放高亮行键 */
	setDropTargetKey: (key: string | null) => void;
	/** 设置根重排插入线 */
	setDropIndicator: (v: { key: string; position: 'before' | 'after' } | null) => void;
	/** 根重排插入位置镜像 */
	dropPositionRef: { current: 'before' | 'after' };
	/** 边缘自动滚动更新 */
	updateAutoScroll: (e: DragEvent) => void;
	/** 清除悬停自动展开计时 */
	clearHover: () => void;
	/** 处理目标行悬停自动展开 */
	handleHover: (row: ExplorerRow | null, rootKey: string) => void;
	/** 解析可重排目标根键（不可重排返回 null） */
	resolveRootReorderTarget: (payload: ExplorerDragPayload, row: ExplorerRow | null) => string | null;
};

/**
 * 拖入判定 hook。
 * @param p 拖拽开关/动作桥/视觉状态/悬停与重排解析
 * @returns 拖入事件处理器
 */
export function useExplorerDragOver(p: UseExplorerDragOverParams): (e: DragEvent, row: ExplorerRow | null) => void {
	const { enabled, updateAutoScroll, clearHover, handleHover, resolveRootReorderTarget } = p;
	/** 参数快照（事件回调读最新值） */
	const latestRef = useRef(p);
	latestRef.current = p;

	return useCallback(
		(e: DragEvent, row: ExplorerRow | null) => {
			// 拖拽中维护边缘自动滚动（与动作桥可用性无关）
			updateAutoScroll(e);
			const { actionsOfRow, rootKeyOfRow, isReadonlyRel, setDropTargetKey, setDropIndicator, dropPositionRef } =
				latestRef.current;
			if (!enabled || !actionsOfRow(row)) {
				return;
			}
			const currentRootKey = rootKeyOfRow(row);
			const dt = e.dataTransfer;
			const types = Array.from(dt.types);
			const internal = isInternalExplorerDrag(types);
			if (!internal && !isExternalFilesDrag(types)) {
				return;
			}
			// 根重排：仅参考根之间、落在根行上下半区
			const rootPayload = internal ? getExplorerDragPayload() : null;
			if (rootPayload?.isRoot) {
				const targetRootKey = resolveRootReorderTarget(rootPayload, row);
				if (!targetRootKey || !row) {
					dt.dropEffect = 'none';
					setDropIndicator(null);
					setDropTargetKey(null);
					return;
				}
				e.preventDefault();
				e.stopPropagation();
				const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
				const position = e.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
				dropPositionRef.current = position;
				dt.dropEffect = 'move';
				clearHover();
				setDropTargetKey(null);
				setDropIndicator({ key: row.key, position });
				return;
			}
			const segmentIndex = segmentIndexFromEvent(e);
			const dest = destDirForRow(row, segmentIndex);
			// 只读目标目录拒绝投放
			if (currentRootKey && isReadonlyRel?.(currentRootKey, dest, true)) {
				dt.dropEffect = 'none';
				clearHover();
				setDropTargetKey(null);
				return;
			}
			/** 修饰键按下表示复制语义 */
			const copyMode = e.ctrlKey || e.metaKey || e.altKey;
			if (internal) {
				// 在途载荷可读（同窗口）：跨根/自嵌套/无可处理项/截断标记行 → 拒绝光标（不 preventDefault）
				const payload = getExplorerDragPayload();
				if (payload) {
					if (
						row?.isTruncationMarker ||
						!canDropInternalInto({
							payload,
							destDirRel: dest,
							rootKey: currentRootKey,
							parentRelOf,
							copy: copyMode,
						})
					) {
						dt.dropEffect = 'none';
						clearHover();
						setDropTargetKey(null);
						return;
					}
				} else if (row?.isTruncationMarker) {
					// 跨窗口在途载荷不可读：按目标可投性判断，截断标记行仍拒绝
					dt.dropEffect = 'none';
					clearHover();
					setDropTargetKey(null);
					return;
				}
			} else if (row?.isTruncationMarker) {
				dt.dropEffect = 'none';
				return;
			}
			e.preventDefault();
			// 行内事件阻止冒泡：否则树容器（仓根投放目标）同时进入投放态形成双重高亮
			e.stopPropagation();
			dt.dropEffect = internal && !(e.ctrlKey || e.metaKey || e.altKey) ? 'move' : 'copy';
			setDropTargetKey(row ? row.key : buildExpandedKey(currentRootKey, ''));
			// 目录行悬停 500ms 自动展开（同目标不重臂；已展开/已自动展开不重复 toggle）
			handleHover(row, currentRootKey);
		},
		[enabled, clearHover, handleHover, resolveRootReorderTarget, updateAutoScroll],
	);
}
