/**
 * scmResourceTree 单测：嵌套建树、目录优先排序、单子目录链压缩、
 * 根目录文件、Windows 反斜杠归一、空输入。
 */

import { buildScmTree, sortScmPaths, type ScmTreeNode } from '../../../../../../agent-chat/src/utils/scmResourceTree';

/** 断言节点结构（递归比较 rel/name/isDirectory + 子节点数量） */
function expectNode(node: ScmTreeNode | undefined, rel: string, name: string, isDirectory: boolean): void {
	expect(node).toBeDefined();
	expect(node!.rel).toBe(rel);
	expect(node!.name).toBe(name);
	expect(node!.isDirectory).toBe(isDirectory);
}

describe('buildScmTree', () => {
	it('构建嵌套目录树（目录节点含 children，文件节点为空）', () => {
		const tree = buildScmTree(['src/a.ts', 'src/nested/b.ts', 'root.ts'], false);
		// 目录优先：src 在前，root.ts 在后
		expect(tree).toHaveLength(2);
		expectNode(tree[0], 'src', 'src', true);
		expectNode(tree[1], 'root.ts', 'root.ts', false);
		// src 下：nested 目录优先，a.ts 在后
		expect(tree[0]!.children).toHaveLength(2);
		expectNode(tree[0]!.children[0], 'src/nested', 'nested', true);
		expectNode(tree[0]!.children[1], 'src/a.ts', 'a.ts', false);
		// 最深一层为文件
		expectNode(tree[0]!.children[0]!.children[0], 'src/nested/b.ts', 'b.ts', false);
	});

	it('目录优先于文件，同级按名称字典序', () => {
		const tree = buildScmTree(['b.ts', 'a.ts', 'z-dir/c.ts', 'm-dir/d.ts'], false);
		// 目录（m-dir/z-dir）在前且按名称排序，文件（a.ts/b.ts）在后
		expect(tree.map((n) => n.name)).toEqual(['m-dir', 'z-dir', 'a.ts', 'b.ts']);
	});

	it('压缩单子目录链（compactFolders）：a/b/c 合并为单行 a/b/c', () => {
		const tree = buildScmTree(['a/b/c/file.ts'], true);
		expect(tree).toHaveLength(1);
		expectNode(tree[0], 'a/b/c', 'a/b/c', true);
		expectNode(tree[0]!.children[0], 'a/b/c/file.ts', 'file.ts', false);
	});

	it('分支点不压缩：a 下有多个子目录时各自保留', () => {
		const tree = buildScmTree(['a/x/1.ts', 'a/y/2.ts'], true);
		expectNode(tree[0], 'a', 'a', true);
		// x/y 各为独立目录（各含单文件，x 链不再与 y 合并）
		expect(tree[0]!.children.map((n) => n.name)).toEqual(['x', 'y']);
		expectNode(tree[0]!.children[0]!.children[0], 'a/x/1.ts', '1.ts', false);
	});

	it('根目录文件与目录并存', () => {
		const tree = buildScmTree(['README.md', 'src/main.ts'], false);
		expect(tree.map((n) => n.name)).toEqual(['src', 'README.md']);
	});

	it('Windows 反斜杠路径归一化', () => {
		const tree = buildScmTree(['src\\win\\file.ts'], true);
		expectNode(tree[0], 'src/win', 'src/win', true);
		expectNode(tree[0]!.children[0], 'src/win/file.ts', 'file.ts', false);
	});

	it('空输入返回空数组', () => {
		expect(buildScmTree([], true)).toEqual([]);
	});

	it('每次调用返回全新树，不修改输入', () => {
		const paths = ['a/b.ts'];
		const first = buildScmTree(paths, true);
		const second = buildScmTree(paths, true);
		expect(first).not.toBe(second);
		expect(second[0]!.rel).toBe('a');
	});
});

describe('sortScmPaths', () => {
	/** 状态标签桩（status 排序回调用） */
	const statusOf: Record<string, string> = {
		'src/added.ts': '已暂存',
		'mod-a.ts': '已修改',
		'mod-b.ts': '已修改',
		'deep/other.ts': '未跟踪',
	};
	const getLabel = (rel: string) => statusOf[rel] ?? '';

	it('path：按完整路径排序', () => {
		expect(sortScmPaths(['b/x.ts', 'a.ts', 'a/z.ts'], 'path', getLabel)).toEqual(['a.ts', 'a/z.ts', 'b/x.ts']);
	});

	it('name：按文件名排序，同名回落完整路径', () => {
		const sorted = sortScmPaths(['b/dup.ts', 'a/dup.ts', 'a/c.ts'], 'name', getLabel);
		// c.ts 文件名最小；两个 dup.ts 同名后按路径 a/b 顺序
		expect(sorted).toEqual(['a/c.ts', 'a/dup.ts', 'b/dup.ts']);
	});

	it('status：按状态标签排序，同状态回落完整路径', () => {
		const sorted = sortScmPaths(['mod-b.ts', 'src/added.ts', 'mod-a.ts', 'deep/other.ts'], 'status', getLabel);
		// 标签按 locale 字典序（拼音）：未跟踪 < 已修改 < 已暂存；已修改两个之间按路径
		expect(sorted).toEqual(['deep/other.ts', 'mod-a.ts', 'mod-b.ts', 'src/added.ts']);
	});

	it('不修改入参数组', () => {
		const input = ['b.ts', 'a.ts'];
		sortScmPaths(input, 'path', getLabel);
		expect(input).toEqual(['b.ts', 'a.ts']);
	});
});
