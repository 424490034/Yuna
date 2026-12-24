/**
 * useExplorerDragAutoScroll — 拖拽边缘自动滚动：
 * 光标靠近树容器上下边缘时按帧滚动，dragover 停止超时后终止。
 */

import { useCallback, useRef, type DragEvent } from 'react';
import { DRAG_SCROLL_STOP_MS, resolveDragScroll } from '../explorerDragAutoScroll';

/** hook 参数 */
export type UseExplorerDragAutoScrollParams = {
	/** 树滚动容器解析 */
	scrollContainer?: () => HTMLElement | null;
};

/** hook 产出 */
export type UseExplorerDragAutoScrollResult = {
	/** dragover 时更新滚动方向并重置停止计时 */
	updateAutoScroll: (e: DragEvent) => void;
	/** 停止滚动并清理帧/计时器 */
	stopAutoScroll: () => void;
};

/**
 * 拖拽边缘自动滚动 hook。
 * @param p 滚动容器解析
 */
export function useExplorerDragAutoScroll(p: UseExplorerDragAutoScrollParams): UseExplorerDragAutoScrollResult {
	/** 滚动容器解析快照（事件回调读最新值） */
	const scrollContainerRef = useRef(p.scrollContainer);
	scrollContainerRef.current = p.scrollContainer;
	/** 边缘自动滚动状态（方向/帧句柄/停止计时） */
	const autoScrollRef = useRef<{
		direction: -1 | 0 | 1;
		step: number;
		rafId: number | null;
		stopTimer: ReturnType<typeof setTimeout> | null;
	}>({ direction: 0, step: 0, rafId: null, stopTimer: null });

	/** 停止边缘自动滚动并清理帧/计时器 */
	const stopAutoScroll = useCallback(() => {
		const state = autoScrollRef.current;
		state.direction = 0;
		if (state.rafId !== null) {
			cancelAnimationFrame(state.rafId);
			state.rafId = null;
		}
		if (state.stopTimer !== null) {
			clearTimeout(state.stopTimer);
			state.stopTimer = null;
		}
	}, []);

	/** 按帧推进滚动（方向为 0 时终止） */
	const runAutoScroll = useCallback(() => {
		const state = autoScrollRef.current;
		if (state.direction === 0) {
			state.rafId = null;
			return;
		}
		const el = scrollContainerRef.current?.() ?? null;
		if (el) {
			el.scrollTop += state.direction * state.step;
		}
		state.rafId = requestAnimationFrame(runAutoScroll);
	}, []);

	/** dragover 时更新自动滚动方向并重置停止计时 */
	const updateAutoScroll = useCallback(
		(e: DragEvent) => {
			const el = scrollContainerRef.current?.() ?? null;
			const state = autoScrollRef.current;
			if (!el) {
				stopAutoScroll();
				return;
			}
			const rect = el.getBoundingClientRect();
			const resolved = resolveDragScroll(e.clientY, rect);
			state.direction = resolved.direction;
			state.step = resolved.step;
			if (resolved.direction !== 0 && state.rafId === null) {
				state.rafId = requestAnimationFrame(runAutoScroll);
			}
			if (state.stopTimer !== null) {
				clearTimeout(state.stopTimer);
			}
			state.stopTimer = setTimeout(() => {
				state.stopTimer = null;
				stopAutoScroll();
			}, DRAG_SCROLL_STOP_MS);
		},
		[runAutoScroll, stopAutoScroll],
	);

	return { updateAutoScroll, stopAutoScroll };
}
