/**
 * 会话代码块行号对齐：视觉行矩形聚类。
 */
import { countVisualLineRects } from '../chatCodeGutter';

describe('countVisualLineRects', () => {
	it('空矩形集合返回零视觉行', () => {
		expect(countVisualLineRects([])).toBe(0);
	});

	it('单个矩形按一视觉行计', () => {
		expect(countVisualLineRects([{ top: 0, height: 18 }])).toBe(1);
	});

	it('同一视觉行拆成多个内联片段时只计一行', () => {
		expect(
			countVisualLineRects([
				{ top: 0, height: 18 },
				{ top: 0.4, height: 18 },
				{ top: 0.8, height: 18 },
			]),
		).toBe(1);
	});

	it('折行后不同顶部坐标各计一行', () => {
		expect(
			countVisualLineRects([
				{ top: 0, height: 18 },
				{ top: 18, height: 18 },
				{ top: 18.5, height: 18 },
			]),
		).toBe(2);
	});

	it('忽略零高度矩形，避免空片段误增行数', () => {
		expect(
			countVisualLineRects([
				{ top: 0, height: 0 },
				{ top: 18, height: 18 },
			]),
		).toBe(1);
	});
});
