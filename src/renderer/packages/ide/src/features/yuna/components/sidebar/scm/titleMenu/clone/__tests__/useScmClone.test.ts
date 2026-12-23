/**
 * SCM 标题克隆动作测试：菜单项打开弹窗、取消选择提示与提交到 git:clone 通道。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { createTranslate } from '../../../../../../../../../../agent-chat/src/i18n';
import type { ScmMenuItem } from '../../../../../../../../../../agent-chat/src/components/sidebar/ScmContextMenu';
import type { ScmTitleShell } from '../../../../../../../../../../agent-chat/src/components/sidebar/scm/titleMenu/titleMenuData';
import { useScmTitleMenuActions } from '../../../../../../../../../../agent-chat/src/components/sidebar/scm/titleMenu/useScmTitleMenuActions';

const t = createTranslate('zh-CN');

/** shell 桩：记录 invoke 并可指定各通道返回值 */
function makeShell(invokeImpl: (channel: string, args: unknown[]) => unknown = () => ({ ok: true })) {
	const invoke = jest.fn(async (channel: string, ...args: unknown[]) => invokeImpl(channel, args));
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

/** 取头部克隆菜单项 */
function cloneItem(items: ScmMenuItem[]): ScmMenuItem {
	return items.find((item) => item.key === 'headerClone') as ScmMenuItem;
}

describe('SCM 标题克隆动作', () => {
	it('克隆菜单项打开弹窗，提交后调用 git:clone 并关闭弹窗', async () => {
		const { shell, invoke } = makeShell();
		const { hook, onError } = setup(shell);

		act(() => {
			cloneItem(hook.result.current.menuItems).onClick?.();
		});
		expect(hook.result.current.clone.cloneOpen).toBe(true);

		await act(async () => {
			hook.result.current.clone.submitClone({ url: 'https://example.com/repo.git', path: 'D:/tmp/repo' });
		});

		await waitFor(() => expect(hook.result.current.clone.cloneOpen).toBe(false));
		expect(invoke).toHaveBeenCalledWith('git:clone', { url: 'https://example.com/repo.git', path: 'D:/tmp/repo' }, 'main');
		expect(onError).not.toHaveBeenCalled();
	});

	it('克隆失败时保持弹窗打开并提示错误', async () => {
		const { shell } = makeShell(() => ({ ok: false, error: 'clone-failed', message: 'fatal: not found' }));
		const { hook, onError } = setup(shell);

		act(() => {
			cloneItem(hook.result.current.menuItems).onClick?.();
		});
		await act(async () => {
			hook.result.current.clone.submitClone({ url: 'https://example.com/repo.git', path: 'D:/tmp/repo' });
		});

		expect(hook.result.current.clone.cloneOpen).toBe(true);
		expect(onError).toHaveBeenCalledWith('fatal: not found');
	});

	it('目录选择取消时提示且不改动目标草稿来源', async () => {
		const { shell } = makeShell((channel) => (channel === 'workspace:pickDirectory' ? { ok: true, canceled: true } : { ok: true }));
		const { hook, onError } = setup(shell);

		await act(async () => {
			const picked = await hook.result.current.clone.pickDirectory();
			expect(picked).toBe('');
		});
		expect(onError).toHaveBeenCalledWith('已取消目录选择');
	});

	it('目录选择成功时返回所选路径', async () => {
		const { shell } = makeShell((channel) =>
			channel === 'workspace:pickDirectory' ? { ok: true, path: 'D:/tmp/pick' } : { ok: true },
		);
		const { hook, onError } = setup(shell);

		await act(async () => {
			const picked = await hook.result.current.clone.pickDirectory();
			expect(picked).toBe('D:/tmp/pick');
		});
		expect(onError).not.toHaveBeenCalled();
	});
});
