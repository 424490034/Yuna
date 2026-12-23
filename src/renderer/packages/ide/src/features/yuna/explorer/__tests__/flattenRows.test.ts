/**
 * flattenRows 单测 — 可见行扁平化：压缩目录链/深度/截断标记行。
 */

import { createExplorerModel, type ExplorerModel } from '../../../../../../agent-chat/src/explorer/explorerModel';
import { flattenRows, type ExplorerRow } from '../../../../../../agent-chat/src/explorer/flattenRows';
import type { DirListData } from '../../../../../../agent-chat/src/explorer/types';

/** expanded 键格式（与 flattenRows 约定一致：rootKey:rel） */
function expKey(rootKey: string, rel: string): string {
	return `${rootKey}:${rel}`;
}

/** 构造 DirListData 的便捷工厂 */
function dirData(entries: { name: string; isDirectory: boolean; rel: string }[], truncated = false): DirListData {
	return { entries, truncated, total: entries.length };
}

/** 构建根 [src[a.ts, b]] 的模型 */
function createBasicModel(): ExplorerModel {
	const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
	model.loadDir('rk', '', dirData([{ name: 'src', isDirectory: true, rel: 'src' }]));
	model.loadDir('rk', 'src', dirData([
		{ name: 'a.ts', isDirectory: false, rel: 'src/a.ts' },
		{ name: 'b', isDirectory: true, rel: 'src/b' },
	]));
	return model;
}

describe('flattenRows 基础', () => {
	it('expanded 为空：仅根行（depth 0，trail 为单节点）', () => {
		const model = createBasicModel();
		const rows = flattenRows(model, { expanded: new Set(), order: 'default' });
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ key: 'rk:', depth: 0, isTruncationMarker: false });
		expect(rows[0].trail).toHaveLength(1);
		expect(rows[0].trail[0].name).toBe('proj');
	});

	it('根展开：src 行 depth 1（src 含文件不压缩）', () => {
		const model = createBasicModel();
		const rows = flattenRows(model, { expanded: new Set([expKey('rk', '')]), order: 'default' });
		expect(rows.map((r) => r.key)).toEqual(['rk:', 'rk:src']);
		expect(rows[1]).toMatchObject({ depth: 1, isTruncationMarker: false });
		expect(rows[1].trail).toHaveLength(1);
	});

	it('行 key 为 rootKey:rel 格式且列表 key 唯一', () => {
		const model = createBasicModel();
		model.loadDir('rk', 'src/b', dirData([{ name: 'x.ts', isDirectory: false, rel: 'src/b/x.ts' }]));
		const rows = flattenRows(model, {
			expanded: new Set([expKey('rk', ''), expKey('rk', 'src')]),
			order: 'default',
		});
		const keys = rows.map((r) => r.key);
		expect(new Set(keys).size).toBe(keys.length);
		expect(keys).toEqual(['rk:', 'rk:src', 'rk:src/b', 'rk:src/a.ts']);
	});
});

describe('flattenRows 压缩目录（compactFolders 语义）', () => {
	/** 构建根 > a > b > c 纯目录链（全部已加载） */
	function createChainModel(): ExplorerModel {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', '', dirData([{ name: 'a', isDirectory: true, rel: 'a' }]));
		model.loadDir('rk', 'a', dirData([{ name: 'b', isDirectory: true, rel: 'a/b' }]));
		model.loadDir('rk', 'a/b', dirData([{ name: 'c', isDirectory: true, rel: 'a/b/c' }]));
		model.loadDir('rk', 'a/b/c', dirData([
			{ name: 'f1.ts', isDirectory: false, rel: 'a/b/c/f1.ts' },
			{ name: 'f2.ts', isDirectory: false, rel: 'a/b/c/f2.ts' },
		]));
		return model;
	}

	it('纯目录链压缩为单行：trail=[a,b,c]、depth 为链起点深度、key 取末段', () => {
		const model = createChainModel();
		const rows = flattenRows(model, { expanded: new Set([expKey('rk', '')]), order: 'default' });
		expect(rows.map((r) => r.key)).toEqual(['rk:', 'rk:a/b/c']);
		const chainRow = rows[1];
		expect(chainRow.depth).toBe(1);
		expect(chainRow.trail.map((n) => n.name)).toEqual(['a', 'b', 'c']);
		expect(chainRow.node.name).toBe('c');
	});

	it('链尾展开：其子行 depth = 起点深度 + trail 长度', () => {
		const model = createChainModel();
		const rows = flattenRows(model, {
			expanded: new Set([expKey('rk', ''), expKey('rk', 'a/b/c')]),
			order: 'default',
		});
		expect(rows.map((r) => r.key)).toEqual(['rk:', 'rk:a/b/c', 'rk:a/b/c/f1.ts', 'rk:a/b/c/f2.ts']);
		expect(rows[2].depth).toBe(4);
		expect(rows[2].node.parent).toBe(rows[1].node);
	});

	it('链中断：目录含多子后不再压缩，子行正常渲染', () => {
		const model = createChainModel();
		model.loadDir('rk', 'a/b', dirData([
			{ name: 'c', isDirectory: true, rel: 'a/b/c' },
			{ name: 'readme.md', isDirectory: false, rel: 'a/b/readme.md' },
		]));
		const rows = flattenRows(model, { expanded: new Set([expKey('rk', '')]), order: 'default' });
		// a 与 b 仍压缩为一行；b 含多子不再续链；b 未展开无子行
		expect(rows.map((r) => r.key)).toEqual(['rk:', 'rk:a/b']);
		expect(rows[1].trail.map((n) => n.name)).toEqual(['a', 'b']);
	});

	it('目录链中含文件的目录不参与压缩（唯一子是文件）', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', '', dirData([{ name: 'a', isDirectory: true, rel: 'a' }]));
		model.loadDir('rk', 'a', dirData([{ name: 'only.ts', isDirectory: false, rel: 'a/only.ts' }]));
		const rows = flattenRows(model, { expanded: new Set([expKey('rk', '')]), order: 'default' });
		// a 行压缩链仅 [a]（唯一子是文件不合并），未展开无子行
		expect(rows.map((r) => r.key)).toEqual(['rk:', 'rk:a']);
		expect(rows[1].trail).toHaveLength(1);
	});
});

