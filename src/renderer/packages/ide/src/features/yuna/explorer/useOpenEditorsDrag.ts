/**
 * useOpenEditorsDrag — 「已打开的编辑器」行拖拽重排编排：
 * 持有悬停指示线状态（tab id + 落点），行级 drag 事件回调只操作事件对象，
 * 投放时计算组内插入下标并经 onReorder 上抛（重排纯逻辑见 openEditorsCore）。
 */

import { useCallback, useState, type DragEvent } from 'react';
import { reorderIndexForDrop, type OpenEditorsDropPosition } from './openEditorsCore';
import {
	acceptOpenEditorsDrop,
	beginOpenEditorsTabDrag,
	endOpenEditorsTabDrag,
	hoverPositionFor,
} from './openEditorsDrag';

/** hook 参数 */
export interface UseOpenEditorsDragParams {
	/** 当前渲染顺序的 tab id 序列（重排下标计算输入） */
	tabIds: readonly string[];
	/** 组内重排上抛（来源 tab 落到目标 tab 前/后） */
	onReorder: (fromTabId: string, toTabId: string, position: OpenEditorsDropPosition) => void;
}

/** hook 返回：指示线状态 + 行级 drag 事件回调集 */
export interface UseOpenEditorsDragResult {
	/** 拖拽悬停目标（null = 无悬停） */
	dropTarget: { tabId: string; position: OpenEditorsDropPosition } | null;
	/** 行拖拽开始 */
	handleDragStart: (e: DragEvent, tabId: string) => void;
	/** 行拖拽悬停 */
	handleDragOver: (e: DragEvent, tabId: string) => void;
	/** 行拖拽离开 */
	handleDragLeave: (e: DragEvent, tabId: string) => void;
	/** 行投放 */
	handleDrop: (e: DragEvent, toTabId: string) => void;
	/** 行拖拽结束 */
	handleDragEnd: () => void;
}

/**
 * 行拖拽重排编排 hook。
 * @param params tab 序列与重排回调
 */
export function useOpenEditorsDrag(params: UseOpenEditorsDragParams): UseOpenEditorsDragResult {
	const { tabIds, onReorder } = params;
	/** 拖拽悬停目标（tab id + 落点，驱动指示线；null = 无悬停） */
	const [dropTarget, setDropTarget] = useState<{ tabId: string; position: OpenEditorsDropPosition } | null>(null);

	/** 拖拽开始：登记来源 tab（事件层纯函数） */
	const handleDragStart = useCallback((e: DragEvent, tabId: string) => {
		beginOpenEditorsTabDrag(e.nativeEvent, tabId);
	}, []);

	/** 拖拽悬停：仅 Open Editors 行内拖拽接受投放，并按行内位置高亮插前/插后 */
	const handleDragOver = useCallback((e: DragEvent, tabId: string) => {
		const types = Array.from(e.dataTransfer.types);
		if (acceptOpenEditorsDrop(types) === 'reject') {
			return;
		}
		e.preventDefault();
		const position = hoverPositionFor(e.nativeEvent, e.currentTarget);
		setDropTarget((prev) => (prev?.tabId === tabId && prev.position === position ? prev : { tabId, position }));
	}, []);

	/** 拖离行：清除本行指示线（子元素间移动不误清） */
	const handleDragLeave = useCallback((e: DragEvent, tabId: string) => {
		if (e.currentTarget.contains(e.relatedTarget as Node)) {
			return;
		}
		setDropTarget((prev) => (prev?.tabId === tabId ? null : prev));
	}, []);

	/** 投放：计算组内插入下标并回调重排 */
	const handleDrop = useCallback(
		(e: DragEvent, toTabId: string) => {
			e.preventDefault();
			setDropTarget(null);
			const fromTabId = endOpenEditorsTabDrag(e.nativeEvent);
			if (!fromTabId) {
				return;
			}
			const position = hoverPositionFor(e.nativeEvent, e.currentTarget);
			const toIndex = reorderIndexForDrop(tabIds, fromTabId, toTabId, position);
			if (toIndex != null) {
				onReorder(fromTabId, toTabId, position);
			}
		},
		[onReorder, tabIds],
	);

	/** 拖拽结束：复位指示线 */
	const handleDragEnd = useCallback(() => setDropTarget(null), []);

	return { dropTarget, handleDragStart, handleDragOver, handleDragLeave, handleDrop, handleDragEnd };
}
