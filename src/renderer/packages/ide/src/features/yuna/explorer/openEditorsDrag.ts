/**
 * openEditorsDrag — 「已打开的编辑器」行拖拽重排的 DOM 事件处理纯函数。
 * 与组件解耦：只操作事件对象与在途拖拽载荷，不持有 React 状态。
 */

import { dropPositionFromClientY, type OpenEditorsDropPosition } from './openEditorsCore';
import { isInternalExplorerDrag } from '../utils/explorerDropImport';

/** Open Editors 行拖拽会话标记（与资源管理器树的自定义 MIME 区分，互不接受对方投放） */
export const OPEN_EDITORS_DRAG_MIME = 'application/x-yuna-open-editors-tab';

/** 判定拖拽源是否为 Open Editors 行（dragover 阶段浏览器仅暴露类型列表） */
export function isOpenEditorsDrag(types: readonly string[]): boolean {
	return types.includes(OPEN_EDITORS_DRAG_MIME);
}

/** 拖拽开始：登记会话标记与来源 tab id（文本兜底），并声明 move 效果 */
export function beginOpenEditorsTabDrag(e: DragEvent, fromTabId: string): void {
	const dt = e.dataTransfer;
	if (!dt) {
		return;
	}
	dt.effectAllowed = 'move';
	dt.setData(OPEN_EDITORS_DRAG_MIME, fromTabId);
	dt.setData('text/plain', fromTabId);
}

/** 拖拽悬停判定：仅 Open Editors 行拖拽可投放；返回 reject 表示拒绝（不高亮、不阻止默认） */
export function acceptOpenEditorsDrop(types: readonly string[]): OpenEditorsDropPosition | 'reject' {
	if (!isOpenEditorsDrag(types) || isInternalExplorerDrag(types)) {
		return 'reject';
	}
	return 'before';
}

/** 拖拽悬停落点：按光标相对行几何中心的位置返回插前/插后 */
export function hoverPositionFor(e: DragEvent, row: Element): OpenEditorsDropPosition {
	const rect = row.getBoundingClientRect();
	return dropPositionFromClientY(e.clientY, rect.top, rect.height);
}

/** 拖拽结束/取消：读取来源 tab id（文本兜底），来源缺失时返回 null */
export function endOpenEditorsTabDrag(e: DragEvent): string | null {
	const dt = e.dataTransfer;
	if (!dt) {
		return null;
	}
	const raw = dt.getData(OPEN_EDITORS_DRAG_MIME) || dt.getData('text/plain');
	return raw || null;
}