describe('flattenRows 截断标记行', () => {
	it('展开的截断目录在子行尾部追加标记行', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', '', dirData([
			{ name: 'x.ts', isDirectory: false, rel: 'x.ts' },
			{ name: 'sub', isDirectory: true, rel: 'sub' },
		], true));
		const rows = flattenRows(model, { expanded: new Set([expKey('rk', '')]), order: 'default' });
		expect(rows.map((r) => r.key)).toEqual(['rk:', 'rk:sub', 'rk:x.ts', 'rk::truncated']);
		expect(rows[3].isTruncationMarker).toBe(true);
		expect(rows[3].depth).toBe(1);
		// 标记行复用目录节点承载（渲染层只读 isTruncationMarker）
		expect(rows[3].node.name).toBe('proj');
	});

	it('未展开的截断目录不产生标记行', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', '', dirData([{ name: 'sub', isDirectory: true, rel: 'sub' }], true));
		const rows = flattenRows(model, { expanded: new Set(), order: 'default' });
		expect(rows.filter((r) => r.isTruncationMarker)).toHaveLength(0);
	});
});

describe('flattenRows 排序联动', () => {
	it('按 order 排序同级（default 文件夹优先）', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', '', dirData([
			{ name: 'z.ts', isDirectory: false, rel: 'z.ts' },
			{ name: 'adir', isDirectory: true, rel: 'adir' },
		]));
		const rows: ExplorerRow[] = flattenRows(model, { expanded: new Set([expKey('rk', '')]), order: 'default' });
		expect(rows.map((r) => r.node.name)).toEqual(['proj', 'adir', 'z.ts']);
	});

	it('foldersNestsFiles：含嵌套子项的目录优先', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', '', dirData([
			{ name: 'alpha', isDirectory: true, rel: 'alpha' },
			{ name: 'Zeta', isDirectory: true, rel: 'Zeta' },
		]));
		const rows = flattenRows(model, {
			expanded: new Set([expKey('rk', '')]),
			order: 'foldersNestsFiles',
			hasNestsOf: (rel) => rel === 'Zeta',
		});
		expect(rows.map((r) => r.node.name)).toEqual(['proj', 'Zeta', 'alpha']);
	});

	it('lexicographic=upper：大写文件优先', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', '', dirData([
			{ name: 'b.ts', isDirectory: false, rel: 'b.ts' },
			{ name: 'A.ts', isDirectory: false, rel: 'A.ts' },
		]));
		const rows = flattenRows(model, {
			expanded: new Set([expKey('rk', '')]),
			order: 'default',
			lexicographic: 'upper',
		});
		expect(rows.map((r) => r.node.name)).toEqual(['proj', 'A.ts', 'b.ts']);
	});
});

describe('flattenRows 过滤平铺（bypassNesting）', () => {
	/** 构建根下 a.ts/a.js/b.ts 的模型 */
	function createNestModel(): ExplorerModel {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', '', dirData([
			{ name: 'a.ts', isDirectory: false, rel: 'a.ts' },
			{ name: 'a.js', isDirectory: false, rel: 'a.js' },
			{ name: 'b.ts', isDirectory: false, rel: 'b.ts' },
		]));
		return model;
	}

	const nesting = { enabled: true, expand: true, patterns: { '*.ts': '${capture}.js' } };

	it('默认套用文件嵌套：父文件行记录嵌套数，子文件更深一层', () => {
		const rows = flattenRows(createNestModel(), {
			expanded: new Set([expKey('rk', '')]),
			order: 'default',
			fileNesting: nesting,
		});
		const parentRow = rows.find((r) => r.node.name === 'a.ts') as ExplorerRow;
		const nestedRow = rows.find((r) => r.node.name === 'a.js') as ExplorerRow;
		expect(parentRow.nestedCount).toBe(1);
		expect(nestedRow.depth).toBe(2);
	});

	it('bypassNesting=true：不套嵌套，所有文件平铺同层', () => {
		const rows = flattenRows(createNestModel(), {
			expanded: new Set([expKey('rk', '')]),
			order: 'default',
			fileNesting: nesting,
			bypassNesting: true,
		});
		expect(rows.map((r) => r.node.name)).toEqual(['proj', 'a.js', 'a.ts', 'b.ts']);
		expect(rows.every((r) => r.nestedCount === 0)).toBe(true);
		expect(rows.slice(1).every((r) => r.depth === 1)).toBe(true);
	});
});
