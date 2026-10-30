/**
 * editorNavHistory 单测：跨位置跳转导航栈的入栈截断、
 * 同位置去重、游标回退/前进与前进历史作废语义。
 */
import {
	MAX_NAV_HISTORY_LEN,
	navBack,
	navForward,
	pushNavEntry,
	type NavHistoryEntry,
} from '../editorNavHistory';

/** 构造导航条目 */
const mk = (rel: string, line: number, column = 1): NavHistoryEntry => ({ rel, line, column });

describe('pushNavEntry', () => {
	it('入栈并落游标到新条目', () => {
		const r = pushNavEntry([], mk('a.ts', 1), 0, MAX_NAV_HISTORY_LEN);
		expect(r.stack).toEqual([mk('a.ts', 1)]);
		expect(r.cursor).toBe(0);
	});

	it('连续入栈追加且游标指向栈顶', () => {
		let r = pushNavEntry([], mk('a.ts', 1), 0, MAX_NAV_HISTORY_LEN);
		r = pushNavEntry(r.stack, mk('b.ts', 5, 3), r.cursor, MAX_NAV_HISTORY_LEN);
		expect(r.stack).toEqual([mk('a.ts', 1), mk('b.ts', 5, 3)]);
		expect(r.cursor).toBe(1);
	});

	it('游标在栈中时入栈截断游标之后条目（前进历史作废）', () => {
		const stack = [mk('a.ts', 1), mk('b.ts', 2), mk('c.ts', 3)];
		const r = pushNavEntry(stack, mk('d.ts', 9), 0, MAX_NAV_HISTORY_LEN);
		expect(r.stack).toEqual([mk('a.ts', 1), mk('d.ts', 9)]);
		expect(r.cursor).toBe(1);
	});

	it('同位置去重（rel+line+column 相同不入栈）', () => {
		const stack = [mk('a.ts', 3, 2)];
		const r = pushNavEntry(stack, mk('a.ts', 3, 2), 0, MAX_NAV_HISTORY_LEN);
		expect(r.stack).toEqual([mk('a.ts', 3, 2)]);
	});

	it('rel 相同行列不同视为不同位置', () => {
		const stack = [mk('a.ts', 3, 2)];
		const r = pushNavEntry(stack, mk('a.ts', 4, 2), 0, MAX_NAV_HISTORY_LEN);
		expect(r.stack).toEqual([mk('a.ts', 3, 2), mk('a.ts', 4, 2)]);
	});

	it('超出容量从栈头截断', () => {
		const full = [mk('a.ts', 1), mk('b.ts', 2)];
		const r = pushNavEntry(full, mk('c.ts', 3), 1, 2);
		expect(r.stack).toEqual([mk('b.ts', 2), mk('c.ts', 3)]);
		expect(r.cursor).toBe(1);
	});

	it('rootKey 随条目保留但不参与同位去重（rel+line+column 相同即同位）', () => {
		const stack = [mk('a.ts', 1)];
		const r = pushNavEntry(stack, { rel: 'a.ts', line: 1, column: 1, rootKey: 'ref1' }, 0, MAX_NAV_HISTORY_LEN);
		expect(r.stack).toEqual([mk('a.ts', 1)]);
	});
});

describe('navBack / navForward', () => {
	it('回退返回新游标与前一位置', () => {
		const stack = [mk('a.ts', 1), mk('b.ts', 2)];
		const r = navBack(stack, 1);
		expect(r).toEqual({ cursor: 0, target: mk('a.ts', 1) });
	});

	it('游标到栈头时回退无效返回 null', () => {
		const stack = [mk('a.ts', 1), mk('b.ts', 2)];
		expect(navBack(stack, 0)).toBeNull();
	});

	it('前进返回新游标与后一位置', () => {
		const stack = [mk('a.ts', 1), mk('b.ts', 2)];
		const r = navForward(stack, 0);
		expect(r).toEqual({ cursor: 1, target: mk('b.ts', 2) });
	});

	it('游标到栈尾时前进无效返回 null', () => {
		const stack = [mk('a.ts', 1), mk('b.ts', 2)];
		expect(navForward(stack, 1)).toBeNull();
	});

	it('空栈回退/前进均无效', () => {
		expect(navBack([], 0)).toBeNull();
		expect(navForward([], 0)).toBeNull();
	});

	it('游标越界（悬空）时回退按栈尾夹取', () => {
		const stack = [mk('a.ts', 1), mk('b.ts', 2)];
		const r = navBack(stack, 5);
		expect(r).toEqual({ cursor: 0, target: mk('a.ts', 1) });
	});
});
