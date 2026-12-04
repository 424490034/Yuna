/**
 * 长会话窗口预算测试：贴底回收起点、行数上限、内容上限与吸顶行惰性布局开关。
 */
import {
	CHAT_WINDOW_MAX_CONTENT_EXTRA_PX,
	CHAT_WINDOW_MAX_CONTENT_VIEWPORT_MULT,
	CHAT_WINDOW_MAX_MOUNTED_ROWS,
	resolveChatWindowMaxContentPx,
	resolveTrimmedWindowStart,
	shouldUseLazyRowVisibility,
} from '../chatVirtualWindow';

/** 构造固定行高的行高读取器 */
function constantHeights(height: number): (index: number) => number {
	return () => height;
}

describe('resolveChatWindowMaxContentPx', () => {
	it('按视口倍数加固定缓冲计算内容上限', () => {
		expect(resolveChatWindowMaxContentPx(600)).toBe(
			600 * CHAT_WINDOW_MAX_CONTENT_VIEWPORT_MULT + CHAT_WINDOW_MAX_CONTENT_EXTRA_PX
		);
	});

	it('视口高度非法时只保留固定缓冲', () => {
		expect(resolveChatWindowMaxContentPx(0)).toBe(CHAT_WINDOW_MAX_CONTENT_EXTRA_PX);
	});
});

describe('resolveTrimmedWindowStart', () => {
	it('内容未明显超出上限时不回收', () => {
		expect(
			resolveTrimmedWindowStart({
				startIndex: 10,
				length: 40,
				viewportHeight: 600,
				getRowHeight: constantHeights(120),
				gapPx: 20,
				renderedContentPx: 3000,
			})
		).toBe(10);
	});

	it('按行数上限回收，且不越过行数上限', () => {
		const length = 1000;
		const nextStart = resolveTrimmedWindowStart({
			startIndex: 0,
			length,
			viewportHeight: 200,
			getRowHeight: constantHeights(1),
			gapPx: 0,
			renderedContentPx: 1_000_000,
		});
		expect(length - nextStart).toBe(CHAT_WINDOW_MAX_MOUNTED_ROWS);
	});

	it('按内容上限回收，保留内容不超出上限', () => {
		const length = 1000;
		const viewportHeight = 600;
		const nextStart = resolveTrimmedWindowStart({
			startIndex: 0,
			length,
			viewportHeight,
			getRowHeight: constantHeights(100),
			gapPx: 20,
			renderedContentPx: 1_000_000,
		});
		const maxContentPx = resolveChatWindowMaxContentPx(viewportHeight);
		const keptRows = length - nextStart;
		const keptContentPx = keptRows === 0 ? 0 : keptRows * 100 + (keptRows - 1) * 20;
		expect(keptContentPx).toBeLessThanOrEqual(maxContentPx);
		expect(keptRows).toBeGreaterThan(1);
	});

	it('只回收不回退：计算结果小于当前起点时保持当前起点', () => {
		expect(
			resolveTrimmedWindowStart({
				startIndex: 990,
				length: 1000,
				viewportHeight: 600,
				getRowHeight: constantHeights(100),
				gapPx: 20,
				renderedContentPx: 1_000_000,
			})
		).toBe(990);
	});

	it('单行超出预算时仍保留末尾一行', () => {
		expect(
			resolveTrimmedWindowStart({
				startIndex: 0,
				length: 20,
				viewportHeight: 300,
				getRowHeight: constantHeights(100_000),
				gapPx: 20,
				renderedContentPx: 1_000_000,
			})
		).toBe(19);
	});

	it('保留内容不低于最小保底高度，避免与向上扩片互相拉扯', () => {
		const length = 10;
		const viewportHeight = 300;
		// 单行 900px：常规回收会保留 2 行（1800px），低于扩片预算 2500px
		const trimmedStart = resolveTrimmedWindowStart({
			startIndex: 0,
			length,
			viewportHeight,
			getRowHeight: constantHeights(900),
			gapPx: 0,
			renderedContentPx: 1_000_000,
			minKeptContentPx: 2500,
		});
		expect(length - trimmedStart).toBe(3);
	});

	it('minKeptContentPx 缺省时保持原有内容上限行为', () => {
		const length = 10;
		const trimmedStart = resolveTrimmedWindowStart({
			startIndex: 0,
			length,
			viewportHeight: 300,
			getRowHeight: constantHeights(900),
			gapPx: 0,
			renderedContentPx: 1_000_000,
		});
		expect(length - trimmedStart).toBe(2);
	});

	it('空列表返回 0', () => {
		expect(
			resolveTrimmedWindowStart({
				startIndex: 0,
				length: 0,
				viewportHeight: 600,
				getRowHeight: constantHeights(100),
				gapPx: 20,
				renderedContentPx: 0,
			})
		).toBe(0);
	});
});

describe('shouldUseLazyRowVisibility', () => {
	it('吸顶用户行保持真实绘制', () => {
		expect(shouldUseLazyRowVisibility({ isStickyRow: true })).toBe(false);
	});

	it('普通历史行启用惰性布局', () => {
		expect(shouldUseLazyRowVisibility({ isStickyRow: false })).toBe(true);
	});
});
