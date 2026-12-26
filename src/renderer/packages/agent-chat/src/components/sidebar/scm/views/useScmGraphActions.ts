/**
 * Graph 分节动作接线 — 提交级写操作、复制、比较与分支/标签弹窗状态。
 */

import { useCallback, useState } from 'react';
import { useI18n } from '../../../../i18n';
import type { GraphCommit } from '../../../../types/scmGraph';
import type { GraphShell } from '../graph/types';
import type { ScmRefCompareTarget } from './ScmRefCompareModal';

/** git 操作响应（宽松形状，仅取错误字段） */
type GitActionResult = { ok?: boolean; error?: string; detail?: string };

/** 动作接线入参 */
export interface UseScmGraphActionsOptions {
	/** shell 调用入口 */
	shell: GraphShell | undefined;
	/** 当前画布仓库根 */
	rootKey: string;
	/** 刷新 Git 状态 */
	refreshGit(): void | Promise<void>;
	/** 错误提示 */
	onActionError(message: string): void;
	/** 轻提示 */
	onActionInfo(message: string): void;
	/** 打开提交内文件差异 */
	onOpenCommitFile(rel: string, hash: string, rootKey: string): void;
	/** 打开提交级多文件差异（缺省回落到首个文件） */
	onOpenCommitDiff?(hash: string, rootKey: string): void;
}

/** Graph 视图回调集合 */
export interface ScmGraphActionHandlers {
	/** 签出提交（分离 HEAD） */
	onCheckoutCommit(hash: string): void;
	/** 从提交创建分支 */
	onCreateBranch(hash: string): void;
	/** 从提交创建标签 */
	onCreateTag(hash: string): void;
	/** 拣选提交 */
	onCherryPick(hash: string): void;
	/** 还原提交 */
	onRevert(hash: string): void;
	/** 复制文本 */
	onCopy(text: string): void;
	/** 比较两个引用 */
	onCompare(base: string, target: string): void;
	/** 打开提交变更 */
	onOpenChanges(commit: GraphCommit, rels: string[]): void;
	/** 打开提交内单个文件差异 */
	onOpenFileChange(hash: string, rel: string): void;
	/** 抓取全部远端 */
	onFetchAll(): void;
	/** 刷新回调 */
	onRefresh(): void;
	/** 错误提示 */
	onError(message: string): void;
}

/** 动作接线结果 */
export interface ScmGraphActionsState {
	/** 写操作进行中 */
	busy: boolean;
	/** 从提交创建分支的目标 hash */
	branchTarget: string | null;
	/** 从提交创建标签的目标 hash */
	tagTarget: string | null;
	/** 引用比较目标 */
	compareTarget: ScmRefCompareTarget | null;
	/** Graph 视图回调集合 */
	handlers: ScmGraphActionHandlers;
	/** 取消新建分支 */
	cancelBranch(): void;
	/** 取消新建标签 */
	cancelTag(): void;
	/** 关闭比较 */
	closeCompare(): void;
	/** 提交新建分支草稿 */
	submitBranch(payload: { name: string; message: string }): void;
	/** 提交新建标签草稿 */
	submitTag(payload: { name: string; message: string }): void;
}

