/**
 * useScmRepositoriesActions 测试：分支合并/变基/重命名 RPC 路由与根标识。
 */

import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../i18n';
import type { ScmRepositoriesActions } from '../../repositories/types';
import type { GraphShell } from '../../graph/types';
import { useScmRepositoriesActions } from '../useScmRepositoriesActions';

/** 引用操作扩展动作 */
interface RefOpsActions extends ScmRepositoriesActions {
	/** 检出远端引用并建立本地跟踪分支 */
	onCheckoutRemoteBranch(rootKey: string, ref: string): void;
	/** 删除远端分支 */
	onDeleteRemoteBranch(rootKey: string, remote: string, branch: string): void;
	/** 合并分支到当前分支 */
	onMergeBranch(rootKey: string, ref: string): void;
	/** 当前分支变基到指定引用 */
	onRebaseBranch(rootKey: string, ref: string): void;
	/** 重命名本地分支 */
	onRenameBranch(rootKey: string, oldName: string): void;
}

/** 语言 Provider 包装 */
function wrapper({ children }: { children: ReactNode }) {
	return <I18nProvider>{children}</I18nProvider>;
}

/** 构造按通道返回工件数据的 shell 桩 */
function makeShell(branchNames: readonly string[] = []) {
	return jest.fn(async (channel: string) => {
		if (channel === 'git:listBranchesDetailed') {
			return {
				ok: true,
				branches: branchNames.map((name) => ({ name, hash: 'abc123', date: '', current: false })),
			};
		}
		return { ok: true };
	});
}

/** 渲染远端分支动作 hook */
function renderRemoteActions(invoke: jest.Mock, expanded = false) {
	const onRefreshStatus = jest.fn();
	const onActionError = jest.fn();
	const repoInputs = [{ rootKey: 'main', name: 'main' }];
	const shell = { invoke } as unknown as GraphShell;
	const hook = renderHook(
		() =>
			useScmRepositoriesActions({
				shell,
				repoInputs,
				expanded,
				refreshSignal: 0,
				onRefreshStatus,
				onActionError,
			}),
		{ wrapper },
	);
	return { ...hook, onRefreshStatus };
}

describe('useScmRepositoriesActions 分支操作', () => {
	it('合并与变基按引用参数调用对应 RPC 并刷新状态', async () => {
		const invoke = jest.fn(async () => ({ ok: true }));
		const onRefreshStatus = jest.fn();
		const { result } = renderHook(
			() =>
				useScmRepositoriesActions({
					shell: { invoke } as unknown as GraphShell,
					repoInputs: [{ rootKey: 'main', name: 'main' }],
					expanded: false,
					refreshSignal: 0,
					onRefreshStatus,
					onActionError: jest.fn(),
				}),
			{ wrapper },
		);
		const actions = result.current.actions as unknown as RefOpsActions;

		act(() => {
			actions.onMergeBranch('main', 'dev');
		});
		await waitFor(() => {
			expect(invoke).toHaveBeenCalledWith('git:merge', { ref: 'dev' }, 'main');
		});

		act(() => {
			actions.onRebaseBranch('main', 'dev');
		});
		await waitFor(() => {
			expect(invoke).toHaveBeenCalledWith('git:rebase', { ref: 'dev' }, 'main');
		});
		expect(onRefreshStatus).toHaveBeenCalledWith('main');
	});

	it('重命名打开弹窗，提交调用 RPC 并刷新后关闭，取消不发起 RPC', async () => {
		const invoke = jest.fn(async () => ({ ok: true }));
		const onRefreshStatus = jest.fn();
		const { result } = renderHook(
			() =>
				useScmRepositoriesActions({
					shell: { invoke } as unknown as GraphShell,
					repoInputs: [{ rootKey: 'main', name: 'main' }],
					expanded: false,
					refreshSignal: 0,
					onRefreshStatus,
					onActionError: jest.fn(),
				}),
			{ wrapper },
		);
		const actions = result.current.actions as unknown as RefOpsActions;

		// 打开重命名弹窗并记录目标
		act(() => {
			actions.onRenameBranch('main', 'dev');
		});
		expect(result.current.renameTarget).toEqual({ rootKey: 'main', oldName: 'dev' });

		// 取消不发起任何 RPC
		act(() => {
			result.current.cancelRename();
		});
		expect(result.current.renameTarget).toBeNull();
		expect(invoke).not.toHaveBeenCalled();

		// 重新打开后提交，调用重命名 RPC 并在成功后关闭
		act(() => {
			actions.onRenameBranch('main', 'dev');
		});
		act(() => {
			result.current.submitRename('dev2');
		});
		await waitFor(() => {
			expect(invoke).toHaveBeenCalledWith('git:renameBranch', 'dev', 'dev2', 'main');
		});
		await waitFor(() => {
			expect(result.current.renameTarget).toBeNull();
		});
		expect(onRefreshStatus).toHaveBeenCalledWith('main');
	});

	it('重命名失败时保持弹窗开启', async () => {
		const invoke = jest.fn(async () => ({ ok: false, error: 'conflict' }));
		const onActionError = jest.fn();
		const { result } = renderHook(
			() =>
				useScmRepositoriesActions({
					shell: { invoke } as unknown as GraphShell,
					repoInputs: [{ rootKey: 'main', name: 'main' }],
					expanded: false,
					refreshSignal: 0,
					onRefreshStatus: jest.fn(),
					onActionError,
				}),
			{ wrapper },
		);
		const actions = result.current.actions as unknown as RefOpsActions;

		act(() => {
			actions.onRenameBranch('main', 'dev');
		});
		act(() => {
			result.current.submitRename('dev2');
		});
		await waitFor(() => {
			expect(onActionError).toHaveBeenCalled();
		});
		expect(result.current.renameTarget).toEqual({ rootKey: 'main', oldName: 'dev' });
	});
});

