/**
 * 活动结果行截断纯函数测试：覆盖默认阈值、自定义阈值、空行语义与边界值。
 */
import { truncateActivityResultLines, type ActivityResultLine } from '../../../../../../agent-chat/src/utils/agentChatSegments';

/** 构造指定行数的结果行 */
function makeLines(count: number): ActivityResultLine[] {
	return Array.from({ length: count }, (_, index) => ({ text: `line-${index + 1}` }));
}

describe('truncateActivityResultLines', () => {
	it('未超过阈值时全部可见且无隐藏行', () => {
		const lines = makeLines(5);
		const result = truncateActivityResultLines(lines);

		expect(result.visibleLines).toHaveLength(5);
		expect(result.hiddenLineCount).toBe(0);
		expect(result.totalLineCount).toBe(5);
	});

	it('恰好等于默认阈值时也全部可见', () => {
		const lines = makeLines(8);
		const result = truncateActivityResultLines(lines);

		expect(result.visibleLines).toHaveLength(8);
		expect(result.hiddenLineCount).toBe(0);
		expect(result.totalLineCount).toBe(8);
	});

	it('超过默认阈值时只保留前 8 行并返回隐藏行数', () => {
		const lines = makeLines(12);
		const result = truncateActivityResultLines(lines);

		expect(result.visibleLines).toHaveLength(8);
		expect(result.visibleLines.map((line) => line.text)).toEqual([
			'line-1',
			'line-2',
			'line-3',
			'line-4',
			'line-5',
			'line-6',
			'line-7',
			'line-8',
		]);
		expect(result.hiddenLineCount).toBe(4);
		expect(result.totalLineCount).toBe(12);
	});

	it('支持自定义最大可见行数', () => {
		const lines = makeLines(6);
		const result = truncateActivityResultLines(lines, 3);

		expect(result.visibleLines).toHaveLength(3);
		expect(result.hiddenLineCount).toBe(3);
		expect(result.totalLineCount).toBe(6);
	});

	it('保留空行语义：空行仍计入总行数并参与截断', () => {
		const lines: ActivityResultLine[] = [
			{ text: 'first' },
			{ text: '' },
			{ text: 'third' },
			{ text: '' },
			{ text: 'fifth' },
			{ text: 'sixth' },
			{ text: 'seventh' },
			{ text: 'eighth' },
			{ text: 'ninth' },
		];
		const result = truncateActivityResultLines(lines);

		expect(result.visibleLines).toHaveLength(8);
		expect(result.visibleLines[1]?.text).toBe('');
		expect(result.visibleLines[3]?.text).toBe('');
		expect(result.visibleLines[8]).toBeUndefined();
		expect(result.hiddenLineCount).toBe(1);
		expect(result.totalLineCount).toBe(9);
	});

	it('阈值为 0 或负数时无可见行且全部隐藏', () => {
		const lines = makeLines(3);

		const zeroResult = truncateActivityResultLines(lines, 0);
		expect(zeroResult.visibleLines).toHaveLength(0);
		expect(zeroResult.hiddenLineCount).toBe(3);
		expect(zeroResult.totalLineCount).toBe(3);

		const negativeResult = truncateActivityResultLines(lines, -2);
		expect(negativeResult.visibleLines).toHaveLength(0);
		expect(negativeResult.hiddenLineCount).toBe(3);
		expect(negativeResult.totalLineCount).toBe(3);
	});

	it('空数组返回空结果且不修改原数组', () => {
		const lines: ActivityResultLine[] = [];
		const result = truncateActivityResultLines(lines);

		expect(result.visibleLines).toEqual([]);
		expect(result.hiddenLineCount).toBe(0);
		expect(result.totalLineCount).toBe(0);
		expect(lines).toEqual([]);
	});
});
