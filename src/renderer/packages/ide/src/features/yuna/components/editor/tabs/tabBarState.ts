/**
 * tabBarState — tab 栏容器交互纯逻辑（从 EditorTabsControl 拆出）。
 * 滚轮切换门禁 + dragover 插入边合成。React 状态仍由容器持有。
 */
import { computeTabInsertEdge, resolveDropTargetEdge, type TabInsertEdge } from '../../../utils/tabInsertEdge';

/** 滚轮方向判定（横滚兜底兼容：deltaY 优先，触屏 deltaX 参与合成） */
export function wheelDirection(deltaX: number, deltaY: number): 1 | -1 {
	return deltaX + deltaY > 0 ? 1 : -1;
}

/** dragover 命中记录（tab id + 光标 + 目标几何） */
export interface DragOverState {
	/** 目标 tab id */
	tabId: string;
	/** 光标 X（client 坐标） */
	clientX: number;
	/** 目标 tab 几何（left/width） */
	rect: { left: number; width: number };
}

/** 合成某 tab 的插入边（目标不存在 dragover 或不在列表时 undefined） */
export function computeInsertEdgeOf(
	dragOver: DragOverState | null,
	tabId: string,
	tabIds: readonly string[]
): TabInsertEdge | undefined {
	if (!dragOver || dragOver.tabId !== tabId) {
		return undefined;
	}
	const idx = tabIds.indexOf(tabId);
	const side = computeTabInsertEdge(dragOver.clientX, dragOver.rect);
	return resolveDropTargetEdge(idx, tabIds.length, side);
}

/** 判定事件目标是否为标签栏空白区（容器自身或滚动容器层） */
export function isTabsBarBlankArea(target: EventTarget | null, currentTarget: EventTarget): boolean {
	if (target === currentTarget) {
		return true;
	}
	const el = target as HTMLElement | null;
	return el?.classList?.contains('ref-editor-group-tabs-scroll') === true;
}
