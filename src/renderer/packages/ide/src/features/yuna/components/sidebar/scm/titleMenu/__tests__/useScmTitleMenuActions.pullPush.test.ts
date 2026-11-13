/**
 * SCM 标题拉取推送选择器测试：从远端拉取与推送到远端提交到正确通道与入参。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { createTranslate } from '../../../../../i18n';
import type { ScmMenuItem } from '../../../ScmContextMenu';
import type { ScmTitleShell } from '../titleMenuData';
import { useScmTitleMenuActions } from '../useScmTitleMenuActions';

const t = createTranslate('zh-CN');

/** shell 桩：按通道返回远端分支与远端列表 */
function makeShell(remoteBranches: string[], remotes: string[]): { shell: ScmTitleShell; invoke: jest.Mock } {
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

	it('推送到远端加载远程列表并省略分支提交', async () => {
		const { shell, invoke } = makeShell([], ['upstream', 'origin']);
		const { hook, onRefresh } = setup(shell);

		act(() => {
			pullPushItem(hook.result.current.menuItems, 'pushTo').onClick?.();
		});
		await waitFor(() => expect(hook.result.current.picker?.options).toHaveLength(2));
		expect(hook.result.current.picker?.options.map((option) => option.value)).toEqual(['upstream', 'origin']);

		await act(async () => {
			hook.result.current.submitPicker('upstream');
		});

		await waitFor(() => expect(hook.result.current.picker).toBeNull());
		expect(invoke).toHaveBeenCalledWith('git:pushTo', { remote: 'upstream' }, 'main');
		expect(onRefresh).toHaveBeenCalledWith('main');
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
});
