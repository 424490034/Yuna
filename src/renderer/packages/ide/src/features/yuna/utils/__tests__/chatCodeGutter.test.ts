/**
 * 会话代码块行号匹配：视觉行矩形聚类与单元格字号/行高写入。
 */
import { applyGutterMetrics, countVisualLineRects } from '../../../../../../agent-chat/src/utils/chatCodeGutter';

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

describe('applyGutterMetrics', () => {
	it('把代码字号与行高写入行号容器，供单元格继承', () => {
		const gutter = document.createElement('div');
		applyGutterMetrics(gutter, { fontSize: 12, lineHeight: 17.4 });
		expect(gutter.style.getPropertyValue('--ref-md-code-gutter-font-size')).toBe('12px');
		expect(gutter.style.getPropertyValue('--ref-md-code-gutter-line-height')).toBe('17.4px');
	});

	it('传 null 时清除覆盖值，恢复样式默认字号与行高', () => {
		const gutter = document.createElement('div');
		applyGutterMetrics(gutter, { fontSize: 12, lineHeight: 17.4 });
		applyGutterMetrics(gutter, null);
		expect(gutter.style.getPropertyValue('--ref-md-code-gutter-font-size')).toBe('');
		expect(gutter.style.getPropertyValue('--ref-md-code-gutter-line-height')).toBe('');
	});
});
