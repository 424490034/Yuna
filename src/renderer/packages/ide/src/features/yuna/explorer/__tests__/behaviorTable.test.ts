/**
 * behaviorTable 单测 — 点击选择/键盘语义分发表/type-ahead 匹配器。
 */

import { applyRowClick, createTypeAhead, dispatchKey, type ExplorerKeyAction, type ExplorerSelectionState } from '../../../../../../agent-chat/src/explorer/behaviorTable';
import type { ExplorerRow } from '../../../../../../agent-chat/src/explorer/flattenRows';
import type { ExplorerNode } from '../../../../../../agent-chat/src/explorer/explorerModel';

/** 构造行数组（key 即 rel 简化） */
function rows(keys: string[]): ExplorerRow[] {
	return keys.map((key, i) => {
		const node: ExplorerNode = {
			rel: key,
			name: key.split(':').pop() ?? key,
			kind: i % 2 === 0 ? 'file' : 'dir',
			rootKey: 'rk',
			parent: null,
			children: null,
			loaded: false,
			ignored: false,
			mtimeMs: 0,
		};
		return { key, node, depth: 0, trail: [node], isTruncationMarker: false, nestedCount: 0 };
	});
}

/** 空选择状态 */
function emptySelection(): ExplorerSelectionState {
	return { focusKey: null, selected: new Set(), anchorKey: null };
}

describe('applyRowClick 点击选择（B3.4-B3.6）', () => {
	const rs = rows(['a', 'b', 'c', 'd']);

	it('普通点击：单选 + 焦点随移 + anchor 更新', () => {
		const next = applyRowClick(rs, emptySelection(), 2, { ctrl: false, shift: false });
		expect(next).toEqual({ focusKey: 'c', selected: new Set(['c']), anchorKey: 'c' });
	});

	it('ctrl 点击：toggle 该行选中，焦点随移，anchor 不变', () => {
		const prev: ExplorerSelectionState = { focusKey: 'a', selected: new Set(['a']), anchorKey: 'a' };
		const next = applyRowClick(rs, prev, 2, { ctrl: true, shift: false });
		expect(next.focusKey).toBe('c');
		expect(next.selected).toEqual(new Set(['a', 'c']));
		expect(next.anchorKey).toBe('a');
		// 再次 ctrl 点击同一行 → 取消选中
		const again = applyRowClick(rs, next, 2, { ctrl: true, shift: false });
		expect(again.selected).toEqual(new Set(['a']));
	});

	it('shift 点击：anchor 到当前行区间选择', () => {
		const prev: ExplorerSelectionState = { focusKey: 'a', selected: new Set(['a']), anchorKey: 'a' };
		const next = applyRowClick(rs, prev, 3, { ctrl: false, shift: true });
		expect(next.focusKey).toBe('d');
		expect(next.selected).toEqual(new Set(['a', 'b', 'c', 'd']));
		// anchor 保持不变（区间起点）
		expect(next.anchorKey).toBe('a');
	});

	it('shift 点击且 anchor 缺失：退化为单选', () => {
		const next = applyRowClick(rs, emptySelection(), 1, { ctrl: false, shift: true });
		expect(next).toEqual({ focusKey: 'b', selected: new Set(['b']), anchorKey: 'b' });
	});

	it('shift 区间方向：anchor 在后时反向区间', () => {
		const prev: ExplorerSelectionState = { focusKey: 'd', selected: new Set(['d']), anchorKey: 'd' };
		const next = applyRowClick(rs, prev, 1, { ctrl: false, shift: true });
		expect(next.selected).toEqual(new Set(['b', 'c', 'd']));
	});
});

