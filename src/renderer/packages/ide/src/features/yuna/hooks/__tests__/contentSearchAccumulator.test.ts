/**
 * contentSearchAccumulator 测试：有界截断 + 增量快照引用复用。
 */
import {
	createContentSearchAccumulator,
	type ContentSearchMatch,
} from '../../../../../../agent-chat/src/hooks/contentSearchAccumulator';

/** 构造一条命中 */
function makeMatch(line: number, preview = 'needle'): ContentSearchMatch {
	return { line, endLine: line, col: 0, preview, ranges: [{ start: 0, end: preview.length }] };
}

describe('createContentSearchAccumulator 有界', () => {
	it('单文件命中超过上限时截断并置 truncated', () => {
		const acc = createContentSearchAccumulator({ maxGroups: 10, maxMatchesPerGroup: 3 });
		for (let i = 1; i <= 5; i += 1) {
			acc.applyMatch('main', 'a.ts', 'a.ts', makeMatch(i));
		}
		expect(acc.truncated()).toBe(true);
		const groups = acc.snapshot();
		expect(groups).toHaveLength(1);
		expect(groups[0]?.matches).toHaveLength(3);
	});

	it('文件分组数超过上限时截断', () => {
		const acc = createContentSearchAccumulator({ maxGroups: 2, maxMatchesPerGroup: 10 });
		acc.applyMatch('main', 'a.ts', 'a.ts', makeMatch(1));
		acc.applyMatch('main', 'b.ts', 'b.ts', makeMatch(1));
		acc.applyMatch('main', 'c.ts', 'c.ts', makeMatch(1));
		expect(acc.truncated()).toBe(true);
		expect(acc.snapshot()).toHaveLength(2);
	});
});

describe('createContentSearchAccumulator 增量快照', () => {
	it('仅克隆变更分组，未变更分组复用引用，旧快照不可变', () => {
		const acc = createContentSearchAccumulator();
		acc.applyMatch('main', 'a.ts', 'a.ts', makeMatch(1));
		acc.applyMatch('main', 'b.ts', 'b.ts', makeMatch(1));

		const first = acc.snapshot();
		const firstA = first.find((g) => g.rel === 'a.ts');
		const firstB = first.find((g) => g.rel === 'b.ts');
		expect(firstA?.matches).toHaveLength(1);

		acc.applyMatch('main', 'a.ts', 'a.ts', makeMatch(2));
		const second = acc.snapshot();
		const secondA = second.find((g) => g.rel === 'a.ts');
		const secondB = second.find((g) => g.rel === 'b.ts');

		expect(second).not.toBe(first);
		expect(secondA?.matches).toHaveLength(2);
		// info 未变更分组复用同一引用，渲染层可按引用短路
		expect(secondB).toBe(firstB);
		// info 旧快照保持不可变
		expect(firstA?.matches).toHaveLength(1);
	});

	it('无变更时复用上次快照数组引用', () => {
		const acc = createContentSearchAccumulator();
		acc.applyMatch('main', 'a.ts', 'a.ts', makeMatch(1));
		const first = acc.snapshot();
		expect(acc.snapshot()).toBe(first);
	});
});
