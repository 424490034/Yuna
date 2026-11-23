/**
 * 行增量核心测试：增量计算、重放、越界拒绝与大段重写折叠。
 */

import { applyDelta, contentSum, lineDelta, toLines } from '../changeLineDeltaCore';

describe('changeLineDeltaCore', () => {
	it('按行记录替换并重放回目标内容', () => {
		const from = toLines('a\nb\nc\n');
		const to = toLines('a\nB\nc\nd\n');
		const delta = lineDelta(from, to);
		expect(delta).toEqual([
			[1, 1, ['B']],
			[3, 0, ['d']],
		]);
		expect(applyDelta(from, delta)).toEqual(to);
	});

	it('空文件新增与整体删除可往返', () => {
		expect(applyDelta([], lineDelta([], ['x', 'y']))).toEqual(['x', 'y']);
		expect(applyDelta(['x', 'y'], lineDelta(['x', 'y'], []))).toEqual([]);
	});

	it('大段重写折叠为一整块替换', () => {
		const from = Array.from({ length: 50 }, (_, index) => `old-${index}`);
		const to = Array.from({ length: 50 }, (_, index) => `new-${index}`);
		const delta = lineDelta(from, to);
		expect(delta).toHaveLength(1);
		expect(delta[0][1]).toBe(50);
		expect(applyDelta(from, delta)).toEqual(to);
	});

	it('越界或乱序的增量返回 undefined', () => {
		const lines = toLines('a\nb\n');
		expect(applyDelta(lines, [[1, 5, ['x']]])).toBeUndefined();
		expect(
			applyDelta(lines, [
				[1, 0, ['x']],
				[0, 0, ['y']],
			]),
		).toBeUndefined();
	});

	it('内容摘要区分存在、空内容与不存在', () => {
		expect(contentSum(null)).toBe('-');
		expect(contentSum('')).not.toBe('-');
		expect(contentSum('a')).not.toBe(contentSum('b'));
	});
});
