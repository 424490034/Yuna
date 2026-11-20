import {
	computeTabInsertEdge,
	computeTabInsertTargetIndex,
	resolveDropTargetEdge,
	type TabInsertEdge,
} from '../tabInsertEdge';

/** 构造标签矩形（width=100） */
const rect = (left: number): { left: number; width: number } => ({ left, width: 100 });

describe('tabInsertEdge', () => {
	it('光标在前半 → left', () => {
		expect(computeTabInsertEdge(49, rect(0))).toBe('left');
	});

	it('光标恰在中点 → left（官方 <= width/2 判定）', () => {
		expect(computeTabInsertEdge(50, rect(0))).toBe('left');
	});

	it('光标在后半 → right', () => {
		expect(computeTabInsertEdge(51, rect(0))).toBe('right');
	});

	it('resolveDropTargetEdge 首个 tab 前半 → before-first', () => {
		expect(resolveDropTargetEdge(0, 3, 'left')).toBe<TabInsertEdge>('before-first');
	});

	it('resolveDropTargetEdge 末个 tab 后半 → after-last', () => {
		expect(resolveDropTargetEdge(2, 3, 'right')).toBe<TabInsertEdge>('after-last');
	});

	it('resolveDropTargetEdge 中间 tab 前半 → between-left', () => {
		expect(resolveDropTargetEdge(1, 3, 'left')).toBe<TabInsertEdge>('between-left');
	});

	it('resolveDropTargetEdge 中间 tab 后半 → between-right', () => {
		expect(resolveDropTargetEdge(1, 3, 'right')).toBe<TabInsertEdge>('between-right');
	});

	it('resolveDropTargetEdge 空 tab 栏 → none', () => {
		expect(resolveDropTargetEdge(0, 0, 'left')).toBe<TabInsertEdge>('none');
	});

	it('非法索引（越界）→ none', () => {
		expect(resolveDropTargetEdge(9, 3, 'left')).toBe<TabInsertEdge>('none');
		expect(resolveDropTargetEdge(-1, 3, 'right')).toBe<TabInsertEdge>('none');
	});

	it('computeTabInsertTargetIndex：left=目标原位（自身在目标前时随移除前移一格）', () => {
		expect(computeTabInsertTargetIndex(1, 'left', 2)).toBe(1);
		expect(computeTabInsertTargetIndex(1, 'left', 0)).toBe(0);
	});

	it('computeTabInsertTargetIndex：right=目标后一位（自身在目标之前时随移除前移）', () => {
		expect(computeTabInsertTargetIndex(1, 'right', 0)).toBe(1);
		expect(computeTabInsertTargetIndex(1, 'right', 1)).toBe(1);
		expect(computeTabInsertTargetIndex(1, 'right', 3)).toBe(2);
	});

	it('边缘标签与官方语义一致：首 tab 前半=0，末 tab 后半=移除自身后仍落末位', () => {
		expect(computeTabInsertTargetIndex(0, 'left', 2)).toBe(0);
		expect(computeTabInsertTargetIndex(2, 'right', 0)).toBe(2);
	});
});
