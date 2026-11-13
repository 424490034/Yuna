/**
 * openEditorsDrag — 「已打开的编辑器」行拖拽的 DOM 事件处理纯函数。
 * 与组件解耦：只操作事件对象与在途拖拽载荷，不持有 React 状态。
 * 同一行拖拽承载两种语义：行间重排（自定义会话 MIME）与拖出到编辑器区开档（来源标记 + uri-list）。
 */

import { dropPositionFromClientY, type OpenEditorsDropPosition } from './openEditorsCore';
import {
	buildFileUriList,
	isExplorerDragOutDrag,
	isInternalExplorerDrag,
	URI_LIST_MIME,
} from '../utils/explorerDropImport';

/** Open Editors 行拖拽会话标记（与资源管理器树的自定义 MIME 区分，互不接受对方投放） */
export const OPEN_EDITORS_DRAG_MIME = 'application/x-yuna-open-editors-tab';

/** Open Editors 行拖出编辑器区来源标记 MIME（dragstart 写入；编辑器区据此识别拖出开档） */
export const OPEN_EDITORS_DRAGOUT_MIME = 'application/x-yuna-open-editors-dragout';

/** 投放判定结果：internal=行间重排 / external=外部文件拖入 / reject=拒绝 */
export type OpenEditorsDropAcceptance = 'internal' | 'external' | 'reject';

/** 外部文件投放载荷（uris 缺失时仅表示启动开档流程，无可用路径） */
export interface OpenEditorsExternalDropPayload {
	/** 解析出的绝对路径批次（缺失表示未携带 uri-list） */
	uris?: string[];
	/** 投放目标分组 id（平铺视图缺省） */
	groupId?: string;
}

/** 拖拽开始参数 */
export interface BeginOpenEditorsTabDragParams {
	/** 来源 tab id（行间重排用） */
	fromTabId: string;
	/** 标签文件绝对路径（缺省则只写来源标记，不写 uri-list） */
	absPath: string | null;
	/** 是否允许行间重排（false 时只承载拖出开档载荷；缺省 true） */
	reorder?: boolean;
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
	// info 会话标记恒写入（内部重排是否生效由投放方判定）；重排关闭时效果仅保留复制/开档
	const reorder = params.reorder !== false;
	dt.effectAllowed = reorder ? 'all' : 'copy';
	dt.setData(OPEN_EDITORS_DRAG_MIME, params.fromTabId);
	dt.setData('text/plain', params.fromTabId);
	// info 来源标记恒写入（空串），绝对路径缺失时编辑器区仅识别来源、不解析开档
	dt.setData(OPEN_EDITORS_DRAGOUT_MIME, '');
	const uriList = buildOpenEditorsDragOutUriList(params.absPath);
	if (uriList) {
		dt.setData(URI_LIST_MIME, uriList);
	}
}

/** 判定是否为外部文件拖入：系统文件列表 / uri-list / 资源管理器拖出标记 */
export function isExternalOpenEditorsDrop(types: readonly string[]): boolean {
	return (
		types.includes('Files') ||
		types.includes(URI_LIST_MIME) ||
		isExplorerDragOutDrag(types) ||
		isOpenEditorsDragOutDrag(types)
	);
}

/**
 * 拖拽悬停判定：
 * - Open Editors 行拖拽（且不带资源管理器树标记）= internal，供行间重排；
 * - 外部文件拖入 = external，由上层打开到目标组；
 * - 其余（树内拖拽 / 纯文本等）返回 reject（不高亮、不阻止默认）。
 */
export function acceptOpenEditorsDrop(types: readonly string[]): OpenEditorsDropAcceptance {
	if (isOpenEditorsDrag(types)) {
		return isInternalExplorerDrag(types) ? 'reject' : 'internal';
	}
	return isExternalOpenEditorsDrop(types) ? 'external' : 'reject';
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
