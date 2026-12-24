/**
 * SCM 标题储藏动作测试：三条变体菜单项打开弹窗并提交到正确通道与入参。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { createTranslate } from '../../../../../../../../../agent-chat/src/i18n';
import type { ScmMenuItem } from '../../../../../../../../../agent-chat/src/components/sidebar/ScmContextMenu';
import type { ScmTitleShell } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/titleMenu/titleMenuData';
import { useScmTitleMenuActions } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/titleMenu/useScmTitleMenuActions';

const t = createTranslate('zh-CN');

/** shell 桩：记录 invoke 并返回成功 */
function makeShell(): { shell: ScmTitleShell; invoke: jest.Mock } {
	const invoke = jest.fn(async () => ({ ok: true }));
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

/** 取储藏子菜单项 */
function stashItem(items: ScmMenuItem[], key: string): ScmMenuItem {
	const group = items.find((item) => item.key === 'stashGroup');
	return (group?.children ?? []).find((item) => item.key === key) as ScmMenuItem;
}

describe('SCM 标题储藏动作', () => {
	it.each([
		{ key: 'stash', variant: 'changes', channel: 'git:stash', args: ['wip', 'main'] },
		{
			key: 'stashIncludeUntracked',
			variant: 'includeUntracked',
			channel: 'git:stashIncludeUntracked',
			args: [{ message: 'wip' }, 'main'],
		},
		{
			key: 'stashStaged',
			variant: 'staged',
			channel: 'git:stashStaged',
			args: [{ message: 'wip' }, 'main'],
		},
	])('$key 变体打开弹窗并提交到 $channel', async ({ key, variant, channel, args }) => {
		const { shell, invoke } = makeShell();
		const { hook, onRefresh } = setup(shell);

		act(() => {
			stashItem(hook.result.current.menuItems, key).onClick?.();
		});
		expect(hook.result.current.stashVariant).toBe(variant);

		await act(async () => {
			hook.result.current.submitStash('wip');
		});

		await waitFor(() => expect(hook.result.current.stashVariant).toBeNull());
		expect(invoke).toHaveBeenCalledWith(channel, ...args);
		expect(onRefresh).toHaveBeenCalledWith('main');
	});

	it('空消息允许提交', async () => {
		const { shell, invoke } = makeShell();
		const { hook } = setup(shell);

		act(() => {
			stashItem(hook.result.current.menuItems, 'stash').onClick?.();
		});
		await act(async () => {
			hook.result.current.submitStash('');
		});

		expect(invoke).toHaveBeenCalledWith('git:stash', '', 'main');
	});
});
