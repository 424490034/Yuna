/**
 * openEditorsDrag — 「已打开的编辑器」行拖拽的 DOM 事件处理纯函数。
 * 与组件解耦：只操作事件对象与在途拖拽载荷，不持有 React 状态。
 * 同一行拖拽承载两种语义：行间重排（自定义会话 MIME）与拖出到编辑器区开档（来源标记 + uri-list）。
 */

import { dropPositionFromClientY, type OpenEditorsDropPosition } from './openEditorsCore';
import { buildFileUriList, isInternalExplorerDrag, URI_LIST_MIME } from '../utils/explorerDropImport';

/** Open Editors 行拖拽会话标记（与资源管理器树的自定义 MIME 区分，互不接受对方投放） */
export const OPEN_EDITORS_DRAG_MIME = 'application/x-yuna-open-editors-tab';

/** Open Editors 行拖出编辑器区来源标记 MIME（dragstart 写入；编辑器区据此识别拖出开档） */
export const OPEN_EDITORS_DRAGOUT_MIME = 'application/x-yuna-open-editors-dragout';

/** 拖拽开始参数 */
export interface BeginOpenEditorsTabDragParams {
	/** 来源 tab id（行间重排用） */
	fromTabId: string;
	/** 标签文件绝对路径（缺省则只写来源标记，不写 uri-list） */
	absPath: string | null;
}

/** 判定拖拽源是否为 Open Editors 行（dragover 阶段浏览器仅暴露类型列表） */
export function isOpenEditorsDrag(types: readonly string[]): boolean {
	return types.includes(OPEN_EDITORS_DRAG_MIME);
}

/** 判定拖拽是否来自 Open Editors 行拖出（编辑器区开档判定） */
export function isOpenEditorsDragOutDrag(types: readonly string[]): boolean {
	return types.includes(OPEN_EDITORS_DRAGOUT_MIME);
}

/** 绝对路径 → uri-list 文本（缺省路径返回 null，调用方据此跳过写入） */
export function buildOpenEditorsDragOutUriList(absPath: string | null): string | null {
	return absPath ? buildFileUriList([absPath]) : null;
}

/** 拖拽开始：登记会话标记、来源标记与 uri-list（文本兜底），并允许重排/复制两种效果 */
export function beginOpenEditorsTabDrag(e: DragEvent, params: BeginOpenEditorsTabDragParams): void {
	const dt = e.dataTransfer;
	if (!dt) {
		return;
	}
	dt.effectAllowed = 'all';
	dt.setData(OPEN_EDITORS_DRAG_MIME, params.fromTabId);
	dt.setData('text/plain', params.fromTabId);
	// info 来源标记恒写入（空串），绝对路径缺失时编辑器区仅识别来源、不解析开档
	dt.setData(OPEN_EDITORS_DRAGOUT_MIME, '');
	const uriList = buildOpenEditorsDragOutUriList(params.absPath);
	if (uriList) {
		dt.setData(URI_LIST_MIME, uriList);
	}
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
