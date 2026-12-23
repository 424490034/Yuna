/**
 * explorerModel 单测 — 多根模型/懒加载缓存/watch 重拉清单/截断标记/同级排序/watch diff 合并。
 */

import { createExplorerModel, mergeLoadedDir, sortSiblings, type ExplorerNode } from '../../../../../../agent-chat/src/explorer/explorerModel';
import type { DirListData } from '../../../../../../agent-chat/src/explorer/types';

/** 构造 DirListData 的便捷工厂 */
function dirData(entries: { name: string; isDirectory: boolean; rel: string }[], truncated = false): DirListData {
	return { entries, truncated, total: entries.length };
}

/** 构造节点数组的便捷工厂（排序用，绕开模型） */
function nodes(items: { name: string; kind: 'file' | 'dir' }[]): ExplorerNode[] {
	return items.map((it) => ({
		rel: it.name,
		name: it.name,
		kind: it.kind,
		rootKey: 'rk',
		parent: null,
		children: it.kind === 'dir' ? null : [],
		loaded: it.kind === 'file',
		ignored: false,
		mtimeMs: 0,
	}));
}

describe('createExplorerModel 基础', () => {
	it('双根初始化：getRoots 返回两个 dir 根节点（rel 为空串、name 取 label）', () => {
		const model = createExplorerModel([
			{ rootKey: 'rk1', label: 'proj-a' },
			{ rootKey: 'rk2', label: 'proj-b' },
		]);
		const roots = model.getRoots();
		expect(roots).toHaveLength(2);
		expect(roots[0]).toMatchObject({ rootKey: 'rk1', name: 'proj-a', kind: 'dir', rel: '' });
		expect(roots[1]).toMatchObject({ rootKey: 'rk2', name: 'proj-b', kind: 'dir', rel: '' });
	});

	it('未 loadDir 前根节点 children 为 null', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		expect(model.getRoots()[0].children).toBeNull();
		expect(model.isLoaded(model.getRoots()[0])).toBe(false);
	});

	it('loadDir 沿路径建链并挂子节点', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', 'src', dirData([{ name: 'a.ts', isDirectory: false, rel: 'src/a.ts' }]));
		const src = model.getNode('rk', 'src');
		expect(src).not.toBeNull();
		expect(src!.kind).toBe('dir');
		expect(src!.loaded).toBe(true);
		expect(src!.children).toHaveLength(1);
		expect(src!.children![0]).toMatchObject({ name: 'a.ts', kind: 'file', rel: 'src/a.ts', rootKey: 'rk' });
		// 子节点反向引用父节点
		expect(src!.children![0].parent).toBe(src);
	});

	it('getNode：根用空串定位，未知路径返回 null', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		expect(model.getNode('rk', '')).toBe(model.getRoots()[0]);
		expect(model.getNode('rk', 'no/such')).toBeNull();
		expect(model.getNode('other', '')).toBeNull();
	});

	it('loadDir 支持多级路径（a/b 自动建链）', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', 'a/b', dirData([{ name: 'c.ts', isDirectory: false, rel: 'a/b/c.ts' }]));
		expect(model.getNode('rk', 'a')!.kind).toBe('dir');
		expect(model.getNode('rk', 'a/b')!.loaded).toBe(true);
		expect(model.getNode('rk', 'a/b/c.ts')!.kind).toBe('file');
	});

	it('loadDir 子目录条目建立为未加载节点（懒加载语义）', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', '', dirData([
			{ name: 'sub', isDirectory: true, rel: 'sub' },
			{ name: 'f.txt', isDirectory: false, rel: 'f.txt' },
		]));
		const sub = model.getNode('rk', 'sub')!;
		expect(sub.kind).toBe('dir');
		expect(sub.loaded).toBe(false);
		expect(sub.children).toBeNull();
	});

	it('getLoadedDirs 只含已加载目录（含根 rel 空串）', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', '', dirData([{ name: 'sub', isDirectory: true, rel: 'sub' }]));
		model.loadDir('rk', 'sub', dirData([{ name: 'x', isDirectory: false, rel: 'sub/x' }]));
		const dirs = model.getLoadedDirs();
		expect(dirs).toEqual([
			{ rootKey: 'rk', rel: '' },
			{ rootKey: 'rk', rel: 'sub' },
		]);
	});

	it('isTruncated 反映 loadDir 的截断标记', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		expect(model.isTruncated('rk', '')).toBe(false);
		model.loadDir('rk', '', dirData([{ name: 'big', isDirectory: true, rel: 'big' }], true));
		expect(model.isTruncated('rk', '')).toBe(true);
		expect(model.isTruncated('rk', 'big')).toBe(false);
	});

	it('setRoots：保留同名根的加载状态，新增根建立节点，移除根丢弃', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', 'src', dirData([{ name: 'a.ts', isDirectory: false, rel: 'src/a.ts' }]));
		model.setRoots([
			{ rootKey: 'rk', label: 'proj-renamed' },
			{ rootKey: 'rk2', label: 'other' },
		]);
		const roots = model.getRoots();
		expect(roots).toHaveLength(2);
		// 同 rootKey 根保留加载状态与 label 更新
		expect(roots[0].name).toBe('proj-renamed');
		expect(model.getNode('rk', 'src')!.loaded).toBe(true);
		// 新根为未加载 dir 节点
		expect(roots[1]).toMatchObject({ rootKey: 'rk2', kind: 'dir', rel: '' });
	});
});

