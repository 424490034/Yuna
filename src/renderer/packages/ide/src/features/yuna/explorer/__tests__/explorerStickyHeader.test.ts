/**
 * resolveStickyHeader 单测 — 按滚动偏移与行深度链推导粘性祖先行。
 */

import { resolveStickyHeader } from '../../../../../../agent-chat/src/explorer/explorerStickyHeader';
import type { ExplorerRow } from '../../../../../../agent-chat/src/explorer/flattenRows';
import type { ExplorerNode } from '../../../../../../agent-chat/src/explorer/explorerModel';

/** 构造节点 */
function node(rel: string, name: string): ExplorerNode {
	return {
		rel,
		name,
		kind: 'dir',
		rootKey: 'rk',
		parent: null,
		children: null,
		loaded: true,
		ignored: false,
		mtimeMs: 0,
	};
}

/** 构造行（深度显式指定） */
function row(key: string, depth: number, names: string[]): ExplorerRow {
	const trail = names.map((name, i) => node(names.slice(0, i + 1).join('/'), name));
	return { key, node: trail[trail.length - 1], depth, trail, isTruncationMarker: false, nestedCount: 0 };
}

describe('resolveStickyHeader', () => {
	/** 根 → src → comp → leaf 的深度链 */
	const rows = [row('rk:', 0, ['proj']), row('rk:src', 1, ['src']), row('rk:src/comp', 2, ['comp']), row('rk:src/comp/leaf', 3, ['leaf'])];

	it('顶部（偏移 0）不显示粘性表头', () => {
		expect(resolveStickyHeader({ rows, scrollOffset: 0, rowHeight: 22 })).toBeNull();
	});

	it('首个可见行为子级时返回最近祖先行', () => {
		const header = resolveStickyHeader({ rows, scrollOffset: 66, rowHeight: 22 });
		expect(header).toMatchObject({ index: 2, key: 'rk:src/comp', depth: 2, label: 'comp' });
	});

	it('首个可见行为一级子项时返回根行', () => {
		const header = resolveStickyHeader({ rows, scrollOffset: 22, rowHeight: 22 });
		expect(header).toMatchObject({ index: 0, key: 'rk:', depth: 0 });
	});

	it('压缩链祖先行按 `a/b` 拼接显示名', () => {
		const chain = [row('rk:', 0, ['proj']), row('rk:a/b', 1, ['a', 'b']), row('rk:a/b/f.ts', 2, ['f.ts'])];
		const header = resolveStickyHeader({ rows: chain, scrollOffset: 44, rowHeight: 22 });
		expect(header).toMatchObject({ index: 1, key: 'rk:a/b', label: 'a/b' });
	});

	it('空行/非法行高返回 null', () => {
		expect(resolveStickyHeader({ rows: [], scrollOffset: 100, rowHeight: 22 })).toBeNull();
		expect(resolveStickyHeader({ rows, scrollOffset: 100, rowHeight: 0 })).toBeNull();
	});
});
