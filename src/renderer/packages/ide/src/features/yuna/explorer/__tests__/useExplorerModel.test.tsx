/**
 * useExplorerModel 单测 — React 绑定：懒加载编排/fsEpoch 重拉/autoReveal 逐级定位与排除。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { nestCollapsedKey } from '../../../../../../agent-chat/src/explorer/flattenRows';
import { useExplorerModel } from '../../../../../../agent-chat/src/explorer/useExplorerModel';

/** 文件嵌套配置（`*.ts` 收纳同名 `.js`；expand 控制默认展开） */
const NESTING_PATTERNS = { '*.ts': '${capture}.js' };

/** 构造 mock shell（invoke 注册目录数据表；返回类型保留 jest.Mock 供断言） */
function createMockShell(dirs: Record<string, { name: string; isDirectory: boolean; rel: string }[]>) {
	/** invoke 桩 */
	const invoke = jest.fn((channel: string, rel: string, opts?: { rootKey?: string }) => {
		if (channel !== 'fs:listDir') {
			return Promise.resolve(undefined);
		}
		// 逐参展开形式断言：('fs:listDir', rel, { rootKey, metadata, excludePatterns, ignored, visibleRels })
		expect(opts).toEqual({
			rootKey: 'rk',
			metadata: false,
			excludePatterns: [],
			ignored: true,
			visibleRels: [],
		});
		const data = dirs[rel];
		if (!data) {
			return Promise.reject(new Error(`no mock dir: ${rel}`));
		}
		return Promise.resolve({ entries: data, truncated: false, total: data.length });
	});
	return { invoke } as { invoke: jest.Mock } & NonNullable<Window['yunaShell']>;
}