describe('sortSiblings 同级排序（对齐 VS Code FileSorter）', () => {
	it('default：文件夹优先，目录之间按名序（b 目录在 A.ts 前）', () => {
		const sorted = sortSiblings(nodes([
			{ name: 'A.ts', kind: 'file' },
			{ name: 'b', kind: 'dir' },
			{ name: 'a.txt', kind: 'file' },
		]), 'default');
		expect(sorted.map((n) => `${n.name}${n.kind === 'dir' ? '/' : ''}`)).toEqual(['b/', 'A.ts', 'a.txt']);
	});

	it('default：数字感知（file2 在 file10 之前）', () => {
		const sorted = sortSiblings(nodes([
			{ name: 'file10', kind: 'file' },
			{ name: 'file2', kind: 'file' },
		]), 'default');
		expect(sorted.map((n) => n.name)).toEqual(['file2', 'file10']);
	});

	it('mixed：不按目录分组，纯文件名序（A.ts 在 b 目录前）', () => {
		const sorted = sortSiblings(nodes([
			{ name: 'b', kind: 'dir' },
			{ name: 'A.ts', kind: 'file' },
		]), 'mixed');
		expect(sorted.map((n) => n.name)).toEqual(['A.ts', 'b']);
	});

	it('filesFirst：文件优先', () => {
		const sorted = sortSiblings(nodes([
			{ name: 'b', kind: 'dir' },
			{ name: 'A.ts', kind: 'file' },
		]), 'filesFirst');
		expect(sorted.map((n) => n.name)).toEqual(['A.ts', 'b']);
	});

	it('type：文件夹优先，文件间按扩展名（a.js 在 b.ts 前）', () => {
		const sorted = sortSiblings(nodes([
			{ name: 'b.ts', kind: 'file' },
			{ name: 'zdir', kind: 'dir' },
			{ name: 'a.js', kind: 'file' },
		]), 'type');
		expect(sorted.map((n) => n.name)).toEqual(['zdir', 'a.js', 'b.ts']);
	});

	it('modified：mtime 新的在前，目录仍优先', () => {
		const sorted = sortSiblings(nodes([
			{ name: 'old.ts', kind: 'file' },
			{ name: 'adir', kind: 'dir' },
			{ name: 'new.ts', kind: 'file' },
		]), 'modified', (n) => (n.name === 'old.ts' ? 100 : n.name === 'new.ts' ? 200 : 0));
		expect(sorted.map((n) => n.name)).toEqual(['adir', 'new.ts', 'old.ts']);
	});

	it('不传 byModified 时 modified 退化为文件名序', () => {
		const sorted = sortSiblings(nodes([
			{ name: 'b.ts', kind: 'file' },
			{ name: 'a.ts', kind: 'file' },
		]), 'modified');
		expect(sorted.map((n) => n.name)).toEqual(['a.ts', 'b.ts']);
	});
});

describe('mergeLoadedDir watch diff 合并', () => {
	it('旧子 [a,b] 新列 [b,c]：added=1 removed=1 且 b 节点引用复用', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', '', dirData([
			{ name: 'a', isDirectory: true, rel: 'a' },
			{ name: 'b', isDirectory: false, rel: 'b' },
		]));
		const bBefore = model.getNode('rk', 'b')!;
		const result = mergeLoadedDir(model, 'rk', '', dirData([
			{ name: 'b', isDirectory: false, rel: 'b' },
			{ name: 'c', isDirectory: false, rel: 'c' },
		]));
		expect(result).toEqual({ added: 1, removed: 1 });
		expect(model.getNode('rk', 'b')).toBe(bBefore);
		expect(model.getNode('rk', 'a')).toBeNull();
		expect(model.getNode('rk', 'c')).not.toBeNull();
	});

	it('被删除目录整体消失（含其子树）', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', '', dirData([{ name: 'sub', isDirectory: true, rel: 'sub' }]));
		model.loadDir('rk', 'sub', dirData([{ name: 'x.ts', isDirectory: false, rel: 'sub/x.ts' }]));
		const result = mergeLoadedDir(model, 'rk', '', dirData([]));
		expect(result).toEqual({ added: 0, removed: 1 });
		expect(model.getNode('rk', 'sub')).toBeNull();
		expect(model.getNode('rk', 'sub/x.ts')).toBeNull();
	});

	it('改名（a→a2）：旧 rel 消失新 rel 出现', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', '', dirData([{ name: 'a', isDirectory: false, rel: 'a' }]));
		const result = mergeLoadedDir(model, 'rk', '', dirData([{ name: 'a2', isDirectory: false, rel: 'a2' }]));
		expect(result).toEqual({ added: 1, removed: 1 });
		expect(model.getNode('rk', 'a')).toBeNull();
		expect(model.getNode('rk', 'a2')).not.toBeNull();
	});

	it('同名目录被文件替换（kind 变化）：按新 kind 重建', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		model.loadDir('rk', '', dirData([{ name: 'x', isDirectory: true, rel: 'x' }]));
		mergeLoadedDir(model, 'rk', '', dirData([{ name: 'x', isDirectory: false, rel: 'x' }]));
		expect(model.getNode('rk', 'x')!.kind).toBe('file');
	});

	it('不存在的目标目录返回零计数', () => {
		const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
		const result = mergeLoadedDir(model, 'rk', 'ghost', dirData([]));
		expect(result).toEqual({ added: 0, removed: 0 });
	});
});