describe('dispatchKey 键盘语义分发表（B4.1-B4.9）', () => {
	/** 便捷断言 */
	function keyOf(k: string, mods?: { ctrl?: boolean; shift?: boolean }): ExplorerKeyAction {
		return dispatchKey(k, { ctrl: mods?.ctrl ?? false, shift: mods?.shift });
	}

	it('ArrowDown/ArrowUp → focus-move ±1', () => {
		expect(keyOf('ArrowDown')).toEqual({ type: 'focus-move', delta: 1 });
		expect(keyOf('ArrowUp')).toEqual({ type: 'focus-move', delta: -1 });
	});

	it('ArrowRight/ArrowLeft → expand-or-descend / collapse-or-ascend', () => {
		expect(keyOf('ArrowRight')).toEqual({ type: 'expand-or-descend' });
		expect(keyOf('ArrowLeft')).toEqual({ type: 'collapse-or-ascend' });
	});

  it('Enter → open；F2 → begin-rename；Delete → begin-delete；Escape → escape', () => {
		expect(keyOf('Enter')).toEqual({ type: 'open' });
		expect(keyOf('F2')).toEqual({ type: 'begin-rename' });
		expect(keyOf('Delete')).toEqual({ type: 'begin-delete' });
		expect(keyOf('Escape')).toEqual({ type: 'escape' });
	});

	it('Space → preview-open（与 Enter 区分）', () => {
		expect(keyOf(' ')).toEqual({ type: 'preview-open' });
		expect(keyOf('Spacebar')).toEqual({ type: 'preview-open' });
	});

	it('ctrl+shift+Enter → toggle-select；ctrl+a → select-all；ctrl+f → none（保留既有 Ctrl+F 通道）', () => {
		expect(keyOf('Enter', { ctrl: true, shift: true })).toEqual({ type: 'toggle-select' });
		expect(keyOf('a', { ctrl: true })).toEqual({ type: 'select-all' });
		expect(keyOf('A', { ctrl: true })).toEqual({ type: 'select-all' });
		expect(keyOf('f', { ctrl: true })).toEqual({ type: 'none' });
	});

	it('PageUp/PageDown → page-move；F3 与 ctrl+alt+F → find', () => {
		expect(keyOf('PageUp')).toEqual({ type: 'page-move', direction: -1 });
		expect(keyOf('PageDown')).toEqual({ type: 'page-move', direction: 1 });
		expect(keyOf('F3')).toEqual({ type: 'find' });
		expect(dispatchKey('f', { ctrl: true, alt: true })).toEqual({ type: 'find' });
	});

	it('ctrl+c/x/v → clipboard 三态', () => {
		expect(keyOf('c', { ctrl: true })).toEqual({ type: 'clipboard', op: 'copy' });
		expect(keyOf('x', { ctrl: true })).toEqual({ type: 'clipboard', op: 'cut' });
		expect(keyOf('v', { ctrl: true })).toEqual({ type: 'clipboard', op: 'paste' });
	});

	it('ctrl+z → 撤销；ctrl+shift+z / ctrl+y → 重做（大小写兼容）', () => {
		expect(keyOf('z', { ctrl: true })).toEqual({ type: 'undo' });
		expect(keyOf('Z', { ctrl: true, shift: true })).toEqual({ type: 'redo' });
		expect(keyOf('z', { ctrl: true, shift: true })).toEqual({ type: 'redo' });
		expect(keyOf('y', { ctrl: true })).toEqual({ type: 'redo' });
		expect(keyOf('Y', { ctrl: true })).toEqual({ type: 'redo' });
	});

	it('其他键（含无修饰的 c/x/v、Home 等）→ none', () => {
		expect(keyOf('c')).toEqual({ type: 'none' });
		expect(keyOf('Home')).toEqual({ type: 'focus-first' });
		expect(keyOf('End')).toEqual({ type: 'focus-last' });
		expect(keyOf('F2', { ctrl: true })).toEqual({ type: 'none' });
	});
});

describe('createTypeAhead（B4.9）', () => {
	it('连续输入 re：先命中首个 r* 再命中首个 re*', () => {
		const labels = ['alpha.ts', 'beta.ts', 'readme.md', 'src', 'release.ts'];
		const ta = createTypeAhead(() => labels);
		expect(ta.onChar('r')).toBe(2);
		expect(ta.onChar('e')).toBe(2);
		expect(ta.onChar('l')).toBe(4);
	});

	it('无匹配返回 null 且 buffer 保留', () => {
		const labels = ['a.ts', 'b.ts'];
		const ta = createTypeAhead(() => labels);
		expect(ta.onChar('a')).toBe(0);
		expect(ta.onChar('z')).toBeNull();
	});

	it('800ms 无输入重置 buffer（注入 clock）', () => {
		jest.useFakeTimers();
		const labels = ['a.ts', 'ra.ts', 'rb.ts'];
		const ta = createTypeAhead(() => labels);
		expect(ta.onChar('r')).toBe(1);
		// 799ms 内继续输入 → buffer 累积
		jest.advanceTimersByTime(799);
		expect(ta.onChar('b')).toBe(2);
		// 超过 800ms → 重置，重新从 buffer='' 匹配
		jest.advanceTimersByTime(801);
		expect(ta.onChar('a')).toBe(0);
		jest.useRealTimers();
	});

	it('reset() 立即清空 buffer', () => {
		const labels = ['a.ts', 'ra.ts'];
		const ta = createTypeAhead(() => labels);
		expect(ta.onChar('r')).toBe(1);
		ta.reset();
		expect(ta.onChar('a')).toBe(0);
	});

	it('大小写不敏感匹配', () => {
		const labels = ['READ.md', 'src'];
		const ta = createTypeAhead(() => labels);
		expect(ta.onChar('r')).toBe(0);
		expect(ta.onChar('E')).toBe(0);
	});
});
