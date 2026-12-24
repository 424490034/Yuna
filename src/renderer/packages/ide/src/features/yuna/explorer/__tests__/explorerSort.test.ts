/**
 * explorerSort 单测 — 同级排序：foldersNestsFiles 语义、字典序选项透传。
 */

import { sortSiblings, type ExplorerSortOrder } from '../../../../../../agent-chat/src/explorer/explorerSort';
import type { ExplorerSortLexicographic } from '../../../../../../agent-chat/src/explorer/fileComparers';
import type { ExplorerNode } from '../../../../../../agent-chat/src/explorer/explorerModel';

/** 构造文件节点 */
function file(rel: string): ExplorerNode {
	return {
		rel,
		name: rel.split('/').pop() ?? rel,
		kind: 'file',
		rootKey: 'rk',
		parent: null,
		children: [],
		loaded: true,
		ignored: false,
		mtimeMs: 0,
	};
}

/** 构造目录节点 */
function dir(rel: string): ExplorerNode {
	return {
		rel,
		name: rel.split('/').pop() ?? rel,
		kind: 'dir',
		rootKey: 'rk',
		parent: null,
		children: [],
		loaded: true,
		ignored: false,
		mtimeMs: 0,
	};
}

/** 取排序后的名称序列 */
function namesOf(
	nodes: ExplorerNode[],
	order: ExplorerSortOrder,
	hasNestsOf?: (rel: string) => boolean,
	lexicographic?: ExplorerSortLexicographic,
): string[] {
	return sortSiblings(nodes, order, undefined, false, hasNestsOf, lexicographic).map((n) => n.name);
}

describe('sortSiblings foldersNestsFiles', () => {
	it('目录在前，含嵌套子项的目录再优先，同类按名称序', () => {
		const nodes = [file('a.ts'), dir('zeta'), file('b.ts'), dir('alpha')];
		expect(namesOf(nodes, 'foldersNestsFiles', (rel) => rel === 'zeta')).toEqual([
			'zeta',
			'alpha',
			'a.ts',
			'b.ts',
		]);
	});

	it('无嵌套判定器时目录仅按名称序', () => {
		const nodes = [dir('zeta'), dir('alpha'), file('a.ts')];
		expect(namesOf(nodes, 'foldersNestsFiles')).toEqual(['alpha', 'zeta', 'a.ts']);
	});

	it('嵌套优先不受字典序影响（大写目录仍排在前面）', () => {
		const nodes = [dir('alpha'), dir('Zeta')];
		expect(namesOf(nodes, 'foldersNestsFiles', (rel) => rel === 'Zeta', 'lower')).toEqual(['Zeta', 'alpha']);
	});
});

describe('sortSiblings 字典序透传', () => {
	it('default 模式按 upper 字典序排列', () => {
		const nodes = [file('b.ts'), file('A.ts'), file('a.ts')];
		expect(namesOf(nodes, 'default', undefined, 'upper')).toEqual(['A.ts', 'a.ts', 'b.ts']);
	});

	it('type 模式扩展名比较使用传入字典序', () => {
		const nodes = [file('a.ts'), file('b.TS'), file('c.ts')];
		expect(namesOf(nodes, 'type', undefined, 'upper')).toEqual(['b.TS', 'a.ts', 'c.ts']);
	});
});
