/**
 * 远端分支动作 — 跟踪检出、后端 RPC 派发与删除远端分支确认。
 */

import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../../../i18n';
import type { ScmArtifactItem, ScmRepositoriesByRoot } from '../repositories/types';
import type { ScmRepoConfirm } from './scmRepoActionTypes';

/** 远端引用扩展动作 */
export interface ScmRemoteRefExtras {
	/** 检出远端引用并复用或创建本地跟踪分支 */
	onCheckoutRemoteBranch(rootKey: string, ref: string): void;
	/** 请求删除远端分支（先挂起确认） */
	onDeleteRemoteBranch(rootKey: string, remote: string, branch: string): void;
}

/** 远端引用动作入参 */
export interface UseScmRemoteRefActionsOptions {
	/** 每个仓库的工件分组 */
	byRoot: ScmRepositoriesByRoot;
	/** 执行仓库写操作 */
	runAction(rootKey: string, channel: string, args: unknown[]): Promise<boolean>;
}

/** 远端引用动作结果 */
export interface ScmRemoteRefActionsState {
	/** 远端引用扩展动作 */
	remoteActions: ScmRemoteRefExtras;
	/** 删除远端分支待确认操作 */
	remoteConfirm: ScmRepoConfirm | null;
	/** 删除远端分支确认执行中 */
	remoteConfirmBusy: boolean;
	/** 确认删除远端分支 */
	confirmRemote(): void;
	/** 取消删除远端分支 */
	cancelRemoteConfirm(): void;
}

/** 拆分远端引用（首段为远端名，其余为分支名） */
function splitRemoteRef(ref: string): { remote: string; branch: string } {
	const index = ref.indexOf('/');
	if (index <= 0) {
		return { remote: '', branch: '' };
	}
	return { remote: ref.slice(0, index), branch: ref.slice(index + 1) };
}

/** 读取本地分支条目 */
function readLocalBranches(byRoot: ScmRepositoriesByRoot, rootKey: string): readonly ScmArtifactItem[] {
	return byRoot[rootKey]?.find((group) => group.id === 'branches')?.items ?? [];
}

/** 远端分支动作 hook */
export function useScmRemoteRefActions({
	byRoot,
	runAction,
}: UseScmRemoteRefActionsOptions): ScmRemoteRefActionsState {
	const { t } = useI18n();
	// 删除远端分支待确认操作
	const [remoteConfirm, setRemoteConfirm] = useState<ScmRepoConfirm | null>(null);
	// 删除远端分支确认执行中
	const [remoteConfirmBusy, setRemoteConfirmBusy] = useState(false);

	/** 检出远端引用：本地已有同名分支则切换，否则从远端引用新建跟踪分支 */
	const onCheckoutRemoteBranch = useCallback(
		(rootKey: string, ref: string) => {
			const { branch } = splitRemoteRef(ref);
			if (!branch) {
				return;
			}
			const exists = readLocalBranches(byRoot, rootKey).some(
				(item) => (item.ref ?? item.label) === branch,
			);
			if (exists) {
				void runAction(rootKey, 'git:checkoutBranch', [branch, rootKey]);
				return;
			}
			void runAction(rootKey, 'git:createBranch', [branch, rootKey, ref]);
		},
		[byRoot, runAction],
	);

	/** 请求删除远端分支：先挂起确认，确认后执行 push --delete */
	const onDeleteRemoteBranch = useCallback(
		(rootKey: string, remote: string, branch: string) => {
			if (!remote || !branch) {
				return;
			}
			setRemoteConfirm({
				title: t('scm.action.deleteRemoteBranch'),
				body: t('scm.deleteRemoteBranchConfirmBody', { name: `${remote}/${branch}` }),
				run: () =>
					runAction(rootKey, 'git:deleteRemoteBranch', [{ remote, branch }, rootKey]).then(
						() => undefined,
					),
			});
		},
		[runAction, t],
	);

	/** 确认执行删除远端分支 */
	const confirmRemote = useCallback(() => {
		if (!remoteConfirm) {
			return;
		}
		setRemoteConfirmBusy(true);
		void remoteConfirm
			.run()
			.then(() => setRemoteConfirm(null))
			.finally(() => setRemoteConfirmBusy(false));
	}, [remoteConfirm]);

	// 远端引用动作集合
	const remoteActions = useMemo<ScmRemoteRefExtras>(
		() => ({ onCheckoutRemoteBranch, onDeleteRemoteBranch }),
		[onCheckoutRemoteBranch, onDeleteRemoteBranch],
	);

	return {
		remoteActions,
		remoteConfirm,
		remoteConfirmBusy,
		confirmRemote,
		cancelRemoteConfirm: () => setRemoteConfirm(null),
	};
}
