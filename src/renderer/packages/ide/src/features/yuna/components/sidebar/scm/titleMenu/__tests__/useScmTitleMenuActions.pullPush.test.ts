/**
 * SCM 标题拉取推送选择器测试：从远端拉取与推送到远端提交到正确通道与入参。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { createTranslate } from '../../../../../../../../../agent-chat/src/i18n';
import type { ScmMenuItem } from '../../../../../../../../../agent-chat/src/components/sidebar/ScmContextMenu';
import type { ScmTitleShell } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/titleMenu/titleMenuData';
import { useScmTitleMenuActions } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/titleMenu/useScmTitleMenuActions';

const t = createTranslate('zh-CN');

/** shell 桩：按通道返回远端分支、远端与本地分支列表（含标签与储藏清单） */
function makeShell(
	remoteBranches: string[],
	remotes: string[],
	localBranches: Array<{ name: string; current: boolean; hash?: string }> = [],
	tags: Array<{ name: string; hash?: string }> = [],
): { shell: ScmTitleShell; invoke: jest.Mock } {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'git:listRemoteBranches') {
			return {
				ok: true,
				branches: remoteBranches.map((name) => ({ name, remote: name.split('/')[0] ?? '', hash: 'r-' + name })),
			};
		}
		if (channel === 'git:listRemotes') {
			return { ok: true, remotes: remotes.map((name) => ({ name })) };
		}
		if (channel === 'git:listBranchesDetailed') {
			return {
				ok: true,
				branches: localBranches.map((row) => ({ ...row, hash: row.hash ?? 'h-' + row.name })),
			};
		}
		if (channel === 'git:listTags') {
			return { ok: true, tags };
		}
		if (channel === 'git:stashList') {
			return { ok: true, items: [{ index: 0, ref: 'stash@{0}', date: '', message: 'wip' }] };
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

/** 取分组子菜单项（branchGroup/stashGroup 等通用） */
function groupItem(items: ScmMenuItem[], groupKey: string, key: string): ScmMenuItem {
	const group = items.find((item) => item.key === groupKey);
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

	it('检出（分离 HEAD）选定引用按提交哈希分离检出', async () => {
		const { shell, invoke } = makeShell(['origin/feature/x'], [], [{ name: 'master', current: true }]);
		const { hook, onRefresh } = setup(shell);

		act(() => {
			groupItem(hook.result.current.menuItems, 'branchGroup', 'checkoutDetached').onClick?.();
		});
		// 候选包含本地与远端分支（值直接携带提交哈希）
		await waitFor(() => expect(hook.result.current.picker?.options).toHaveLength(2));
		expect(hook.result.current.picker?.options.map((option) => option.value)).toEqual(['h-master', 'r-origin/feature/x']);
		expect(hook.result.current.picker?.options.map((option) => option.label)).toEqual(['master', 'origin/feature/x']);

		// 选定远端引用候选（值为其提交哈希）：直接分离检出，不弹确认
		await act(async () => {
			hook.result.current.submitPicker('r-origin/feature/x');
		});

		await waitFor(() => expect(hook.result.current.picker).toBeNull());
		expect(invoke).toHaveBeenCalledWith('git:checkoutCommit', 'r-origin/feature/x', 'main');
		expect(invoke).not.toHaveBeenCalledWith('git:checkoutBranch', 'origin/feature/x', 'main');
		expect(onRefresh).toHaveBeenCalledWith('main');
	});

	it('从…创建分支先选起点再命名建分支', async () => {
		const { shell, invoke } = makeShell(['origin/feature/x'], [], [{ name: 'master', current: true }], [
			{ name: 'v1.0', hash: 't-v1.0' },
		]);
		const { hook, onRefresh } = setup(shell);

		act(() => {
			groupItem(hook.result.current.menuItems, 'branchGroup', 'createFrom').onClick?.();
		});
		// 第一步候选：本地分支+远端分支+标签（标签带 tags/ 前缀）
		await waitFor(() => expect(hook.result.current.picker?.options).toHaveLength(3));
		expect(hook.result.current.picker?.options.map((option) => option.label)).toEqual([
			'master',
			'origin/feature/x',
			'tags/v1.0',
		]);

		// 选定起点后进入命名弹窗（哈希暂存，不触发建分支）
		await act(async () => {
			hook.result.current.submitPicker('r-origin/feature/x');
		});
		await waitFor(() => expect(hook.result.current.branchFromPoint).toBe('r-origin/feature/x'));
		expect(invoke).not.toHaveBeenCalledWith('git:createBranch', expect.anything(), 'main', expect.anything());

		// 第二步提交分支名：按名称+起点哈希建分支
		await act(async () => {
			await hook.result.current.submitBranchName('feature/new');
		});
		await waitFor(() => expect(hook.result.current.branchFromPoint).toBeNull());
		expect(invoke).toHaveBeenCalledWith('git:createBranch', 'feature/new', 'main', 'r-origin/feature/x');
		expect(onRefresh).toHaveBeenCalledWith('main');
	});

	it('从…创建分支候选选定标签起点时按标签哈希建分支', async () => {
		const { shell, invoke } = makeShell([], [], [{ name: 'master', current: true }], [{ name: 'v1.0', hash: 't-v1.0' }]);
		const { hook } = setup(shell);

		act(() => {
			groupItem(hook.result.current.menuItems, 'branchGroup', 'createFrom').onClick?.();
		});
		await waitFor(() => expect(hook.result.current.picker?.options).toHaveLength(2));

		await act(async () => {
			hook.result.current.submitPicker('t-v1.0');
		});
		await waitFor(() => expect(hook.result.current.branchFromPoint).toBe('t-v1.0'));

		await act(async () => {
			await hook.result.current.submitBranchName('hotfix');
		});
		await waitFor(() => expect(invoke).toHaveBeenCalledWith('git:createBranch', 'hotfix', 'main', 't-v1.0'));
	});

	it('从…创建分支命名阶段取消仅关闭弹窗且不建分支', async () => {
		const { shell, invoke } = makeShell([], [], [{ name: 'master', current: true }]);
		const { hook } = setup(shell);

		act(() => {
			groupItem(hook.result.current.menuItems, 'branchGroup', 'createFrom').onClick?.();
		});
		await waitFor(() => expect(hook.result.current.picker?.options).toHaveLength(1));

		await act(async () => {
			hook.result.current.submitPicker('h-master');
		});
		await waitFor(() => expect(hook.result.current.branchFromPoint).toBe('h-master'));

		act(() => {
			hook.result.current.cancelBranchName();
		});
		expect(hook.result.current.branchFromPoint).toBeNull();
		expect(invoke).not.toHaveBeenCalledWith('git:createBranch', expect.anything(), 'main', expect.anything());
	});

	it('清空所有储藏确认后执行清空并刷新', async () => {
		const { shell, invoke } = makeShell([], []);
		const { hook, onRefresh } = setup(shell);

		act(() => {
			groupItem(hook.result.current.menuItems, 'stashGroup', 'clearAll').onClick?.();
		});

		// 确认文案携带储藏数量
		await waitFor(() => expect(hook.result.current.confirm).not.toBeNull());
		expect(hook.result.current.confirm?.body).toContain('1');
		await act(async () => {
			await hook.result.current.confirm?.run();
		});

		await waitFor(() => expect(invoke).toHaveBeenCalledWith('git:stashDropAll', 'main'));
		expect(onRefresh).toHaveBeenCalledWith('main');
	});

	it('无储藏时清空直接提示不弹确认', async () => {
		// shell 桩：stashList 返回空清单
		const invoke = jest.fn(async (channel: string) => {
			if (channel === 'git:stashList') {
				return { ok: true, items: [] };
			}
			return { ok: true };
		});
		const shell = { invoke } as ScmTitleShell;
		const { hook } = setup(shell);

		act(() => {
			groupItem(hook.result.current.menuItems, 'stashGroup', 'clearAll').onClick?.();
		});

		await waitFor(() => expect(hook.result.current.confirm).toBeNull());
		expect(invoke).toHaveBeenCalledWith('git:stashList', 'main');
		expect(invoke).not.toHaveBeenCalledWith('git:stashDropAll', 'main');
	});
});
