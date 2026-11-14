/**
 * SCM 标题拉取推送选择器测试：从远端拉取与推送到远端提交到正确通道与入参。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { createTranslate } from '../../../../../i18n';
import type { ScmMenuItem } from '../../../ScmContextMenu';
import type { ScmTitleShell } from '../titleMenuData';
import { useScmTitleMenuActions } from '../useScmTitleMenuActions';

const t = createTranslate('zh-CN');

/** shell 桩：按通道返回远端分支、远端与本地分支列表 */
function makeShell(
	remoteBranches: string[],
	remotes: string[],
	localBranches: Array<{ name: string; current: boolean }> = [],
): { shell: ScmTitleShell; invoke: jest.Mock } {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'git:listRemoteBranches') {
			return {
				ok: true,
				branches: remoteBranches.map((name) => ({ name, remote: name.split('/')[0] ?? '' })),
			};
		}
		if (channel === 'git:listRemotes') {
			return { ok: true, remotes: remotes.map((name) => ({ name })) };
		}
		if (channel === 'git:listBranchesDetailed') {
			return { ok: true, branches: localBranches };
		}
		return { ok: true };
	});
	return { shell: { invoke } as ScmTitleShell, invoke };
}

/** 构造标题动作 hook */
function setup(shell: ScmTitleShell) {
	const onRefresh = jest.fn();
	const onError = jest.fn();
	const hook = renderHook(() =>
		useScmTitleMenuActions({
			shell,
			t,
			rootKey: 'main',
			viewMenuItems: [],
			allowNoVerifyCommit: true,
			network: {
				onSync: jest.fn(),
				onPull: jest.fn(),
				onPush: jest.fn(),
				onFetch: jest.fn(),
			},
			onCommitCommand: jest.fn(),
			onChangesCommand: jest.fn(),
			onShowGitOutput: jest.fn(),
			onPublishBranch: jest.fn(),
			onOpenBranchList: jest.fn(),
			onCreateBranch: jest.fn(),
			onViewStashes: jest.fn(),
			onRefresh,
			onError,
		}),
	);
	return { hook, onRefresh, onError };
}

/** 取拉取推送子菜单项 */
function pullPushItem(items: ScmMenuItem[], key: string): ScmMenuItem {
	const group = items.find((item) => item.key === 'pullPushGroup');
	return (group?.children ?? []).find((item) => item.key === key) as ScmMenuItem;
}

/** 取存储库子菜单项 */
function repositoriesItem(items: ScmMenuItem[], key: string): ScmMenuItem {
	const group = items.find((item) => item.key === 'repositoriesGroup');
	return (group?.children ?? []).find((item) => item.key === key) as ScmMenuItem;
}