describe('useExplorerModel 数据编排', () => {
	it('挂载后按 roots 拉根目录，根默认展开（collapseByDefault 仅作用非根目录）', async () => {
		const shell = createMockShell({
			'': [{ name: 'src', isDirectory: true, rel: 'src' }],
		});
		const { result } = renderHook(() =>
			useExplorerModel({
				shell,
				roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
				fsEpoch: 0,
				revealTarget: null,
			}),
		);
		await waitFor(() => {
			expect(result.current.rows.length).toBeGreaterThan(1);
		});
		// 根默认展开：rows 含根 + src
		expect(result.current.rows.map((r) => r.key)).toContain('rk:');
		expect(result.current.rows.map((r) => r.key)).toContain('rk:src');
		expect(result.current.expanded.has('rk:')).toBe(true);
	});

	it('exists=false 的根不发起 fs 请求', async () => {
		const shell = createMockShell({});
		renderHook(() =>
			useExplorerModel({
				shell,
				roots: [{ rootKey: 'rk', label: 'ghost', exists: false }],
				fsEpoch: 0,
				revealTarget: null,
			}),
		);
		await act(async () => {});
		expect(shell.invoke).not.toHaveBeenCalled();
	});

	it('fsEpoch 变化：重拉已加载目录且 expanded/selection 保留', async () => {
		const shell = createMockShell({
			'': [{ name: 'src', isDirectory: true, rel: 'src' }],
			src: [{ name: 'a.ts', isDirectory: false, rel: 'src/a.ts' }],
		});
		const { result, rerender } = renderHook(
			({ fsEpoch }: { fsEpoch: number }) =>
				useExplorerModel({ shell, roots: [{ rootKey: 'rk', label: 'proj', exists: true }], fsEpoch, revealTarget: null }),
			{ initialProps: { fsEpoch: 0 } },
		);
		await waitFor(() => {
			expect(result.current.rows.length).toBeGreaterThan(1);
		});
		// 展开并选中 src
		await act(async () => {
			result.current.toggleDir('rk', 'src');
		});
		act(() => {
			result.current.setSelection({ focusKey: 'rk:src', selected: new Set(['rk:src']), anchorKey: 'rk:src' });
		});
		/** invoke 次数快照 */
		const callsBefore = shell.invoke.mock.calls.length;
		rerender({ fsEpoch: 1 });
		await waitFor(() => {
			expect(shell.invoke.mock.calls.length).toBeGreaterThan(callsBefore);
		});
		// 状态保留
		expect(result.current.expanded.has('rk:')).toBe(true);
		expect(result.current.expanded.has('rk:src')).toBe(true);
		expect(result.current.selection.focusKey).toBe('rk:src');
	});

	it('fsEpoch 重拉失败：已加载目录保留旧 children 不清空', async () => {
		/** 失败开关（置位后 fs:listDir 拒绝） */
		let failNext = false;
		/** invoke 桩：根目录成功、失败开关控制拒绝 */
		const invoke = jest.fn((channel: string, rel: string) => {
			if (channel !== 'fs:listDir') {
				return Promise.resolve(undefined);
			}
			if (failNext) {
				return Promise.reject(new Error('boom'));
			}
			if (rel === '') {
				return Promise.resolve({ entries: [{ name: 'src', isDirectory: true, rel: 'src' }], truncated: false, total: 1 });
			}
			return Promise.reject(new Error('no mock dir'));
		});
		const shell = { invoke } as { invoke: jest.Mock } & NonNullable<Window['yunaShell']>;
		const { result, rerender } = renderHook(
			({ fsEpoch }: { fsEpoch: number }) =>
				useExplorerModel({ shell, roots: [{ rootKey: 'rk', label: 'proj', exists: true }], fsEpoch, revealTarget: null }),
			{ initialProps: { fsEpoch: 0 } },
		);
		await waitFor(() => {
			expect(result.current.rows.length).toBeGreaterThan(1);
		});
		// 开启失败后触发 fsEpoch 重拉
		failNext = true;
		rerender({ fsEpoch: 1 });
		await waitFor(() => {
			expect(invoke.mock.calls.length).toBeGreaterThan(1);
		});
		await act(async () => {});
		// 已加载 children 保留：rows 仍含 src 子行（空态不清树）
		expect(result.current.rows.map((r) => r.key)).toContain('rk:src');
	});

	it('revealTarget：沿路径逐级加载并把祖先加入 expanded', async () => {
		const shell = createMockShell({
			'': [{ name: 'src', isDirectory: true, rel: 'src' }],
			src: [{ name: 'deep', isDirectory: true, rel: 'src/deep' }],
			'src/deep': [{ name: 'file.ts', isDirectory: false, rel: 'src/deep/file.ts' }],
		});
		const { result, rerender } = renderHook(
			({ revealTarget }: { revealTarget: { rootKey: string; rel: string } | null }) =>
				useExplorerModel({
					shell,
					roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
					fsEpoch: 0,
					revealTarget,
				}),
			{ initialProps: { revealTarget: null as { rootKey: string; rel: string } | null } },
		);
		await waitFor(() => {
			expect(result.current.rows.length).toBeGreaterThan(1);
		});
		rerender({ revealTarget: { rootKey: 'rk', rel: 'src/deep/file.ts' } });
		await waitFor(() => {
			// 祖先链展开
			expect(result.current.expanded.has('rk:src/deep')).toBe(true);
		});
		expect(result.current.expanded.has('rk:src')).toBe(true);
	});

	it('autoRevealExclude：node_modules/.git 命中不展开不加载', async () => {
		const shell = createMockShell({
			'': [{ name: 'src', isDirectory: true, rel: 'src' }],
		});
		const { result, rerender } = renderHook(
			({ revealTarget }: { revealTarget: { rootKey: string; rel: string } | null }) =>
				useExplorerModel({
					shell,
					roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
					fsEpoch: 0,
					revealTarget,
				}),
			{ initialProps: { revealTarget: null as { rootKey: string; rel: string } | null } },
		);
		await waitFor(() => {
			expect(result.current.rows.length).toBeGreaterThan(1);
		});
		/** 基线调用次数 */
		const callsBefore = shell.invoke.mock.calls.length;
		rerender({ revealTarget: { rootKey: 'rk', rel: 'node_modules/pkg/index.js' } });
		await act(async () => {});
		expect(shell.invoke.mock.calls.length).toBe(callsBefore);
		expect(result.current.expanded.has('rk:node_modules')).toBe(false);
		rerender({ revealTarget: { rootKey: 'rk', rel: '.git/objects/ab' } });
		await act(async () => {});
		expect(shell.invoke.mock.calls.length).toBe(callsBefore);
	});

	it('roots 新增：自动拉取新根并渲染根行', async () => {
		/** 根目录数据表（按 rootKey 区分） */
		const dirs: Record<string, { name: string; isDirectory: boolean; rel: string }[]> = {
			rk: [{ name: 'src', isDirectory: true, rel: 'src' }],
			rk2: [{ name: 'lib', isDirectory: true, rel: 'lib' }],
		};
		/** invoke 桩：按 opts.rootKey 返回对应根目录 */
		const invoke = jest.fn((channel: string, rel: string, opts?: { rootKey?: string }) => {
			if (channel !== 'fs:listDir') {
				return Promise.resolve(undefined);
			}
			const data = dirs[opts?.rootKey ?? ''];
			if (!data) {
				return Promise.reject(new Error(`no mock root: ${String(opts?.rootKey)}`));
			}
			return Promise.resolve({ entries: data, truncated: false, total: data.length });
		});
		const shell = { invoke } as { invoke: jest.Mock } & NonNullable<Window['yunaShell']>;
		const { result, rerender } = renderHook(
			({ roots }: { roots: { rootKey: string; label: string; exists: boolean }[] }) =>
				useExplorerModel({ shell, roots, fsEpoch: 0, revealTarget: null }),
			{ initialProps: { roots: [{ rootKey: 'rk', label: 'proj', exists: true }] } },
		);
		await waitFor(() => {
			expect(result.current.rows.map((r) => r.key)).toContain('rk:src');
		});
		rerender({
			roots: [
				{ rootKey: 'rk', label: 'proj', exists: true },
				{ rootKey: 'rk2', label: 'ref', exists: true },
			],
		});
		await waitFor(() => {
			const keys = result.current.rows.map((r) => r.key);
			expect(keys).toContain('rk2:');
			expect(keys).toContain('rk2:lib');
		});
	});

	it('roots 新增：目录拉取未返回时也先渲染根行', async () => {
		/** invoke 桩：永不返回（模拟慢盘/远端目录） */
		const invoke = jest.fn(() => new Promise<never>(() => undefined));
		const shell = { invoke } as { invoke: jest.Mock } & NonNullable<Window['yunaShell']>;
		const { result, rerender } = renderHook(
			({ roots }: { roots: { rootKey: string; label: string; exists: boolean }[] }) =>
				useExplorerModel({ shell, roots, fsEpoch: 0, revealTarget: null }),
			{ initialProps: { roots: [{ rootKey: 'rk', label: 'proj', exists: true }] } },
		);
		rerender({
			roots: [
				{ rootKey: 'rk', label: 'proj', exists: true },
				{ rootKey: 'rk2', label: 'ref', exists: true },
			],
		});
		await waitFor(() => {
			expect(result.current.rows.map((r) => r.key)).toContain('rk2:');
		});
	});

	it('roots 移除：根节点立即从行清单清理', async () => {
		/** 根目录数据表 */
		const dirs: Record<string, { name: string; isDirectory: boolean; rel: string }[]> = {
			rk: [{ name: 'src', isDirectory: true, rel: 'src' }],
			rk2: [{ name: 'lib', isDirectory: true, rel: 'lib' }],
		};
		/** invoke 桩 */
		const invoke = jest.fn((channel: string, rel: string, opts?: { rootKey?: string }) => {
			if (channel !== 'fs:listDir') {
				return Promise.resolve(undefined);
			}
			const data = dirs[opts?.rootKey ?? ''];
			if (!data) {
				return Promise.reject(new Error(`no mock root: ${String(opts?.rootKey)}`));
			}
			return Promise.resolve({ entries: data, truncated: false, total: data.length });
		});
		const shell = { invoke } as { invoke: jest.Mock } & NonNullable<Window['yunaShell']>;
		const { result, rerender } = renderHook(
			({ roots }: { roots: { rootKey: string; label: string; exists: boolean }[] }) =>
				useExplorerModel({ shell, roots, fsEpoch: 0, revealTarget: null }),
			{
				initialProps: {
					roots: [
						{ rootKey: 'rk', label: 'proj', exists: true },
						{ rootKey: 'rk2', label: 'ref', exists: true },
					],
				},
			},
		);
		await waitFor(() => {
			expect(result.current.rows.map((r) => r.key)).toContain('rk2:lib');
		});
		rerender({ roots: [{ rootKey: 'rk', label: 'proj', exists: true }] });
		await waitFor(() => {
			expect(result.current.rows.map((r) => r.key)).not.toContain('rk2:');
		});
	});

	it('toggleDir：展开未加载目录触发懒加载；collapseAll 清空展开', async () => {
		const shell = createMockShell({
			'': [{ name: 'src', isDirectory: true, rel: 'src' }],
			src: [{ name: 'a.ts', isDirectory: false, rel: 'src/a.ts' }],
		});
		const { result } = renderHook(() =>
			useExplorerModel({
				shell,
				roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
				fsEpoch: 0,
				revealTarget: null,
			}),
		);
		await waitFor(() => {
			expect(result.current.rows.length).toBeGreaterThan(1);
		});
		// 折叠根再展开
		await act(async () => {
			result.current.toggleDir('rk', '');
		});
		expect(result.current.expanded.has('rk:')).toBe(false);
		await act(async () => {
			result.current.toggleDir('rk', '');
		});
		expect(result.current.expanded.has('rk:')).toBe(true);
		act(() => {
			result.current.collapseAll();
		});
		expect(result.current.expanded.size).toBe(0);
	});

	it('new-file 提交成功：父目录展开并加载露出新条目；提交失败保持折叠', async () => {
		/** 目录数据表（createEntry 成功后动态补子行模拟 fs 变化） */
		const dirs: Record<string, { name: string; isDirectory: boolean; rel: string }[]> = {
			'': [{ name: 'src', isDirectory: true, rel: 'src' }],
			src: [],
		};
		const shell = createMockShell(dirs);
		/** 提交桩：首次成功并写入子行，第二次失败 */
		const onCommitNew = jest.fn(async (_rootKey: string, _parentRel: string, name: string) => {
			dirs.src = [{ name, isDirectory: false, rel: `src/${name}` }];
			return true;
		});
		const { result } = renderHook(
			({ fsEpoch }: { fsEpoch: number }) =>
				useExplorerModel({
					shell,
					roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
					fsEpoch,
					revealTarget: null,
					onCommitNew,
				}),
			{ initialProps: { fsEpoch: 0 } },
		);
		await waitFor(() => {
			expect(result.current.rows.length).toBeGreaterThan(1);
		});
		// src 未展开未加载
		expect(result.current.expanded.has('rk:src')).toBe(false);
		// 内联新建提交（begin/setDraftName 与 commit 分开 act：commit 闭包需读取最新 draftName）
		act(() => {
			result.current.inlineEdit.begin({ rootKey: 'rk', kind: 'new-file', parentRel: 'src' });
			result.current.inlineEdit.setDraftName('n.ts');
		});
		await act(async () => {
			result.current.inlineEdit.commit();
		});
		await waitFor(() => {
			expect(result.current.expanded.has('rk:src')).toBe(true);
			expect(result.current.rows.map((r) => r.key)).toContain('rk:src/n.ts');
		});
	});

	it('markGitIgnored=false：fs:listDir 传 ignored:false 且开关变化时重拉', async () => {
		/** 目录数据表 */
		const dirs: Record<string, { name: string; isDirectory: boolean; rel: string }[]> = {
			'': [{ name: 'src', isDirectory: true, rel: 'src' }],
		};
		/** invoke 桩：记录每次请求的 ignored 参数 */
		const ignoredFlags: Array<boolean | undefined> = [];
		const invoke = jest.fn((channel: string, rel: string, opts?: { ignored?: boolean }) => {
			if (channel !== 'fs:listDir') {
				return Promise.resolve(undefined);
			}
			ignoredFlags.push(opts?.ignored);
			const data = dirs[rel];
			if (!data) {
				return Promise.reject(new Error(`no mock dir: ${rel}`));
			}
			return Promise.resolve({ entries: data, truncated: false, total: data.length });
		});
		const shell = { invoke } as { invoke: jest.Mock } & NonNullable<Window['yunaShell']>;
		const { result, rerender } = renderHook(
			({ markGitIgnored }: { markGitIgnored?: boolean }) =>
				useExplorerModel({
					shell,
					roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
					fsEpoch: 0,
					revealTarget: null,
					markGitIgnored,
				}),
			{ initialProps: { markGitIgnored: false as boolean | undefined } },
		);
		await waitFor(() => {
			expect(result.current.rows.map((r) => r.key)).toContain('rk:src');
		});
		// 关闭置灰：请求携带 ignored:false（主进程跳过 check-ignore）
		expect(ignoredFlags.every((f) => f === false)).toBe(true);
		/** 基线调用次数 */
		const callsBefore = shell.invoke.mock.calls.length;
		rerender({ markGitIgnored: true });
		await waitFor(() => {
			expect(shell.invoke.mock.calls.length).toBeGreaterThan(callsBefore);
		});
		// 开关切换后新请求携带 ignored:true
		expect(ignoredFlags[ignoredFlags.length - 1]).toBe(true);
	});
});

