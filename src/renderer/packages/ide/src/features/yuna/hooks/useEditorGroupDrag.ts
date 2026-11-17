/**
 * useEditorGroupDrag：组容器拖拽悬停状态投影（dragover 事件 → overlay 区块）。
 * 只消费 computeGroupDropRegion 纯函数结果；overlay 兜底清理（dragleave + 300ms 调度器）在此接线。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { computeGroupDropRegion, type GroupDropRegion, type GroupSplitDirection } from '../utils/editorGroupDragZones';

/** 拖拽命中状态（overlay 渲染输入） */
export interface GroupDragOverState {
	/** overlay 高亮区块 */
	region: GroupDropRegion;
	/** 投放时将执行的拆分方向（center=null） */
	splitDirection: GroupSplitDirection | null;
	/** 是否禁用拆分（整组移动语义，overlay 全区显示） */
	mergeOnly: boolean;
}

/** overlay 兜底清理延迟（毫秒，官方 RunOnceScheduler 同值） */
export const DRAG_OVERLAY_CLEANUP_DELAY_MS = 300;

/** hook 入参 */
export interface UseEditorGroupDragParams {
	/** 默认拆分方向（openSideBySideDirection 设置；true=垂直偏好） */
	preferSplitVertically: boolean;
	/** 拆分开关（splitOnDragAndDrop 设置） */
	enableSplitting: boolean;
	/** 投放回调（携带命中结果；zone=split 方向或 center） */
	onDropResolved: (result: GroupDragOverState, position: { x: number; y: number }) => void;
}

/** hook 返回（挂载到组容器的事件处理器 + 当前 overlay 状态） */
export interface UseEditorGroupDragResult {
	/** 当前 dragover 命中状态（null=隐藏 overlay） */
	dragOverState: GroupDragOverState | null;
	/** 组容器 dragover 处理器 */
	onDragOver: (e: React.DragEvent) => void;
	/** 组容器 dragleave 处理器（离组即隐藏） */
	onDragLeave: (e: React.DragEvent) => void;
	/** 组容器 drop 处理器（读取命中结果并清理 overlay） */
	onDrop: (e: React.DragEvent) => void;
	/** 组容器 dragend 兜底清理 */
	onDragEnd: () => void;
}

/** 判定拖拽事件是否携带本编辑器标签载荷（DROP_MIME 探测） */
function hasEditorTabPayload(e: React.DragEvent): boolean {
	return Array.from(e.dataTransfer.types).includes('application/x-yuna-editor-tab');
}

/**
 * 组容器拖拽悬停状态投影 hook：
 * dragover 时按命中矩阵求 overlay 区块（Alt 修饰键反转拆分偏好）；
 * dragleave/dragend 即时隐藏，300ms 调度器兜底清理（防卡死双保险）。
 */
export function useEditorGroupDrag({
	preferSplitVertically,
	enableSplitting,
	onDropResolved,
}: UseEditorGroupDragParams): UseEditorGroupDragResult {
	// overlay 当前命中状态（null=隐藏）
	const [dragOverState, setDragOverState] = useState<GroupDragOverState | null>(null);
	// 最新命中结果 ref（drop 时读取；state 异步刷新可能滞后）
	const pendingResultRef = useRef<GroupDragOverState | null>(null);
	// 兜底清理定时器（300ms 无 dragover 即隐藏，防 dragleave 丢失）
	const cleanupTimerRef = useRef<number | null>(null);

	/** 取消兜底定时器 */
	const cancelCleanup = useCallback(() => {
		if (cleanupTimerRef.current != null) {
			window.clearTimeout(cleanupTimerRef.current);
			cleanupTimerRef.current = null;
		}
	}, []);

	/** 隐藏 overlay 并取消兜底定时器 */
	const hideOverlay = useCallback(() => {
		cancelCleanup();
		pendingResultRef.current = null;
		setDragOverState(null);
	}, [cancelCleanup]);

	// 卸载时兜底清理（定时器残留防护）
	useEffect(() => () => cancelCleanup(), [cancelCleanup]);

	/** dragover：命中矩阵求区块 + 调度兜底清理 */
	const onDragOver = useCallback(
		(e: React.DragEvent) => {
			if (!hasEditorTabPayload(e) && !Array.from(e.dataTransfer.types).includes('Files')) {
				return;
			}
			e.preventDefault();
			const rect = e.currentTarget.getBoundingClientRect();
			const isDraggingGroup = Array.from(e.dataTransfer.types).includes('application/x-yuna-editor-group');
			// Alt（Win/Linux）按住临时反转拆分偏好（splitOnDragAndDrop 互换语义）
			const result: GroupDragOverState = {
				...computeGroupDropRegion(
					{ x: e.clientX - rect.left, y: e.clientY - rect.top },
					{ width: rect.width, height: rect.height },
					preferSplitVertically,
					enableSplitting,
					isDraggingGroup,
					e.altKey
				),
				mergeOnly: !enableSplitting,
			};
			pendingResultRef.current = result;
			setDragOverState(result);
			// 每次有效 dragover 重置兜底定时器（悬停期间保持显示）
			cancelCleanup();
			cleanupTimerRef.current = window.setTimeout(hideOverlay, DRAG_OVERLAY_CLEANUP_DELAY_MS);
		},
		[preferSplitVertically, enableSplitting, hideOverlay, cancelCleanup]
	);

	/** dragleave：仅离组（relatedTarget 不在容器内）时隐藏 */
	const onDragLeave = useCallback(
		(e: React.DragEvent) => {
			if (e.currentTarget.contains(e.relatedTarget as Node)) return;
			hideOverlay();
		},
		[hideOverlay]
	);

	/** drop：读取最新命中结果上抛并隐藏 overlay */
	const onDrop = useCallback(
		(e: React.DragEvent) => {
			const result = pendingResultRef.current;
			hideOverlay();
			if (!result) return;
			e.preventDefault();
			onDropResolved(result, { x: e.clientX, y: e.clientY });
		},
		[hideOverlay, onDropResolved]
	);

	return { dragOverState, onDragOver, onDragLeave, onDrop, onDragEnd: hideOverlay };
}
