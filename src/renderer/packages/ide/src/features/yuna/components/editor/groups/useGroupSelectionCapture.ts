/**
 * useGroupSelectionCapture：组容器级多选修饰键捕获（捕获阶段 mousedown/mouseup）。
 * 官方语义：Ctrl/Cmd 点=切换选中（不激活编辑器）；Shift 点=范围选；
 * 无修饰 mouseup 清除多选。命中修饰键时阻断冒泡，防 tab 默认激活与多选并存。
 */

import { useCallback } from 'react';

/** hook 入参（多选动作分发，未接线时捕获直接放行） */
export interface UseGroupSelectionCaptureParams {
	/** 组 id */
	groupId: string;
	/** Ctrl/Cmd 切换标签选中态 */
	onToggleSelection?: (groupId: string, tabId: string) => void;
	/** Shift 范围选 */
	onRangeSelection?: (groupId: string, tabId: string) => void;
	/** 无修饰键 mouseup 清除多选上报 */
	onMouseUpClearSelection?: (groupId: string) => void;
}

/** 返回挂载到组容器的事件处理器（捕获阶段） */
export interface GroupSelectionCaptureHandlers {
	/** 容器 onMouseDownCapture */
	onMouseDownCapture: (e: React.MouseEvent) => void;
	/** 容器 onMouseUpCapture */
	onMouseUpCapture: (e: React.MouseEvent) => void;
}

/** 从事件目标就近解析标签 id（域内标签 slot 带 data-tab-id） */
function resolveTabId(target: EventTarget | null): string | null {
	const tabEl = (target as HTMLElement | null)?.closest?.('[data-tab-id]');
	return tabEl?.getAttribute('data-tab-id') ?? null;
}

/**
 * 组容器多选修饰键捕获 hook：
 * 仅左键且命中标签 slot 时接管；修饰键分流到多选动作并阻断冒泡。
 */
export function useGroupSelectionCapture({
	groupId,
	onToggleSelection,
	onRangeSelection,
	onMouseUpClearSelection,
}: UseGroupSelectionCaptureParams): GroupSelectionCaptureHandlers {
	/** mousedown 捕获：Ctrl 切换 / Shift 范围选（阻断默认激活语义） */
	const onMouseDownCapture = useCallback(
		(e: React.MouseEvent) => {
			if (e.button !== 0) return;
			const tabId = resolveTabId(e.target);
			if (!tabId) return;
			if (e.ctrlKey || e.metaKey) {
				e.preventDefault();
				e.stopPropagation();
				onToggleSelection?.(groupId, tabId);
				return;
			}
			if (e.shiftKey) {
				e.preventDefault();
				e.stopPropagation();
				onRangeSelection?.(groupId, tabId);
			}
		},
		[groupId, onToggleSelection, onRangeSelection]
	);

	/** mouseup 捕获：无修饰键时上报清除（多选>1 判定由 glue 裁决） */
	const onMouseUpCapture = useCallback(
		(e: React.MouseEvent) => {
			if (e.ctrlKey || e.metaKey || e.shiftKey) return;
			onMouseUpClearSelection?.(groupId);
		},
		[groupId, onMouseUpClearSelection]
	);

	return { onMouseDownCapture, onMouseUpCapture };
}
