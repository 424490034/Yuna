/**
 * Repositories 分节动作接线 — 工件数据加载、引用/储藏/工作树操作与确认弹窗状态。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../../../i18n';
import { useScmRepositoriesData } from '../repositories/useScmRepositoriesData';
import type { ScmRepositoriesActions } from '../repositories/types';
import type { ScmRefCompareTarget } from './ScmRefCompareModal';
import { useScmStashView } from '../hooks/useScmStashView';
import type {
	GitActionResult,
	ScmBranchFromTarget,
	ScmRenameBranchTarget,
	ScmRepositoriesActionsState,
	UseScmRepositoriesActionsOptions,
} from './scmRepoActionTypes';
import { useScmRepoConfirms } from './useScmRepoConfirms';
import { useScmRemoteRefActions, type ScmRemoteRefExtras } from './useScmRemoteRefActions';

/** 引用操作扩展动作（合并/变基/远端引用） */
interface ScmRepositoriesActionsExtended extends ScmRepositoriesActions, ScmRemoteRefExtras {
	/** 合并分支到当前分支 */
	onMergeBranch(rootKey: string, ref: string): void;
	/** 当前分支变基到指定引用 */
	onRebaseBranch(rootKey: string, ref: string): void;
	/** 查看储藏差异内容 */
	onStashView(rootKey: string, index: number, message: string): void;
}

