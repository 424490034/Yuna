/**
 * workspaceFoldersProjection 测试 — 工作区状态判定、命名、去重与边界
 */
import { basenameOfPath, projectWorkspaceFolders } from '../../../../../../agent-chat/src/extensions/workspaceFoldersProjection';

describe('basenameOfPath', () => {
	it('兼容正反斜杠并忽略末尾分隔符', () => {
		expect(basenameOfPath('/a/b/proj')).toBe('proj');
		expect(basenameOfPath('C:\\a\\b\\proj')).toBe('proj');
		expect(basenameOfPath('/a/b/proj/')).toBe('proj');
	});
});

describe('projectWorkspaceFolders', () => {
	it('无根 → empty 且 folders 为空', () => {
		expect(projectWorkspaceFolders({ root: null })).toEqual({ state: 'empty', folders: [], configPath: null });
		expect(projectWorkspaceFolders({ root: '   ' })).toEqual({ state: 'empty', folders: [], configPath: null });
	});

	it('透传来源工作区文件路径（多根给原生工作区服务读取）', () => {
		const r = projectWorkspaceFolders({
			root: '/work/app',
			referenceRoots: ['/work/lib'],
			configPath: '/work/app.yuna-workspace',
		});
		expect(r.state).toBe('workspace');
		expect(r.configPath).toBe('/work/app.yuna-workspace');
		expect(projectWorkspaceFolders({ root: '/work/app' }).configPath).toBeNull();
	});

	it('仅主根 → folder', () => {
		const r = projectWorkspaceFolders({ root: '/work/app' });
		expect(r.state).toBe('folder');
		expect(r.folders).toEqual([{ path: '/work/app', name: 'app', index: 0 }]);
	});

	it('主根 + 参考根 → workspace，主根 index 0', () => {
		const r = projectWorkspaceFolders({
			root: '/work/app',
			referenceRoots: ['/work/lib', '/work/shared'],
		});
		expect(r.state).toBe('workspace');
		expect(r.folders.map((f) => f.path)).toEqual(['/work/app', '/work/lib', '/work/shared']);
		expect(r.folders.map((f) => f.index)).toEqual([0, 1, 2]);
	});

	it('别名优先作为展示名', () => {
		const r = projectWorkspaceFolders({
			root: '/work/app',
			aliases: { '/work/app': 'My App' },
		});
		expect(r.folders[0]!.name).toBe('My App');
	});

	it('去重（参考根与主根重复、参考根之间重复）', () => {
		const r = projectWorkspaceFolders({
			root: '/work/app',
			referenceRoots: ['/work/app', '/work/lib', '/work/lib/'],
		});
		expect(r.folders.map((f) => f.path)).toEqual(['/work/app', '/work/lib']);
	});

	it('忽略空参考根', () => {
		const r = projectWorkspaceFolders({
			root: '/work/app',
			referenceRoots: ['', '   ', '\\work\\lib'],
		});
		// 分隔符不转换（保持调用方给出的原生路径），空串/纯空白被忽略
		expect(r.folders.map((f) => f.path)).toEqual(['/work/app', '\\work\\lib']);
	});

	it('仅参考根（无主根）→ 单文件夹 folder', () => {
		const r = projectWorkspaceFolders({ root: null, referenceRoots: ['/work/lib'] });
		expect(r.state).toBe('folder');
		expect(r.folders).toHaveLength(1);
	});
});
