/**
 * explorerDragAutoScroll 单测 — 边缘距离 → 步长/方向换算。
 */

import {
	computeDragScrollStep,
	DRAG_SCROLL_EDGE,
	DRAG_SCROLL_MAX_STEP,
	resolveDragScroll,
} from '../../../../../../agent-chat/src/explorer/explorerDragAutoScroll';

describe('computeDragScrollStep', () => {
	it('贴边步长最大且不超过上限', () => {
		const step = computeDragScrollStep(0);
		expect(step).toBeCloseTo(10.5);
		expect(step).toBeLessThanOrEqual(DRAG_SCROLL_MAX_STEP);
	});

	it('超出边缘阈值不滚动', () => {
		expect(computeDragScrollStep(DRAG_SCROLL_EDGE)).toBe(0);
		expect(computeDragScrollStep(DRAG_SCROLL_EDGE + 10)).toBe(0);
	});

	it('阈值内按线性递增并封顶', () => {
		const step = computeDragScrollStep(DRAG_SCROLL_EDGE - 10);
		expect(step).toBeGreaterThan(0);
		expect(step).toBeLessThanOrEqual(DRAG_SCROLL_MAX_STEP);
	});
});

describe('resolveDragScroll', () => {
	const rect = { top: 100, bottom: 300 };

	it('靠近顶部向上滚动', () => {
		expect(resolveDragScroll(110, rect).direction).toBe(-1);
	});

	it('靠近底部向下滚动', () => {
		expect(resolveDragScroll(290, rect).direction).toBe(1);
	});

	it('中部不滚动', () => {
		expect(resolveDragScroll(200, rect)).toEqual({ direction: 0, step: 0 });
	});
});
