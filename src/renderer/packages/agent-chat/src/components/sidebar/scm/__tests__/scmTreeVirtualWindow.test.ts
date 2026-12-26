/**
 * scmTreeVirtualWindow 单测：视口窗口、上下占位与边界钳制。
 */
import {
	computeScmTreeVirtualWindow,
	createInitialScmTreeVirtualWindow,
} from '../scmTreeVirtualWindow';

describe('SCM 资源树虚拟窗口', () => {
	it('小列表不虚拟化，全部渲染', () => {
		expect(
			computeScmTreeVirtualWindow({
				itemCount: 12,
				viewportTop: 100,
				viewportHeight: 400,
				treeTop: 100,
			}),
		).toEqual({ start: 0, end: 12, virtualized: false, topSpacer: 0, bottomSpacer: 0 });
	});

	it('大列表从树顶开始只渲染视口与 overscan 行，并补齐底部占位', () => {
		const result = computeScmTreeVirtualWindow({
			itemCount: 10000,
			viewportTop: 500,
			viewportHeight: 400,
			treeTop: 500,
		});
		expect(result.virtualized).toBe(true);
		expect(result.start).toBe(0);
		expect(result.end).toBe(31);
		expect(result.topSpacer).toBe(0);
		expect(result.bottomSpacer).toBe((10000 - 31) * 22);
	});

	it('滚动到中段时窗口随视口移动，占位保持总高度', () => {
		const result = computeScmTreeVirtualWindow({
			itemCount: 10000,
			viewportTop: 110500,
			viewportHeight: 400,
			treeTop: 500,
		});
		expect(result.start).toBe(4988);
		expect(result.end).toBe(5031);
		expect(result.topSpacer + (result.end - result.start) * 22 + result.bottomSpacer).toBe(10000 * 22);
	});

	it('树在视口下方时不渲染行但保留完整滚动高度', () => {
		const result = computeScmTreeVirtualWindow({
			itemCount: 5000,
			viewportTop: 0,
			viewportHeight: 400,
			treeTop: 5000,
		});
		expect(result.end).toBe(0);
		expect(result.start).toBe(0);
		expect(result.bottomSpacer).toBe(5000 * 22);
	});

	it('树滚出视口上方时只保留顶部占位', () => {
		const result = computeScmTreeVirtualWindow({
			itemCount: 500,
			viewportTop: 100000,
			viewportHeight: 400,
			treeTop: 0,
		});
		expect(result.start).toBe(500);
		expect(result.end).toBe(500);
		expect(result.topSpacer).toBe(500 * 22);
		expect(result.bottomSpacer).toBe(0);
	});

	it('首帧在未知视口时只给有限窗口，避免先挂载全量 DOM', () => {
		const result = createInitialScmTreeVirtualWindow(10000);
		expect(result.virtualized).toBe(true);
		expect(result.start).toBe(0);
		expect(result.end).toBeGreaterThan(0);
		expect(result.end).toBeLessThan(200);
		expect(result.bottomSpacer).toBe((10000 - result.end) * 22);
	});

	it('首帧小列表直接全量渲染', () => {
		expect(createInitialScmTreeVirtualWindow(5)).toEqual({
			start: 0,
			end: 5,
			virtualized: false,
			topSpacer: 0,
			bottomSpacer: 0,
		});
	});
});