/** Graph 分节动作 hook */
export function useScmGraphActions({
	shell,
	rootKey,
	refreshGit,
	onActionError,
	onActionInfo,
	onOpenCommitFile,
	onOpenCommitDiff,
}: UseScmGraphActionsOptions): ScmGraphActionsState {
	const { t } = useI18n();
	// 写操作进行中
	const [busy, setBusy] = useState(false);
	// 从提交创建分支的目标 hash
	const [branchTarget, setBranchTarget] = useState<string | null>(null);
	// 从提交创建标签的目标 hash
	const [tagTarget, setTagTarget] = useState<string | null>(null);
	// 引用比较目标
	const [compareTarget, setCompareTarget] = useState<ScmRefCompareTarget | null>(null);

	/** 执行 git 写操作并刷新状态（冲突统一提示） */
	const runAction = useCallback(
		async (channel: string, args: unknown[]): Promise<boolean> => {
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
				await refreshGit();
				return true;
			} catch {
				onActionError(t('scm.errAction'));
				return false;
			} finally {
				setBusy(false);
			}
		},
		[shell, t, onActionError, refreshGit],
	);

	/** 复制提交 ID / 提交消息 */
	const copyText = useCallback(
		async (text: string) => {
			if (!shell) {
				return;
			}
			try {
				const result = (await shell.invoke('clipboard:writeText', text)) as
					| { ok?: boolean; error?: string }
					| undefined;
				// info 剪贴板不可用时不能谎报已复制
				if (result?.ok === false) {
					onActionError(result.error || t('scm.errAction'));
					return;
				}
				onActionInfo(/^[0-9a-f]{7,40}$/i.test(text) ? t('scm.copiedId') : t('scm.copiedMessage'));
			} catch {
				onActionError(t('scm.errAction'));
			}
		},
		[shell, t, onActionInfo, onActionError],
	);

	/** 打开提交变更（优先提交级多文件差异，缺省回落到首个文件） */
	const openChanges = useCallback(
		async (commit: GraphCommit, rels: string[]) => {
			if (onOpenCommitDiff) {
				onOpenCommitDiff(commit.hash, rootKey);
				return;
			}
			const first = rels[0];
			if (first) {
				onOpenCommitFile(first, commit.hash, rootKey);
				return;
			}
			if (!shell) {
				return;
			}
			try {
				const r = (await shell.invoke('git:showCommit', commit.hash, rootKey)) as {
					ok?: boolean;
					files?: Array<{ rel?: string }>;
				};
				const rel = r?.files?.find((file) => Boolean(file.rel))?.rel;
				if (rel) {
					onOpenCommitFile(rel, commit.hash, rootKey);
				}
			} catch {
				onActionError(t('scm.errAction'));
			}
		},
		[shell, rootKey, onOpenCommitFile, onOpenCommitDiff, onActionError, t],
	);

	// Graph 视图回调集合
	const handlers: ScmGraphActionHandlers = {
		onCheckoutCommit: (hash) => void runAction('git:checkoutCommit', [hash, rootKey]),
		onCreateBranch: setBranchTarget,
		onCreateTag: setTagTarget,
		onCherryPick: (hash) => void runAction('git:cherryPick', [hash, rootKey]),
		onRevert: (hash) => void runAction('git:revertCommit', [hash, rootKey]),
		onCopy: (text) => void copyText(text),
		onCompare: (base, target) => setCompareTarget({ base, target, rootKey }),
		onOpenChanges: (commit, rels) => void openChanges(commit, rels),
		onOpenFileChange: (hash, rel) => onOpenCommitFile(rel, hash, rootKey),
		onFetchAll: () => void runAction('git:fetch', [rootKey]),
		onRefresh: () => void refreshGit(),
		onError: onActionError,
	};

	/** 提交新建分支草稿 */
	const submitBranch = useCallback(
		({ name }: { name: string; message: string }) => {
			if (!branchTarget) {
				return;
			}
			void runAction('git:createBranch', [name, rootKey, branchTarget]).then((ok) => {
				if (ok) {
					setBranchTarget(null);
				}
			});
		},
		[branchTarget, runAction, rootKey],
	);

	/** 提交新建标签草稿 */
	const submitTag = useCallback(
		({ name, message }: { name: string; message: string }) => {
			if (!tagTarget) {
				return;
			}
			void runAction('git:createTag', [{ name, message, ref: tagTarget }, rootKey]).then((ok) => {
				if (ok) {
					setTagTarget(null);
				}
			});
		},
		[tagTarget, runAction, rootKey],
	);

	return {
		busy,
		branchTarget,
		tagTarget,
		compareTarget,
		handlers,
		cancelBranch: () => setBranchTarget(null),
		cancelTag: () => setTagTarget(null),
		closeCompare: () => setCompareTarget(null),
		submitBranch,
		submitTag,
	};
}