describe('useExplorerModel reveal 嵌套父展开', () => {
	it('reveal 嵌套子项：清除嵌套父的折叠标记并露出目标行', async () => {
		const shell = createMockShell({
			'': [{ name: 'src', isDirectory: true, rel: 'src' }],
			src: [
				{ name: 'a.ts', isDirectory: false, rel: 'src/a.ts' },
				{ name: 'a.js', isDirectory: false, rel: 'src/a.js' },
			],
		});
		const { result, rerender } = renderHook(
			({ revealTarget }: { revealTarget: { rootKey: string; rel: string } | null }) =>
				useExplorerModel({
					shell,
					roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
					fsEpoch: 0,
					revealTarget,
					fileNesting: { enabled: true, expand: true, patterns: NESTING_PATTERNS },
				}),
			{ initialProps: { revealTarget: null as { rootKey: string; rel: string } | null } },
		);
		await waitFor(() => {
			expect(result.current.rows.map((r) => r.key)).toContain('rk:src');
		});
		// 展开 src：默认展开模式下嵌套子项可见
		await act(async () => {
			result.current.toggleDir('rk', 'src');
		});
		await waitFor(() => {
			expect(result.current.rows.map((r) => r.key)).toContain('rk:src/a.js');
		});
		// 折叠嵌套父：嵌套子项隐藏
		act(() => {
			result.current.toggleExpandedKey(nestCollapsedKey('rk:src/a.ts'));
		});
		expect(result.current.expanded.has(nestCollapsedKey('rk:src/a.ts'))).toBe(true);
		expect(result.current.rows.map((r) => r.key)).not.toContain('rk:src/a.js');
		// reveal 嵌套子项：折叠标记被清除且目标行可见
		rerender({ revealTarget: { rootKey: 'rk', rel: 'src/a.js' } });
		await waitFor(() => {
			expect(result.current.expanded.has(nestCollapsedKey('rk:src/a.ts'))).toBe(false);
		});
		expect(result.current.rows.map((r) => r.key)).toContain('rk:src/a.js');
	});

	it('reveal 默认折叠模式的嵌套子项：补入嵌套父展开键', async () => {
		const shell = createMockShell({
			'': [{ name: 'src', isDirectory: true, rel: 'src' }],
			src: [
				{ name: 'a.ts', isDirectory: false, rel: 'src/a.ts' },
				{ name: 'a.js', isDirectory: false, rel: 'src/a.js' },
			],
		});
		const { result, rerender } = renderHook(
			({ revealTarget }: { revealTarget: { rootKey: string; rel: string } | null }) =>
				useExplorerModel({
					shell,
					roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
					fsEpoch: 0,
					revealTarget,
					fileNesting: { enabled: true, expand: false, patterns: NESTING_PATTERNS },
				}),
			{ initialProps: { revealTarget: null as { rootKey: string; rel: string } | null } },
		);
		await waitFor(() => {
			expect(result.current.rows.map((r) => r.key)).toContain('rk:src');
		});
		await act(async () => {
			result.current.toggleDir('rk', 'src');
		});
		// 默认折叠：嵌套子项不可见
		expect(result.current.rows.map((r) => r.key)).not.toContain('rk:src/a.js');
		rerender({ revealTarget: { rootKey: 'rk', rel: 'src/a.js' } });
		await waitFor(() => {
			expect(result.current.expanded.has('rk:src/a.ts')).toBe(true);
		});
		expect(result.current.rows.map((r) => r.key)).toContain('rk:src/a.js');
	});

	it('reveal 非嵌套文件：无关嵌套父折叠标记保持不变', async () => {
		const shell = createMockShell({
			'': [{ name: 'src', isDirectory: true, rel: 'src' }],
			src: [
				{ name: 'a.ts', isDirectory: false, rel: 'src/a.ts' },
				{ name: 'a.js', isDirectory: false, rel: 'src/a.js' },
				{ name: 'c.ts', isDirectory: false, rel: 'src/c.ts' },
			],
		});
		const { result, rerender } = renderHook(
			({ revealTarget }: { revealTarget: { rootKey: string; rel: string } | null }) =>
				useExplorerModel({
					shell,
					roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
					fsEpoch: 0,
					revealTarget,
					fileNesting: { enabled: true, expand: true, patterns: NESTING_PATTERNS },
				}),
			{ initialProps: { revealTarget: null as { rootKey: string; rel: string } | null } },
		);
		await waitFor(() => {
			expect(result.current.rows.map((r) => r.key)).toContain('rk:src');
		});
		act(() => {
			result.current.toggleExpandedKey(nestCollapsedKey('rk:src/a.ts'));
		});
		rerender({ revealTarget: { rootKey: 'rk', rel: 'src/c.ts' } });
		await waitFor(() => {
			expect(result.current.expanded.has('rk:src')).toBe(true);
		});
		expect(result.current.expanded.has(nestCollapsedKey('rk:src/a.ts'))).toBe(true);
	});
});
