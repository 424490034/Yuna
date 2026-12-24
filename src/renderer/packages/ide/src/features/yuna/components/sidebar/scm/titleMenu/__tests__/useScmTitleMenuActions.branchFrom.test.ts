/**
 * SCM 标题「从…创建分支」回归测试：起点选择器提交后命名弹窗确认必须携带起点建分支。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { createTranslate } from '../../../../../../../../../agent-chat/src/i18n';
import { useScmTitleMenuActions } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/titleMenu/useScmTitleMenuActions';
import type { ScmTitleShell } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/titleMenu/titleMenuData';

const t = createTranslate('zh-CN');

/** shell 桩：本地分支/远端分支/标签/储藏清单与 createBranch 调用记录 */
function makeShell(): { shell: ScmTitleShell; invoke: jest.Mock } {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'git:listRemoteBranches') {
			return { ok: true, branches: [{ name: 'origin/main', remote: 'origin', hash: 'r-hash' }] };
		}
		if (channel === 'git:listRemotes') {
			return { ok: true, remotes: [{ name: 'origin' }] };
		}
		if (channel === 'git:listBranchesDetailed') {
			return { ok: true, branches: [{ name: 'master', current: true, hash: 'h-master' }] };
		}
		if (channel === 'git:listTags') {
			return { ok: true, tags: [{ name: 'v1.0', hash: 'tag-hash-123' }] };
		}
		if (channel === 'git:stashList') {
			return { ok: true, items: [] };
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

describe('branchFrom 双弹窗链', () => {
	it('起点选择器提交后进入命名弹窗，命名确认携带起点哈希建分支', async () => {
		const { shell, invoke } = makeShell();
		const { hook, onRefresh } = setup(shell);

		// 打开从…创建分支选择器
		await act(async () => {
			hook.result.current.openPicker('branchFrom');
		});
		// 等待候选加载完成
		await waitFor(() => {
			expect(hook.result.current.picker?.options.length).toBeGreaterThan(0);
		});

		// 模拟选择器选中标签起点并确认（submitPicker 携带提交哈希）
		await act(async () => {
			hook.result.current.submitPicker('tag-hash-123');
		});

		// 命名弹窗打开（branchFromPoint 已暂存起点）
		await waitFor(() => {
			expect(hook.result.current.branchFromPoint).toBe('tag-hash-123');
		});

		// 命名弹窗确认
		await act(async () => {
			hook.result.current.submitBranchName('feat-from-tag');
		});

		// createBranch 携带起点哈希调用
		await waitFor(() => {
			expect(invoke).toHaveBeenCalledWith('git:createBranch', 'feat-from-tag', 'main', 'tag-hash-123');
		});
		// 成功后弹窗关闭
		await waitFor(() => {
			expect(hook.result.current.branchFromPoint).toBeNull();
		});
		expect(onRefresh).toHaveBeenCalledWith('main');
	});
});