describe('SCM 标题拉取推送选择器', () => {
	it('从远端拉取加载远端分支并按拆分引用提交', async () => {
		const { shell, invoke } = makeShell(['origin/feature/x'], []);
		const { hook, onRefresh } = setup(shell);

		act(() => {
			pullPushItem(hook.result.current.menuItems, 'pullFrom').onClick?.();
		});
		await waitFor(() => expect(hook.result.current.picker?.options).toHaveLength(1));
		expect(hook.result.current.picker?.options[0]?.value).toBe('origin/feature/x');

		await act(async () => {
			hook.result.current.submitPicker('origin/feature/x');
		});

		await waitFor(() => expect(hook.result.current.picker).toBeNull());
		expect(invoke).toHaveBeenCalledWith('git:pullFrom', { remote: 'origin', branch: 'feature/x' }, 'main');
		expect(onRefresh).toHaveBeenCalledWith('main');
	});

	it('推送到远端先选远端再选分支后按远端与分支提交', async () => {
		const { shell, invoke } = makeShell([], ['upstream', 'origin'], [
			{ name: 'master', current: true },
			{ name: 'feature/x', current: false },
		]);
		const { hook, onRefresh } = setup(shell);

		act(() => {
			pullPushItem(hook.result.current.menuItems, 'pushTo').onClick?.();
		});
		// 第一步：加载远端列表
		await waitFor(() => expect(hook.result.current.picker?.options).toHaveLength(2));
		expect(hook.result.current.picker?.options.map((option) => option.value)).toEqual(['upstream', 'origin']);

		// 提交远端后进入第二步分支选择，不触发推送
		await act(async () => {
			hook.result.current.submitPicker('upstream');
		});
		await waitFor(() => expect(hook.result.current.picker?.options).toHaveLength(2));
		expect(hook.result.current.picker?.options.map((option) => option.value)).toEqual(['master', 'feature/x']);
		expect(invoke).not.toHaveBeenCalledWith('git:pushTo', { remote: 'upstream' }, 'main');
		expect(invoke).not.toHaveBeenCalledWith('git:pushTo', expect.objectContaining({ remote: 'upstream' }), 'main');

		// 第二步：提交分支后按远端与分支推送
		await act(async () => {
			hook.result.current.submitPicker('master');
		});
		await waitFor(() => expect(hook.result.current.picker).toBeNull());
		expect(invoke).toHaveBeenCalledWith('git:pushTo', { remote: 'upstream', branch: 'master' }, 'main');
		expect(onRefresh).toHaveBeenCalledWith('main');
	});

	it('推送分支选择阶段取消仅关闭且不触发推送', async () => {
		const { shell, invoke } = makeShell([], ['origin'], [{ name: 'master', current: true }]);
		const { hook } = setup(shell);

		act(() => {
			pullPushItem(hook.result.current.menuItems, 'pushTo').onClick?.();
		});
		await waitFor(() => expect(hook.result.current.picker?.options).toHaveLength(1));

		await act(async () => {
			hook.result.current.submitPicker('origin');
		});
		await waitFor(() => expect(hook.result.current.picker?.options).toHaveLength(1));

		act(() => {
			hook.result.current.cancelPicker();
		});

		expect(hook.result.current.picker).toBeNull();
		expect(invoke).not.toHaveBeenCalledWith('git:pushTo', expect.anything(), 'main');
	});

	it('无法识别远端的引用提交时提示错误', async () => {
		const { shell } = makeShell([], []);
		const { hook, onError } = setup(shell);

		act(() => {
			pullPushItem(hook.result.current.menuItems, 'pullFrom').onClick?.();
		});
		await waitFor(() => expect(hook.result.current.picker).not.toBeNull());

		await act(async () => {
			hook.result.current.submitPicker('noSlashRef');
		});

		expect(onError).toHaveBeenCalled();
	});

	it('拉取（变基）确认后按 rebase 标志提交', async () => {
		const { shell, invoke } = makeShell(['origin/feature/x'], []);
		const { hook } = setup(shell);

		act(() => {
			pullPushItem(hook.result.current.menuItems, 'pullRebase').onClick?.();
		});
		await waitFor(() => expect(hook.result.current.picker?.options).toHaveLength(1));

		await act(async () => {
			hook.result.current.submitPicker('origin/feature/x');
		});

		// 弹出变基确认弹窗并确认
		await waitFor(() => expect(hook.result.current.confirm).not.toBeNull());
		await act(async () => {
			await hook.result.current.confirm?.run();
		});

		await waitFor(() => expect(invoke).toHaveBeenCalledWith(
			'git:pullFrom',
			{ remote: 'origin', branch: 'feature/x', rebase: true },
			'main',
		));
	});

	it('同步（变基）确认后拉取成功再接续推送', async () => {
		const { shell, invoke } = makeShell(['origin/master'], []);
		const { hook } = setup(shell);

		act(() => {
			pullPushItem(hook.result.current.menuItems, 'syncRebase').onClick?.();
		});
		await waitFor(() => expect(hook.result.current.picker?.options).toHaveLength(1));

		await act(async () => {
			hook.result.current.submitPicker('origin/master');
		});
		await waitFor(() => expect(hook.result.current.confirm).not.toBeNull());
		await act(async () => {
			await hook.result.current.confirm?.run();
		});

		await waitFor(() => {
			expect(invoke).toHaveBeenCalledWith('git:pullFrom', { remote: 'origin', branch: 'master', rebase: true }, 'main');
			expect(invoke).toHaveBeenCalledWith('git:push', 'main');
		});
	});

	it('强制推送两步选择后确认按 --force-with-lease 提交', async () => {
		const { shell, invoke } = makeShell([], ['origin'], [
			{ name: 'master', current: true },
			{ name: 'feature/x', current: false },
		]);
		const { hook } = setup(shell);

		act(() => {
			pullPushItem(hook.result.current.menuItems, 'forcePush').onClick?.();
		});
		// 第一步：远端列表
		await waitFor(() => expect(hook.result.current.picker?.options.map((option) => option.value)).toEqual(['origin']));

		await act(async () => {
			hook.result.current.submitPicker('origin');
		});
		// 第二步：本地分支列表
		await waitFor(() => expect(hook.result.current.picker?.options.map((option) => option.value)).toEqual(['master', 'feature/x']));

		await act(async () => {
			hook.result.current.submitPicker('master');
		});
		// 强推确认弹窗
		await waitFor(() => expect(hook.result.current.confirm).not.toBeNull());
		await act(async () => {
			await hook.result.current.confirm?.run();
		});

		await waitFor(() => expect(invoke).toHaveBeenCalledWith(
			'git:pushTo',
			{ remote: 'origin', branch: 'master', forceWithLease: true },
			'main',
		));
	});

	it('关闭存储库确认后广播待关闭参考根', async () => {
		const { shell } = makeShell([], []);
		const onRefresh = jest.fn();
		const onError = jest.fn();
		const hook = renderHook(() =>
			useScmTitleMenuActions({
				shell,
				t,
				rootKey: 'main',
				viewMenuItems: [],
				allowNoVerifyCommit: true,
				network: { onSync: jest.fn(), onPull: jest.fn(), onPush: jest.fn(), onFetch: jest.fn() },
				onCommitCommand: jest.fn(),
				onChangesCommand: jest.fn(),
				onShowGitOutput: jest.fn(),
				onPublishBranch: jest.fn(),
				onOpenBranchList: jest.fn(),
				onCreateBranch: jest.fn(),
				onViewStashes: jest.fn(),
				onRefresh,
				onError,
				referenceRoots: [
					{ rootKey: 'ref1', name: 'lib-a' },
					{ rootKey: 'ref2', name: 'lib-b' },
				],
			}),
		);
		// 监听关闭广播
		const listener = jest.fn();
		window.addEventListener('yuna:scm-close-repository', listener);

		act(() => {
			repositoriesItem(hook.result.current.menuItems, 'closeRepository').onClick?.();
		});
		// 选择器候选来自参考根清单
		await waitFor(() => expect(hook.result.current.picker?.options.map((option) => option.value)).toEqual(['ref1', 'ref2']));

		await act(async () => {
			hook.result.current.submitPicker('ref2');
		});
		// 确认文案携带目标名
		await waitFor(() => expect(hook.result.current.confirm?.body).toContain('lib-b'));
		await act(async () => {
			await hook.result.current.confirm?.run();
		});

		expect(listener).toHaveBeenCalledTimes(1);
		const detail = (listener.mock.calls[0]?.[0] as CustomEvent<{ rootKeys: string[] }>).detail;
		expect(detail.rootKeys).toEqual(['ref2']);
		window.removeEventListener('yuna:scm-close-repository', listener);
	});

	it('关闭其他存储库确认后广播其余参考根', async () => {
		const { shell } = makeShell([], []);
		const onRefresh = jest.fn();
		const onError = jest.fn();
		const hook = renderHook(() =>
			useScmTitleMenuActions({
				shell,
				t,
				rootKey: 'main',
				viewMenuItems: [],
				allowNoVerifyCommit: true,
				network: { onSync: jest.fn(), onPull: jest.fn(), onPush: jest.fn(), onFetch: jest.fn() },
				onCommitCommand: jest.fn(),
				onChangesCommand: jest.fn(),
				onShowGitOutput: jest.fn(),
				onPublishBranch: jest.fn(),
				onOpenBranchList: jest.fn(),
				onCreateBranch: jest.fn(),
				onViewStashes: jest.fn(),
				onRefresh,
				onError,
				referenceRoots: [
					{ rootKey: 'ref1', name: 'lib-a' },
					{ rootKey: 'ref2', name: 'lib-b' },
					{ rootKey: 'ref3', name: 'lib-c' },
				],
			}),
		);
		// 监听关闭广播
		const listener = jest.fn();
		window.addEventListener('yuna:scm-close-repository', listener);

		act(() => {
			repositoriesItem(hook.result.current.menuItems, 'closeOtherRepositories').onClick?.();
		});
		await waitFor(() => expect(hook.result.current.picker?.options.map((option) => option.value)).toEqual(['ref1', 'ref2', 'ref3']));

		await act(async () => {
			hook.result.current.submitPicker('ref1');
		});
		// 确认文案携带保留名与待关闭数量
		await waitFor(() => expect(hook.result.current.confirm?.body).toContain('lib-a'));
		await act(async () => {
			await hook.result.current.confirm?.run();
		});

		expect(listener).toHaveBeenCalledTimes(1);
		const detail = (listener.mock.calls[0]?.[0] as CustomEvent<{ rootKeys: string[] }>).detail;
		expect(detail.rootKeys).toEqual(['ref2', 'ref3']);
		window.removeEventListener('yuna:scm-close-repository', listener);
	});
});
