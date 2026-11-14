/**
 * conflictHunks：校验三方冲突区间识别与「接受双方」拼接结果。
 */

import { computeConflictHunks, countConflicts, mergeBoth } from '../conflictHunks';

describe('computeConflictHunks', () => {
	it('三方一致时没有冲突区块', () => {
		const text = 'a\nb\nc\n';

		expect(computeConflictHunks(text, text, text)).toEqual([]);
	});

	it('仅当前侧修改时为非冲突区间', () => {
		const hunks = computeConflictHunks('a\nb\nc\n', 'a\nB\nc\n', 'a\nb\nc\n');

		expect(hunks).toHaveLength(1);
		expect(hunks[0]).toMatchObject({
			baseStart: 1,
			baseEnd: 2,
			oursStart: 1,
			oursEnd: 2,
			oursChanged: true,
			theirsChanged: false,
			conflicting: false,
		});
		expect(countConflicts(hunks)).toBe(0);
	});

	it('仅传入侧修改时为非冲突区间', () => {
		const hunks = computeConflictHunks('a\nb\nc\n', 'a\nb\nc\n', 'a\nT\nc\n');

		expect(hunks).toHaveLength(1);
		expect(hunks[0]).toMatchObject({
			theirsStart: 1,
			theirsEnd: 2,
			oursChanged: false,
			theirsChanged: true,
			conflicting: false,
		});
	});

	it('两侧修改同一行时归为冲突区间', () => {
		const hunks = computeConflictHunks('a\nb\nc\n', 'a\nB\nc\n', 'a\nT\nc\n');

		expect(hunks).toHaveLength(1);
		expect(hunks[0]).toMatchObject({
			baseStart: 1,
			baseEnd: 2,
			oursStart: 1,
			oursEnd: 2,
			theirsStart: 1,
			theirsEnd: 2,
			conflicting: true,
		});
		expect(countConflicts(hunks)).toBe(1);
	});

	it('同一位置插入不同内容时归为冲突区间', () => {
		const hunks = computeConflictHunks('a\nc\n', 'a\nb\nc\n', 'a\nx\nc\n');

		expect(hunks).toHaveLength(1);
		expect(hunks[0]).toMatchObject({
			baseStart: 1,
			baseEnd: 1,
			oursStart: 1,
			oursEnd: 2,
			theirsStart: 1,
			theirsEnd: 2,
			conflicting: true,
		});
	});

	it('相距较远的两侧修改分别成组', () => {
		const base = 'a\nb\nc\nd\ne\n';
		const ours = 'A\nb\nc\nd\ne\n';
		const theirs = 'a\nb\nc\nd\nE\n';

		const hunks = computeConflictHunks(base, ours, theirs);

		expect(hunks).toHaveLength(2);
		expect(countConflicts(hunks)).toBe(0);
	});
});

describe('mergeBoth', () => {
	it('冲突区间按当前在前、传入在后的顺序拼接', () => {
		const merged = mergeBoth('a\nb\nc\n', 'a\nB\nc\n', 'a\nT\nc\n');

		expect(merged).toBe('a\nB\nT\nc\n');
	});

	it('仅当前侧的非冲突修改保持当前内容', () => {
		const merged = mergeBoth('a\nb\nc\n', 'a\nB\nc\n', 'a\nb\nc\n');

		expect(merged).toBe('a\nB\nc\n');
	});

	it('仅传入侧的非冲突修改直接应用', () => {
		const merged = mergeBoth('a\nb\nc\n', 'a\nb\nc\n', 'a\nT\nc\n');

		expect(merged).toBe('a\nT\nc\n');
	});

	it('多处冲突从后向前替换，行号不受影响', () => {
		const base = 'a\nb\nc\nd\ne\n';
		const ours = 'a\nB\nc\nD\ne\n';
		const theirs = 'a\nT\nc\nX\ne\n';

		expect(mergeBoth(base, ours, theirs)).toBe('a\nB\nT\nc\nD\nX\ne\n');
	});
});