describe('useScmRepositoriesActions 远端分支', () => {
	it('无同名本地分支时从远端引用新建跟踪分支', async () => {
		const invoke = makeShell();
		const { result } = renderRemoteActions(invoke);
		const actions = result.current.actions as unknown as RefOpsActions;

		act(() => {
			actions.onCheckoutRemoteBranch('main', 'origin/feature/x');
		});
		await waitFor(() => {
			expect(invoke).toHaveBeenCalledWith(
				'git:createBranch',
				'feature/x',
				'main',
				'origin/feature/x',
			);
		});
	});

	it('存在同名本地分支时直接切换检出', async () => {
		const invoke = makeShell(['feature/x']);
		const { result } = renderRemoteActions(invoke, true);

		await waitFor(() => {
			const group = result.current.byRoot.main?.find((item) => item.id === 'branches');
			expect(group?.items.map((item) => item.label)).toEqual(['feature/x']);
		});
		const actions = result.current.actions as unknown as RefOpsActions;
		act(() => {
			actions.onCheckoutRemoteBranch('main', 'origin/feature/x');
		});
		await waitFor(() => {
			expect(invoke).toHaveBeenCalledWith('git:checkoutBranch', 'feature/x', 'main');
		});
	});

	it('删除远端分支先挂起确认，确认后调用 RPC 并刷新状态', async () => {
		const invoke = makeShell();
		const { result, onRefreshStatus } = renderRemoteActions(invoke);
		const actions = result.current.actions as unknown as RefOpsActions;

		act(() => {
			actions.onDeleteRemoteBranch('main', 'origin', 'feature/x');
		});
		expect(result.current.confirm?.body).toContain('origin/feature/x');

		act(() => {
			result.current.confirmOk();
		});
		await waitFor(() => {
			expect(invoke).toHaveBeenCalledWith(
				'git:deleteRemoteBranch',
				{ remote: 'origin', branch: 'feature/x' },
				'main',
			);
		});
		await waitFor(() => {
			expect(result.current.confirm).toBeNull();
		});
		expect(onRefreshStatus).toHaveBeenCalledWith('main');
	});

	it('取消删除远端分支不发起 RPC', () => {
		const invoke = makeShell();
		const { result } = renderRemoteActions(invoke);
		const actions = result.current.actions as unknown as RefOpsActions;

		act(() => {
			actions.onDeleteRemoteBranch('main', 'origin', 'feature/x');
		});
		act(() => {
			result.current.cancelConfirm();
		});

		expect(result.current.confirm).toBeNull();
		expect(invoke).not.toHaveBeenCalledWith('git:deleteRemoteBranch', expect.anything());
	});
});
