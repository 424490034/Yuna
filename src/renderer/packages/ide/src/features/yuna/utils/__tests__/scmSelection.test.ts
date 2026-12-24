/**
 * scmSelection 单测：Shift 范围选择、单项切换、键盘焦点移动边界。
 */

import { moveFocus, rangeSelect, toggleSelected } from '../../../../../../agent-chat/src/utils/scmSelection';

describe('rangeSelect', () => {
	const rels = ['a.ts', 'b.ts', 'c.ts', 'd.ts'];

	it('正向下拉（anchor 在前）返回含端点的区间', () => {
		expect(rangeSelect(rels, 'a.ts', 'c.ts')).toEqual(['a.ts', 'b.ts', 'c.ts']);
	});

	it('反向上推（anchor 在后）返回顺序不变的同区间', () => {
		expect(rangeSelect(rels, 'd.ts', 'b.ts')).toEqual(['b.ts', 'c.ts', 'd.ts']);
	});

	it('锚点缺失时退化为单项', () => {
		expect(rangeSelect(rels, 'zz.ts', 'b.ts')).toEqual(['b.ts']);
	});

	it('无锚点时返回单项', () => {
		expect(rangeSelect(rels, null, 'b.ts')).toEqual(['b.ts']);
	});
});

describe('toggleSelected', () => {
	it('未选中则加入', () => {
		expect(Array.from(toggleSelected(new Set(), 'a.ts'))).toEqual(['a.ts']);
	});

	it('已选中则移除', () => {
		expect(Array.from(toggleSelected(new Set(['a.ts', 'b.ts']), 'a.ts'))).toEqual(['b.ts']);
	});

	it('不修改入参（返回新 Set）', () => {
		const input = new Set(['a.ts']);
		const out = toggleSelected(input, 'b.ts');
		expect(input.size).toBe(1);
		expect(out.size).toBe(2);
	});
});

describe('moveFocus', () => {
	const rels = ['a.ts', 'b.ts', 'c.ts'];

	it('向下移动到下一项', () => {
		expect(moveFocus(rels, 'a.ts', 1)).toBe('b.ts');
	});

	it('向上移动到上一项', () => {
		expect(moveFocus(rels, 'c.ts', -1)).toBe('b.ts');
	});

	it('底部下移夹取到末项', () => {
		expect(moveFocus(rels, 'c.ts', 1)).toBe('c.ts');
	});

	it('顶部上移夹取到首项', () => {
		expect(moveFocus(rels, 'a.ts', -1)).toBe('a.ts');
	});

	it('无当前焦点时下移取首项', () => {
		expect(moveFocus(rels, null, 1)).toBe('a.ts');
	});

	it('无当前焦点时上移取末项', () => {
		expect(moveFocus(rels, null, -1)).toBe('c.ts');
	});

	it('当前焦点失效时按无焦点处理', () => {
		expect(moveFocus(rels, 'zz.ts', 1)).toBe('a.ts');
	});

	it('空列表返回 null', () => {
		expect(moveFocus([], null, 1)).toBeNull();
	});
});
