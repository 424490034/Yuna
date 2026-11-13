/**
 * Repositories 分节确认弹窗 — 删除分支/标签/储藏/工作树的二次确认状态。
 */

import { useCallback, useState } from 'react';
import { useI18n } from '../../../../i18n';
import type { ScmRepoConfirm } from './scmRepoActionTypes';

/** 确认 hook 入参 */
export interface UseScmRepoConfirmsOptions {
	/** 执行仓库写操作 */
	runAction(rootKey: string, channel: string, args: unknown[]): Promise<boolean>;
}

/** 确认 hook 结果 */
export interface ScmRepoConfirmsState {
	/** 待确认操作 */
	confirm: ScmRepoConfirm | null;
	/** 确认执行中 */
	confirmBusy: boolean;
	/** 请求删除分支 */
	requestDeleteBranch(rootKey: string, name: string): void;
	/** 请求删除标签 */
	requestDeleteTag(rootKey: string, name: string): void;
	/** 请求删除储藏 */
	requestStashDrop(rootKey: string, index: number): void;
	/** 请求删除工作树 */
	requestDeleteWorktree(rootKey: string, path: string): void;
	/** 确认执行 */
	confirmOk(): void;
	/** 取消确认 */
	cancelConfirm(): void;
}

/** Repositories 分节确认 hook */
export function useScmRepoConfirms({ runAction }: UseScmRepoConfirmsOptions): ScmRepoConfirmsState {
	const { t } = useI18n();
	// 待确认操作
	const [confirm, setConfirm] = useState<ScmRepoConfirm | null>(null);
	// 确认执行中
	const [confirmBusy, setConfirmBusy] = useState(false);

	/** 请求删除分支 */
	const requestDeleteBranch = useCallback(
		(rootKey: string, name: string) => {
			setConfirm({
				title: t('scm.deleteBranch'),
				body: t('scm.deleteBranchConfirmBody', { name }),
				run: () => runAction(rootKey, 'git:deleteBranch', [name, false, rootKey]).then(() => undefined),
			});
		},
		[t, runAction],
	);

	/** 请求删除标签 */
	const requestDeleteTag = useCallback(
		(rootKey: string, name: string) => {
			setConfirm({
				title: t('scm.deleteTag'),
				body: t('scm.deleteTagConfirmBody', { name }),
				run: () => runAction(rootKey, 'git:deleteTag', [{ name }, rootKey]).then(() => undefined),
			});
		},
		[t, runAction],
	);

	/** 请求删除储藏 */
	const requestStashDrop = useCallback(
		(rootKey: string, index: number) => {
			setConfirm({
				title: t('scm.stashDropConfirmTitle'),
				body: t('scm.stashDropConfirmBody', { message: `stash@{${index}}` }),
				run: () => runAction(rootKey, 'git:stashDrop', [index, rootKey]).then(() => undefined),
			});
		},
		[t, runAction],
	);

	/** 请求删除工作树 */
	const requestDeleteWorktree = useCallback(
		(rootKey: string, path: string) => {
			setConfirm({
				title: t('scm.deleteWorktree'),
				body: t('scm.deleteWorktreeConfirmBody', { path }),
				run: () => runAction(rootKey, 'git:worktreeRemove', [{ path }, rootKey]).then(() => undefined),
			});
		},
		[t, runAction],
	);

	/** 确认执行 */
	const confirmOk = useCallback(() => {
		if (!confirm) {
			return;
		}
		setConfirmBusy(true);
		void confirm
			.run()
			.then(() => setConfirm(null))
			.finally(() => setConfirmBusy(false));
	}, [confirm]);

	return {
		confirm,
		confirmBusy,
		requestDeleteBranch,
		requestDeleteTag,
		requestStashDrop,
		requestDeleteWorktree,
		confirmOk,
		cancelConfirm: () => setConfirm(null),
	};
}
