/**
 * useScmRepositoriesData 测试：延迟加载、分组映射、加载态、错误态与跳过非仓库根。
 */

import { act, renderHook } from '@testing-library/react';
import { useScmRepositoriesData, type ScmRepositoriesShellInvoker } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/repositories/useScmRepositoriesData';

/** 默认通道响应 */
const DEFAULT_RESPONSES: Record<string, unknown> = {
	'git:listBranchesDetailed': {
		ok: true,
		branches: [
			{ name: 'main', hash: 'aaa', upstream: 'origin/main', date: '2026-01-01', current: true },
			{ name: 'dev', hash: 'bbb', upstream: '', date: '2026-01-02', current: false },
		],
	},
	'git:listRemoteBranches': {
		ok: true,
		branches: [{ name: 'origin/main', remote: 'origin', hash: 'ccc', date: '2026-01-03' }],
	},
	'git:listTags': {
		ok: true,
		tags: [{ name: 'v1.0.0', hash: 'ddd', date: '2026-01-04', subject: 'release' }],
	},
	'git:stashList': {
		ok: true,
		items: [{ index: 0, ref: 'stash@{0}', date: '2026-01-05', message: 'wip' }],
	},
	'git:worktreeList': {
		ok: true,
		worktrees: [{ path: '/repo/wt', head: 'fff', branch: 'feature', detached: false }],
	},
};

/** 仓库入参 */
const REPOS = [
	{ rootKey: 'main', name: 'yuna' },
	{ rootKey: 'ref/demo', name: 'demo' },
];

/** 构造按通道返回固定值的 shell */
function makeShell(overrides: Record<string, unknown> = {}) {
	const invoke = jest.fn((channel: string) =>
		Promise.resolve(overrides[channel] ?? DEFAULT_RESPONSES[channel]),
	);
	const shell: ScmRepositoriesShellInvoker = { invoke };
	return { shell, invoke };
}

describe('useScmRepositoriesData 加载', () => {
	it('初始不发起请求，refresh 指定仓库后按固定顺序产出分组', async () => {
		const { shell, invoke } = makeShell();
		const { result } = renderHook(() => useScmRepositoriesData(shell, REPOS));

		expect(invoke).not.toHaveBeenCalled();
		expect(result.current.byRoot).toEqual({});

		await act(async () => {
			await result.current.refresh('main');
		});

		expect(invoke).toHaveBeenCalledTimes(5);
		const groups = result.current.byRoot.main;
		expect(groups.map((group) => group.id)).toEqual([
			'branches',
			'remoteBranches',
			'tags',
			'stashes',
			'worktrees',
		]);
		expect(groups[0].items[0]).toMatchObject({ label: 'main', current: true, ref: 'main' });
		expect(groups[1].items[0]).toMatchObject({ label: 'origin/main', description: 'origin' });
		expect(groups[2].items[0]).toMatchObject({ label: 'v1.0.0', description: 'release' });
		expect(groups[3].items[0]).toMatchObject({ label: 'stash@{0}', description: 'wip' });
		expect(groups[4].items[0]).toMatchObject({ label: '/repo/wt', description: 'feature' });
		expect(result.current.loadingByRoot.main).toBe(false);
	});

	it('缺省 refresh 加载全部仓库，跳过显式非仓库根', async () => {
		const { shell, invoke } = makeShell();
		const repos = [...REPOS, { rootKey: 'plain', name: 'plain', isRepo: false }];
		const { result } = renderHook(() => useScmRepositoriesData(shell, repos));

		await act(async () => {
			await result.current.refresh();
		});

		expect(invoke).toHaveBeenCalledTimes(10);
		expect(result.current.byRoot.main).toHaveLength(5);
		expect(result.current.byRoot['ref/demo']).toHaveLength(5);
		expect(result.current.byRoot.plain).toBeUndefined();
	});

	it('请求期间标记加载态，完成后清除', async () => {
		const pending = new Map<string, (value: unknown) => void>();
		const invoke = jest.fn(
			(channel: string) =>
				new Promise<unknown>((resolve) => {
					pending.set(channel, resolve);
				}),
		);
		const shell: ScmRepositoriesShellInvoker = { invoke };
		const { result } = renderHook(() => useScmRepositoriesData(shell, REPOS));

		let refreshPromise: Promise<void> = Promise.resolve();
		act(() => {
			refreshPromise = result.current.refresh('main');
		});
		expect(result.current.loadingByRoot.main).toBe(true);

		await act(async () => {
			pending.get('git:listBranchesDetailed')?.(DEFAULT_RESPONSES['git:listBranchesDetailed']);
			pending.get('git:listRemoteBranches')?.(DEFAULT_RESPONSES['git:listRemoteBranches']);
			pending.get('git:listTags')?.(DEFAULT_RESPONSES['git:listTags']);
			pending.get('git:stashList')?.(DEFAULT_RESPONSES['git:stashList']);
			pending.get('git:worktreeList')?.(DEFAULT_RESPONSES['git:worktreeList']);
			await refreshPromise;
		});
		expect(result.current.loadingByRoot.main).toBe(false);
	});
});

describe('useScmRepositoriesData 异常处理', () => {
	it('单个通道失败时保留其他分组并记录错误', async () => {
		const { shell } = makeShell({
			'git:listTags': { ok: false, error: 'boom' },
		});
		const { result } = renderHook(() => useScmRepositoriesData(shell, REPOS));

		await act(async () => {
			await result.current.refresh('main');
		});

		expect(result.current.errorByRoot.main).toBe('boom');
		expect(result.current.byRoot.main).toHaveLength(5);
		expect(result.current.byRoot.main[0].items).toHaveLength(2);
		expect(result.current.byRoot.main[2].items).toHaveLength(0);
	});

	it('非 git 仓库响应静默跳过，不记录错误', async () => {
		const { shell } = makeShell({
			'git:listBranchesDetailed': { ok: false, error: 'fatal: not a git repository' },
		});
		const { result } = renderHook(() => useScmRepositoriesData(shell, REPOS));

		await act(async () => {
			await result.current.refresh('main');
		});

		expect(result.current.byRoot.main).toEqual([]);
		expect(result.current.errorByRoot.main).toBeNull();
		expect(result.current.loadingByRoot.main).toBe(false);
	});

	it('调用抛错时记录异常消息', async () => {
		const { shell } = makeShell({
			'git:listBranchesDetailed': Promise.reject(new Error('network down')),
		});
		const { result } = renderHook(() => useScmRepositoriesData(shell, REPOS));

		await act(async () => {
			await result.current.refresh('main');
		});

		expect(result.current.errorByRoot.main).toBe('network down');
		expect(result.current.loadingByRoot.main).toBe(false);
	});

	it('无 shell 或未知仓库根时不发起请求', async () => {
		const { shell, invoke } = makeShell();
		const withoutShell = renderHook(() => useScmRepositoriesData(null, REPOS));
		await act(async () => {
			await withoutShell.result.current.refresh('main');
		});
		expect(invoke).not.toHaveBeenCalled();

		const known = renderHook(() => useScmRepositoriesData(shell, REPOS));
		await act(async () => {
			await known.result.current.refresh('unknown');
		});
		expect(invoke).not.toHaveBeenCalled();
	});
});
