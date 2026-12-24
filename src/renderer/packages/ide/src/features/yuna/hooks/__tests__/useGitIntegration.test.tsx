/**
 * useGitIntegration 测试：git:status 选项透传、截断提示与参考根参数保持不变。
 */

import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../../agent-chat/src/i18n';
import { useGitIntegration } from '../../../../../../agent-chat/src/hooks/useGitIntegration';
import { useScmViewPrefs } from '../../../../../../agent-chat/src/hooks/useScmViewPrefs';

/** 包裹国际化 Provider */
function wrapper({ children }: { children: ReactNode }) {
	return <I18nProvider>{children}</I18nProvider>;
}

/** 状态响应桩 */
function statusResponse(truncated: boolean) {
	return {
		ok: true,
		branch: 'main',
		lines: [],
		pathStatus: {},
		changedPaths: [],
		stagedRels: [],
		unstagedRels: [],
		untrackedRels: [],
		conflictRels: [],
		...(truncated ? { truncated: true, truncatedCount: 2 } : {}),
	};
}

/** 构造按通道返回的 shell 桩 */
function buildShell(statusResult: ReturnType<typeof statusResponse>) {
	const invoke = jest.fn(async (channel: string) => {
		switch (channel) {
			case 'git:status':
				return statusResult;
			case 'git:listBranches':
				return { ok: true, branches: ['main'], current: 'main' };
			case 'git:syncStatus':
				return { ok: true, branch: 'main', hasUpstream: true, ahead: 0, behind: 0 };
			default:
				return { ok: true };
		}
	});
	const shell = { invoke } as unknown as NonNullable<Window['yunaShell']>;
	return { invoke, shell };
}

/** 构造聚合通道 shell 桩（返回瘦身 entries，由渲染层派生视图） */
function buildAggregateShell(currentBranch: () => string = () => 'main') {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'git:statusAggregate') {
			return {
				ok: true,
				aggregated: true,
				isRepo: true,
				branch: currentBranch(),
				currentBranch: currentBranch(),
				sync: { branch: 'main', hasUpstream: true, ahead: 3, behind: 1 },
				branches: ['main', 'dev'],
				repoState: 'none',
				entries: [
					{ rel: 'a.ts', xy: ' M', label: 'M', staged: false, unstaged: true, untracked: false },
					{ rel: 'b.ts', xy: '??', label: 'U', staged: false, unstaged: true, untracked: true },
				],
				stagedRels: [],
				unstagedRels: ['a.ts'],
				untrackedRels: ['b.ts'],
				conflictRels: [],
			};
		}
		// info 聚合通道命中后不应再触达旧接口；返回标记以便断言
		return { ok: false, error: `unexpected:${channel}` };
	});
	const shell = { invoke } as unknown as NonNullable<Window['yunaShell']>;
	return { invoke, shell };
}

beforeEach(() => {
	// 每个用例先恢复默认偏好，避免模块级共享状态互相污染
	const reset = renderHook(() => useScmViewPrefs(), { wrapper });
	act(() => reset.result.current.reset());
	reset.unmount();
});

describe('useGitIntegration git:status 选项', () => {
	it('默认传入 mixed 未跟踪展示、条目上限与相似度阈值', async () => {
		const { invoke, shell } = buildShell(statusResponse(false));
		const { result } = renderHook(
			() => ({ git: useGitIntegration(shell, '/workspace'), prefs: useScmViewPrefs() }),
			{ wrapper }
		);

		await waitFor(() => {
			expect(invoke).toHaveBeenCalledWith(
				'git:status',
				{ untrackedChanges: 'mixed', statusLimit: 10000, similarityThreshold: 50 },
				'main'
			);
		});

		await waitFor(() => expect(result.current.git.gitStatusOk).toBe(true));
	});

	it('偏好切到 separate 后按新参数刷新', async () => {
		const { invoke, shell } = buildShell(statusResponse(false));
		const { result } = renderHook(
			() => ({ git: useGitIntegration(shell, '/workspace'), prefs: useScmViewPrefs() }),
			{ wrapper }
		);

		act(() => result.current.prefs.setUntrackedChanges('separate'));

		await waitFor(() => {
			expect(invoke).toHaveBeenCalledWith(
				'git:status',
				{ untrackedChanges: 'separate', statusLimit: 10000, similarityThreshold: 50 },
				'main'
			);
		});
	});

	it('响应截断时经 gitActionError 提示条目上限', async () => {
		const { shell } = buildShell(statusResponse(true));
		const { result } = renderHook(() => useGitIntegration(shell, '/workspace'), { wrapper });

		await waitFor(() => {
			expect(result.current.gitActionError).toBe('检测到过多更改，下面仅显示前 10000 个更改。');
		});
	});

	it('未截断时保留空提示', async () => {
		const { shell } = buildShell(statusResponse(false));
		const { result } = renderHook(() => useGitIntegration(shell, '/workspace'), { wrapper });

		await waitFor(() => expect(result.current.gitStatusOk).toBe(true));
		expect(result.current.gitActionError).toBeNull();
	});
});