/** Repositories 分节动作 hook */
export function useScmRepositoriesActions({
	shell,
	repoInputs,
	expanded,
	refreshSignal,
	onRefreshStatus,
	onActionError,
}: UseScmRepositoriesActionsOptions): ScmRepositoriesActionsState {
	const { t } = useI18n();
	// 操作进行中
	const [busy, setBusy] = useState(false);
	// 引用比较目标
	const [compareTarget, setCompareTarget] = useState<ScmRefCompareTarget | null>(null);
	// 新建分支目标
	const [branchFrom, setBranchFrom] = useState<ScmBranchFromTarget | null>(null);
	// 分支重命名目标
	const [renameTarget, setRenameTarget] = useState<ScmRenameBranchTarget | null>(null);
	// 新建标签仓库根
	const [tagRootKey, setTagRootKey] = useState<string | null>(null);
	// 储藏查看仓库根（多根仓库共用单实例 hook，按需切换目标根）
	const [stashViewRootKey, setStashViewRootKey] = useState('');
	// 储藏查看根句柄（懒初始化见 handleStashView）
	const stashViewRoot = useMemo(
		() => ({ rootKey: stashViewRootKey, setRootKey: setStashViewRootKey }),
		[stashViewRootKey],
	);
	const { byRoot, loadingByRoot, errorByRoot, refresh } = useScmRepositoriesData(shell, repoInputs);

	// 展开或 Git 状态刷新后重拉工件
	useEffect(() => {
		if (expanded) {
			void refresh();
		}
	}, [expanded, refreshSignal, refresh]);

	/** 执行仓库操作并刷新工件与状态 */
	const runAction = useCallback(
		async (rootKey: string, channel: string, args: unknown[]): Promise<boolean> => {
			if (!shell) {
				return false;
			}
			setBusy(true);
			try {
				const result = (await shell.invoke(channel, ...args)) as GitActionResult;
				if (result?.ok !== true) {
					onActionError(
						result?.error === 'conflict'
							? t('scm.conflictHint')
							: result?.detail || result?.error || t('scm.errAction'),
					);
					return false;
				}
				await refresh(rootKey);
				onRefreshStatus(rootKey);
				return true;
			} catch {
				onActionError(t('scm.errAction'));
				return false;
			} finally {
				setBusy(false);
			}
		},
		[shell, t, onActionError, refresh, onRefreshStatus],
	);

	const confirms = useScmRepoConfirms({ runAction });
	// 远端分支动作（跟踪检出 + 删除远端确认）
	const remote = useScmRemoteRefActions({ byRoot, runAction });
	// 储藏内容查看（按根透传，多根共用一套弹窗状态）
	const stashView = useScmStashView({ shell, rootKey: stashViewRoot.rootKey, t });

	/** 按根打开储藏查看（rootKey 变化时先作废未完成请求） */
	const handleStashView = useCallback(
		(rootKey: string, index: number, message: string) => {
			if (rootKey !== stashViewRoot.rootKey) {
				stashViewRoot.setRootKey(rootKey);
			}
			stashView.openStash({ index, message });
		},
		[stashViewRoot, stashView],
	);

	/** 检出引用：标签/远端分支分离 HEAD，其余走本地分支切换 */
	const handleCheckout = useCallback(
		(rootKey: string, ref: string) => {
			const groups = byRoot[rootKey] ?? [];
			const detached =
				groups.find((group) => group.id === 'tags')?.items.find((item) => item.ref === ref) ??
				groups.find((group) => group.id === 'remoteBranches')?.items.find((item) => item.ref === ref);
			if (detached) {
				// info 标签与远端分支按引用名分离 HEAD（附注标签的 hash 指向 tag 对象，不能直接切出）
				void runAction(rootKey, 'git:checkoutCommit', [ref, rootKey]);
				return;
			}
			void runAction(rootKey, 'git:checkoutBranch', [ref, rootKey]);
		},
		[byRoot, runAction],
	);

	/** 打开工作树目录（文件打开失败时回退为系统定位） */
	const handleOpenWorktree = useCallback(
		(_rootKey: string, path: string) => {
			if (!shell) {
				return;
			}
			void (async () => {
				try {
					const r = (await shell.invoke('shell:openDefault', path)) as GitActionResult;
					if (r?.ok !== true) {
						await shell.invoke('shell:revealAbsolutePath', path);
					}
				} catch {
					onActionError(t('scm.errAction'));
				}
			})();
		},
		[shell, t, onActionError],
	);

	// 工件动作集合
	const actions = useMemo<ScmRepositoriesActionsExtended>(
		() => ({
			...remote.remoteActions,
			onCheckout: handleCheckout,
			onCreateBranchFrom: (rootKey, ref) => setBranchFrom({ rootKey, ref }),
			onDeleteBranch: confirms.requestDeleteBranch,
			onDeleteTag: confirms.requestDeleteTag,
			onCreateTag: (rootKey) => setTagRootKey(rootKey),
			onStashApply: (rootKey, index) => void runAction(rootKey, 'git:stashApply', [{ index }, rootKey]),
			onStashPop: (rootKey, index) => void runAction(rootKey, 'git:stashPop', [index, rootKey]),
			onStashDrop: confirms.requestStashDrop,
			onStashView: handleStashView,
			onOpenWorktree: handleOpenWorktree,
			onDeleteWorktree: confirms.requestDeleteWorktree,
			onCompare: (rootKey, ref) => setCompareTarget({ base: ref, target: 'HEAD', rootKey }),
			onMergeBranch: (rootKey, ref) => void runAction(rootKey, 'git:merge', [{ ref }, rootKey]),
			onRebaseBranch: (rootKey, ref) => void runAction(rootKey, 'git:rebase', [{ ref }, rootKey]),
			onRenameBranch: (rootKey, oldName) => setRenameTarget({ rootKey, oldName }),
		}),
		[
			handleCheckout,
			remote.remoteActions,
			confirms.requestDeleteBranch,
			confirms.requestDeleteTag,
			runAction,
			confirms.requestStashDrop,
			handleStashView,
			handleOpenWorktree,
			confirms.requestDeleteWorktree,
		],
	);

	/** 提交新建分支草稿 */
	const submitBranch = useCallback(
		({ name }: { name: string; message: string }) => {
			if (!branchFrom) {
				return;
			}
			void runAction(branchFrom.rootKey, 'git:createBranch', [
				name,
				branchFrom.rootKey,
				branchFrom.ref,
			]).then((ok) => {
				if (ok) {
					setBranchFrom(null);
				}
			});
		},
		[branchFrom, runAction],
	);

	/** 提交新建标签草稿 */
	const submitTag = useCallback(
		({ name, message }: { name: string; message: string }) => {
			if (!tagRootKey) {
				return;
			}
			void runAction(tagRootKey, 'git:createTag', [{ name, message }, tagRootKey]).then((ok) => {
				if (ok) {
					setTagRootKey(null);
				}
			});
		},
		[tagRootKey, runAction],
	);

	/** 提交重命名草稿：成功后关闭弹窗 */
	const submitRename = useCallback(
		(newName: string) => {
			if (!renameTarget) {
				return;
			}
			void runAction(renameTarget.rootKey, 'git:renameBranch', [
				renameTarget.oldName,
				newName,
				renameTarget.rootKey,
			]).then((ok) => {
				if (ok) {
					setRenameTarget(null);
				}
			});
		},
		[renameTarget, runAction],
	);

	/** 取消重命名 */
	const cancelRename = useCallback(() => setRenameTarget(null), []);

	/** 刷新全部工件与仓库状态 */
	const refreshAll = useCallback(() => {
		void refresh();
		onRefreshStatus();
	}, [refresh, onRefreshStatus]);

	/** 刷新单个仓库工件与状态 */
	const refreshRepo = useCallback(
		(rootKey: string) => {
			void refresh(rootKey);
			onRefreshStatus(rootKey);
		},
		[refresh, onRefreshStatus],
	);

	return {
		byRoot,
		loadingByRoot,
		errorByRoot,
		actions,
		busy,
		// info 储藏查看目标（null = 弹窗关闭）
		stashViewTarget: stashView.target,
		stashViewModal: stashView.modal,
		closeStashView: stashView.closeStash,
		// info 远端删除确认优先于其他工件确认
		confirmBusy: remote.remoteConfirmBusy || confirms.confirmBusy,
		confirm: remote.remoteConfirm ?? confirms.confirm,
		branchFrom,
		tagRootKey,
		renameTarget,
		compareTarget,
		cancelBranch: () => setBranchFrom(null),
		cancelTag: () => setTagRootKey(null),
		cancelRename,
		cancelConfirm: remote.remoteConfirm ? remote.cancelRemoteConfirm : confirms.cancelConfirm,
		closeCompare: () => setCompareTarget(null),
		submitBranch,
		submitTag,
		submitRename,
		confirmOk: remote.remoteConfirm ? remote.confirmRemote : confirms.confirmOk,
		refreshAll,
		refreshRepo,
	};
}
