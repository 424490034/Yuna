/**
 * explorerDragAutoScroll — 拖拽边缘自动滚动纯函数。
 *
 * 光标进入树容器上/下边缘 35px 内开始按帧滚动，
 * 步长随靠近边缘程度线性增大并限制在 14px 内；dragover 停止 1000ms 后终止滚动。
 */

/** 触发自动滚动的边缘阈值（像素） */
export const DRAG_SCROLL_EDGE = 35;

/** 单帧最大滚动步长（像素） */
export const DRAG_SCROLL_MAX_STEP = 14;

/** dragover 停止后自动滚动保留时长（毫秒） */
export const DRAG_SCROLL_STOP_MS = 1000;

/** 自动滚动方向（-1=向上，0=不滚动，1=向下） */
export type DragScrollDirection = -1 | 0 | 1;

/**
 * 计算单帧滚动步长（正数）。
 * @param distanceFromEdge 光标距边缘的像素距离（0 表示贴边）
 */
export function computeDragScrollStep(distanceFromEdge: number): number {
	if (!Number.isFinite(distanceFromEdge) || distanceFromEdge >= DRAG_SCROLL_EDGE) {
		return 0;
	}
	const step = 0.3 * (DRAG_SCROLL_EDGE - Math.max(0, distanceFromEdge));
	return Math.min(DRAG_SCROLL_MAX_STEP, Math.max(0, step));
}

/**
 * 根据光标纵坐标与容器边界计算滚动方向与步长。
 * @param pointerY 光标视口纵坐标
 * @param rect 树容器边界矩形
 * @returns 方向与步长（方向为 0 时不滚动）
 */
export function resolveDragScroll(
	pointerY: number,
	rect: { top: number; bottom: number },
): { direction: DragScrollDirection; step: number } {
	/** 距顶边距离 */
	const fromTop = pointerY - rect.top;
	if (fromTop < DRAG_SCROLL_EDGE) {
		return { direction: -1, step: computeDragScrollStep(fromTop) };
	}
	/** 距底边距离 */
	const fromBottom = rect.bottom - pointerY;
	if (fromBottom < DRAG_SCROLL_EDGE) {
		return { direction: 1, step: computeDragScrollStep(fromBottom) };
	}
	return { direction: 0, step: 0 };
}
