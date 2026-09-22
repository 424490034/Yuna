import { isAgentWorkspaceCollapsed, selectAgentSidebarThreadPaths } from '../agentSidebarWorkspaceList';

describe('agent 侧栏工作区可见性选择', () => {
	it('隐藏的非当前工作区被过滤掉', () => {
		const result = selectAgentSidebarThreadPaths({
			orderedPaths: ['D:\\a', 'D:\\b'],
			hiddenPaths: ['D:\\b'],
			currentWorkspace: 'D:\\a',
		});
		expect(result).toEqual(['D:\\a']);
	});

	it('当前工作区即使被隐藏也保持可见（生产 hidden 脏数据回归）', () => {
		const current = 'D:\\code\\me\\yuan-platform';
		const result = selectAgentSidebarThreadPaths({
			orderedPaths: ['D:\\code\\me\\yuan-platform', 'D:\\code\\newchiwan\\shipper-web'],
			hiddenPaths: ['D:\\code\\newchiwan\\shipper-web', current],
			currentWorkspace: current,
		});
		expect(result).toContain(current);
		expect(result).not.toContain('D:\\code\\newchiwan\\shipper-web');
	});

	it('大小写与斜杠差异归一后去重', () => {
		const result = selectAgentSidebarThreadPaths({
			orderedPaths: ['D:\\code\\A', 'd:/code/a', 'D:\\other'],
			hiddenPaths: [],
			currentWorkspace: null,
		});
		expect(result).toEqual(['D:\\code\\A', 'D:\\other']);
	});

	it('带 limit 时当前工作区仍被回填返回', () => {
		const result = selectAgentSidebarThreadPaths({
			orderedPaths: ['D:\\a', 'D:\\b', 'D:\\c'],
			hiddenPaths: [],
			currentWorkspace: 'D:\\c',
			limit: 2,
		});
		expect(result).toEqual(['D:\\a', 'D:\\c']);
	});

	it('带 limit 且当前工作区被隐藏时仍被返回', () => {
		const result = selectAgentSidebarThreadPaths({
			orderedPaths: ['D:\\a', 'D:\\b'],
			hiddenPaths: ['D:\\b'],
			currentWorkspace: 'D:\\b',
			limit: 1,
		});
		expect(result).toEqual(['D:\\b']);
	});

	it('折叠判定按归一化键匹配', () => {
		expect(isAgentWorkspaceCollapsed('D:\\Code\\A', ['d:/code/a'])).toBe(true);
		expect(isAgentWorkspaceCollapsed('D:\\Code\\B', ['d:/code/a'])).toBe(false);
	});
});