describe('useGitIntegration 聚合通道', () => {
	it('优先走 git:statusAggregate 并由 entries 派生视图，不再调用旧接口', async () => {
		const { invoke, shell } = buildAggregateShell();
		const { result } = renderHook(() => useGitIntegration(shell, '/workspace'), { wrapper });

		await waitFor(() => expect(result.current.gitStatusOk).toBe(true));
		expect(invoke).toHaveBeenCalledWith(
			'git:statusAggregate',
			{ untrackedChanges: 'mixed', statusLimit: 10000, similarityThreshold: 50 },
			'main'
		);
		expect(invoke).not.toHaveBeenCalledWith('git:status', expect.anything(), expect.anything());
		expect(result.current.gitPathStatus).toEqual({
			'a.ts': { xy: ' M', label: 'M' },
			'b.ts': { xy: '??', label: 'U' },
		});
		expect(result.current.gitLines).toEqual([' M a.ts', '?? b.ts']);
		expect(result.current.gitChangedPaths).toEqual(['a.ts', 'b.ts']);
		expect(result.current.gitStagedRels).toEqual([]);
		expect(result.current.gitUnstagedRels).toEqual(['a.ts']);
		expect(result.current.gitUntrackedRels).toEqual(['b.ts']);
		expect(result.current.gitSync).toEqual({ branch: 'main', hasUpstream: true, ahead: 3, behind: 1 });
		expect(result.current.gitBranchList).toEqual(['main', 'dev']);
		expect(result.current.gitBranch).toBe('main');
	});

	it('手动刷新 force 跳过快照门禁，仍递增树 epoch', async () => {
		const { shell } = buildAggregateShell();
		const { result } = renderHook(() => useGitIntegration(shell, '/workspace'), { wrapper });
		await waitFor(() => expect(result.current.gitStatusOk).toBe(true));
		const baselineEpoch = result.current.treeEpoch;

		await act(async () => {
			await result.current.refreshGit();
		});
		expect(result.current.treeEpoch).toBe(baselineEpoch);

		await act(async () => {
			await result.current.refreshGit({ force: true });
		});
		expect(result.current.treeEpoch).toBe(baselineEpoch + 1);
	});

	it('普通 status 变化不重拉目录树（treeEpoch 不变）', async () => {
		let branch = 'main';
		const { shell } = buildAggregateShell(() => branch);
		const { result } = renderHook(() => useGitIntegration(shell, '/workspace'), { wrapper });
		await waitFor(() => expect(result.current.gitStatusOk).toBe(true));
		const baselineEpoch = result.current.treeEpoch;

		branch = 'dev';
		await act(async () => {
			await result.current.refreshGit();
		});

		expect(result.current.gitBranch).toBe('dev');
		expect(result.current.treeEpoch).toBe(baselineEpoch);
	});

	it('自动预取只请求有界前缀，避免大仓库海量 diff 请求', async () => {
		const entries = Array.from({ length: 300 }, (_, i) => ({
			rel: `f${i}.ts`,
			xy: ' M',
			label: 'M',
			staged: false,
			unstaged: true,
			untracked: false,
		}));
		const invoke = jest.fn(async (channel: string, ...rest: unknown[]) => {
			if (channel === 'git:statusAggregate') {
				return {
					ok: true,
					aggregated: true,
					isRepo: true,
					branch: 'main',
					currentBranch: 'main',
					sync: { branch: 'main', hasUpstream: true, ahead: 0, behind: 0 },
					branches: ['main'],
					repoState: 'none',
					entries,
					stagedRels: [],
					unstagedRels: entries.map((e) => e.rel),
					untrackedRels: [],
					conflictRels: [],
				};
			}
			if (channel === 'git:diffPreviews') {
				return { ok: true, previews: {} };
			}
			void rest;
			return { ok: false };
		});
		const shell = { invoke } as unknown as NonNullable<Window['yunaShell']>;
		const { result } = renderHook(() => useGitIntegration(shell, '/workspace'), { wrapper });
		await waitFor(() => expect(result.current.gitStatusOk).toBe(true));

		await act(async () => {
			await result.current.loadGitDiffPreviews();
		});

		const diffCalls = invoke.mock.calls.filter((call) => call[0] === 'git:diffPreviews');
		const requested = diffCalls.reduce((sum, call) => {
			const paths = call[1];
			return sum + (Array.isArray(paths) ? paths.length : 0);
		}, 0);
		expect(requested).toBe(200);
		expect(diffCalls.every((call) => Array.isArray(call[1]) && call[1].length <= 24)).toBe(true);
	});

	it('聚合通道缺失（旧主进程/测试桩）时回退到旧三接口', async () => {
		const { invoke, shell } = buildShell(statusResponse(false));
		const { result } = renderHook(() => useGitIntegration(shell, '/workspace'), { wrapper });

		await waitFor(() => expect(result.current.gitStatusOk).toBe(true));
		expect(invoke).toHaveBeenCalledWith('git:status', expect.anything(), 'main');
		expect(invoke).toHaveBeenCalledWith('git:listBranches');
		expect(invoke).toHaveBeenCalledWith('git:syncStatus');
	});
});
