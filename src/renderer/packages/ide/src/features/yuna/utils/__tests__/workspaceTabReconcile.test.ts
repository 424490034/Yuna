import { filterTabsForDiskReconcile } from '../workspaceTabReconcile';

/** 构造磁盘对账测试 tab */
function tab(filePath: string, extra: Record<string, unknown> = {}) {
	return { filePath, ...extra };
}

describe('filterTabsForDiskReconcile', () => {
	it('变更路径存在时只保留命中路径的 tab', () => {
		const tabs = [tab('src/a.ts'), tab('src/b.ts'), tab('README.md')];
		const targets = filterTabsForDiskReconcile(tabs, undefined, ['src\\a.ts'], 'main');
		expect(targets.map((item) => item.filePath)).toEqual(['src/a.ts']);
	});

	it('无变更路径时保持全量对账', () => {
		const tabs = [tab('src/a.ts'), tab('src/b.ts')];
		expect(filterTabsForDiskReconcile(tabs, undefined, undefined, 'main')).toHaveLength(2);
		expect(filterTabsForDiskReconcile(tabs, undefined, [], 'main')).toHaveLength(2);
	});

	it('目录事件命中目录下的打开 tab，按路径边界隔离同名前缀', () => {
		const tabs = [tab('src/a.ts'), tab('src/b.ts'), tab('src2/c.ts'), tab('other/d.ts')];
		const targets = filterTabsForDiskReconcile(tabs, undefined, ['src'], 'main');
		expect(targets.map((item) => item.filePath)).toEqual(['src/a.ts', 'src/b.ts']);
	});

	it('过滤只读、虚拟文档与未落盘草稿', () => {
		const tabs = [
			tab('src/a.ts', { readonly: true }),
			tab('src/b.ts', { virtualContent: { uri: 'x' } }),
			tab('src/c.ts', { draft: '' }),
			tab('src/d.ts'),
		];
		expect(
			filterTabsForDiskReconcile(tabs, undefined, ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts'], 'main').map(
				(item) => item.filePath,
			),
		).toEqual(['src/d.ts']);
	});

	it('rootKey 过滤保留主根缺省值', () => {
		const tabs = [tab('src/a.ts'), tab('src/b.ts', { rootKey: 'ref-1' })];
		expect(filterTabsForDiskReconcile(tabs, 'main', undefined, 'main')).toEqual([tab('src/a.ts')]);
	});
});
