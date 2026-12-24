/**
 * filePreviewRangeScroll 测试 — 大文本续读的滚动到底判定。
 */

import { isNearScrollBottom, PREVIEW_RANGE_SCROLL_THRESHOLD } from '../../../../../../agent-chat/src/utils/filePreviewRangeScroll';

describe('isNearScrollBottom', () => {
	it('滚动到距底部容差内返回 true', () => {
		expect(
			isNearScrollBottom({
				scrollTop: 1000,
				clientHeight: 240,
				scrollHeight: 1400,
			})
		).toBe(true);
	});

	it('距底部超过容差返回 false', () => {
		expect(
			isNearScrollBottom({
				scrollTop: 100,
				clientHeight: 240,
				scrollHeight: 1400,
			})
		).toBe(false);
	});

	it('支持自定义容差', () => {
		const geometry = { scrollTop: 1100, clientHeight: 240, scrollHeight: 1400 };
		expect(isNearScrollBottom(geometry, 40)).toBe(false);
		expect(isNearScrollBottom(geometry, 100)).toBe(true);
	});

	it('导出默认容差常量', () => {
		expect(PREVIEW_RANGE_SCROLL_THRESHOLD).toBeGreaterThan(0);
	});
});
