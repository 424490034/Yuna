/**
 * SCM 标题动作菜单入口：统一执行、直接命令与菜单项组装。
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { TFunction } from '../../../../i18n';
import type { ScmMenuItem } from '../../ScmContextMenu';
import { buildScmActionMenuItems, type ScmChangesCommand, type ScmCommitCommand } from './scmActionMenu';
import type { ScmTitleShell } from './titleMenuData';
import type { ScmActionResult, ScmTitleReferenceRootOption } from './titleMenuTypes';
import { useScmClone, type ScmCloneResult } from './clone/useScmClone';
import { useScmTitleMenuDialogs, type ScmTitleMenuDialogsResult } from './useScmTitleMenuDialogs';
import { useScmTitleMenuPicker, type ScmTitleMenuPickerResult } from './useScmTitleMenuPicker';
import { useScmTitleMenuStash, type ScmTitleMenuStashResult } from './useScmTitleMenuStash';

/** 网络动作集合 */
export interface ScmTitleNetworkHandlers {
	/** 同步更改 */
	onSync(): void;
	/** 拉取 */
	onPull(): void;
	/** 推送 */
	onPush(): void;
	/** 抓取 */
	onFetch(): void;
}

/** hook 入参 */
export interface UseScmTitleMenuActionsParams {
	/** shell 调用入口 */
	shell: ScmTitleShell | undefined;
	/** 翻译函数 */
	t: TFunction;
	/** 目标仓库根 */
	rootKey: string;
	/** 视图与排序子菜单项 */
	viewMenuItems: ScmMenuItem[];
	/** 是否允许跳过校验提交 */
	allowNoVerifyCommit: boolean;
	/** 网络动作 */
	network: ScmTitleNetworkHandlers;
	/** 提交动作派发 */
	onCommitCommand(command: ScmCommitCommand): void;
	/** 更改动作派发 */
	onChangesCommand(command: ScmChangesCommand): void;
	/** 显示 Git 输出 */
	onShowGitOutput(): void;
	/** 发布分支 */
	onPublishBranch(): void;
	/** 打开分支列表（头部检出） */
	onOpenBranchList(): void;
	/** 创建分支 */
	onCreateBranch(): void;
	/** 查看储藏列表 */
	onViewStashes(): void;
	/** 刷新仓库状态 */
	onRefresh(rootKey: string): void;
	/** 错误提示 */
	onError(message: string): void;
	/** 是否展示工作树分组 */
	showWorktrees?: boolean;
	/** 参考根清单（关闭存储库选择器数据源；缺省视为无参考根） */
	referenceRoots?: ScmTitleReferenceRootOption[];
}

/** hook 返回值 */
export type ScmTitleMenuActionsResult = ScmTitleMenuDialogsResult &
	ScmTitleMenuPickerResult &
	ScmTitleMenuStashResult & {
		/** 克隆弹窗状态与动作 */
		clone: ScmCloneResult;
		/** 菜单项 */
		menuItems: ScmMenuItem[];
		/** 进行中 */
		busy: boolean;
	};

/** SCM 标题动作菜单 hook */
export function useScmTitleMenuActions(params: UseScmTitleMenuActionsParams): ScmTitleMenuActionsResult {
	const {
		shell,
		t,
		rootKey,
		viewMenuItems,
		allowNoVerifyCommit,
		network,
		onCommitCommand,
		onChangesCommand,
		onShowGitOutput,
		onPublishBranch,
		onOpenBranchList,
		onCreateBranch,
		onViewStashes,
		onRefresh,
		onError,
		showWorktrees = true,
		referenceRoots,
	} = params;
	// 请求进行中
	const [busy, setBusy] = useState(false);
	// 进行中互斥标记（避免异步闭包读到过期 busy）
	const busyRef = useRef(false);
	// 参考根清单（关闭存储库类选择器与菜单禁用态共用；空数组兜底避免每轮新引用）
	const refs = useMemo(() => referenceRoots ?? [], [referenceRoots]);

	/** 统一执行：成功刷新与广播，失败提示 */
	const run = useCallback(
		async (task: () => Promise<ScmActionResult>): Promise<boolean> => {
			if (!shell || busyRef.current) {
				return false;
			}
			busyRef.current = true;
			setBusy(true);
			try {
				const result = await task();
				if (result?.ok !== true) {
					onError(result?.message || result?.error || t('scm.errAction'));
					return false;
				}
				if (typeof window !== 'undefined') {
					window.dispatchEvent(new CustomEvent('yuna:scm-repository-changed', { detail: { rootKey } }));
				}
				onRefresh(rootKey);
				return true;
			} catch (error) {
				onError(error instanceof Error ? error.message : t('scm.errAction'));
				return false;
			} finally {
				busyRef.current = false;
				setBusy(false);
			}
		},
		[shell, onError, onRefresh, rootKey, t],
	);

	// 表单弹窗
	const dialogs = useScmTitleMenuDialogs({ shell, t, rootKey, run });
	// 选择器弹窗（关闭存储库类选择器需要参考根清单）
	const picker = useScmTitleMenuPicker({
		shell,
		t,
		rootKey,
		run,
		onError,
		requestConfirm: dialogs.requestConfirm,
		startRename: dialogs.startRename,
		// 从起点创建分支命名入口（选择器选定起点后进入命名弹窗）
		startBranchName: dialogs.startBranchName,
		referenceRoots: refs,
	});
	// 储藏弹窗（标题菜单三条储藏变体共用）
	const stash = useScmTitleMenuStash({ shell, rootKey, run });
	// 克隆弹窗（仓库地址 + 目标目录选择 + git:clone 执行）
	const clone = useScmClone({ shell, rootKey, t, run, onError });
	// 打开储藏弹窗（菜单项与依赖复用同一引用）
	const openStash = stash.openStash;
	// 打开选择器（菜单项与依赖复用同一引用）
	const openPicker = picker.openPicker;
	// 拉取（变基）/同步（变基）选择器入口
	const openRebasePicker = picker.openRebasePicker;
	// 强制推送两步选择器入口
	const openForcePicker = picker.openForcePicker;
	// 危险确认入队（确认弹窗状态复用同一引用）
	const requestConfirm = dialogs.requestConfirm;

	/** 应用最新储藏 */
	const applyLatestStash = useCallback(() => {
		if (!shell) {
			return;
		}
		void run(() => shell.invoke('git:stashApply', { index: 0 }, rootKey) as Promise<ScmActionResult>);
	}, [shell, run, rootKey]);

	/** 弹出最新储藏（先确认） */
	const popLatestStash = useCallback(() => {
		if (!shell) {
			return;
		}
		requestConfirm(t('scm.stashPopConfirmTitle'), t('scm.stashPopConfirmBody'), () =>
			run(() => shell.invoke('git:stashPop', 0, rootKey) as Promise<ScmActionResult>),
		);
	}, [shell, run, rootKey, requestConfirm, t]);

	/** 清空所有储藏：为 0 时直接提示，否则确认后清空 */
	const clearAllStashes = useCallback(() => {
		if (!shell) {
			return;
		}
		void (async () => {
			try {
				const raw = (await shell.invoke('git:stashList', rootKey)) as { items?: unknown[] } | null;
				const count = raw?.items?.length ?? 0;
				if (count === 0) {
					onError(t('scm.stashDropAllEmpty'));
					return;
				}
				requestConfirm(
					t('scm.stashDropAllConfirmTitle'),
					t('scm.stashDropAllConfirmBody', { count }),
					() => run(() => shell.invoke('git:stashDropAll', rootKey) as Promise<ScmActionResult>),
				);
			} catch {
				onError(t('scm.errAction'));
			}
		})();
	}, [shell, rootKey, onError, t, requestConfirm, run]);

	/** 推送全部标签 */
	const pushTags = useCallback(() => {
		if (!shell) {
			return;
		}
		void run(() => shell.invoke('git:pushTags', {}, rootKey) as Promise<ScmActionResult>);
	}, [shell, run, rootKey]);

	/** 打开关闭存储库选择器（列出全部参考根） */
	const openCloseRepository = useCallback(() => {
		openPicker('closeRepository');
	}, [openPicker]);

	/** 打开关闭其他存储库选择器（选定保留根后关闭其余） */
	const openCloseOtherRepositories = useCallback(() => {
		openPicker('closeOtherRepositories');
	}, [openPicker]);

	/** 菜单项 */
	const menuItems = useMemo(
		() =>
			buildScmActionMenuItems({
				t,
				viewMenuItems,
				allowNoVerifyCommit,
				onCommitCommand,
				onChangesCommand,
				showWorktrees,
				referenceRootCount: refs.length,
				handlers: {
					onSync: network.onSync,
					// 同步（变基）：变基拉取成功后接续推送当前分支
					onSyncRebase: () => openRebasePicker(true),
					onPullFrom: () => openPicker('pullFrom'),
					onPull: network.onPull,
					// 拉取（变基）：确认后按 rebase 标志拉取
					onPullRebase: () => openRebasePicker(false),
					onPush: network.onPush,
					onPushTo: () => openPicker('pushTo'),
					// 强制推送：两步选择远端与分支后按 --force-with-lease 推送
					onForcePush: openForcePicker,
					onClone: clone.openClone,
					onFetch: network.onFetch,
					onMerge: () => openPicker('merge'),
					onRebase: () => openPicker('rebase'),
					onCheckout: onOpenBranchList,
					onCheckoutBranch: () => openPicker('checkout'),
					// 检出（分离 HEAD）：选定引用按提交哈希分离检出
					onCheckoutDetached: () => openPicker('checkoutDetached'),
					onCreateBranch,
					// 从…创建分支：先选起点引用再命名建分支
					onCreateBranchFrom: () => openPicker('branchFrom'),
					onRenameBranch: () => openPicker('rename'),
					onDeleteBranch: () => openPicker('deleteBranch'),
					onDeleteRemoteBranch: () => openPicker('deleteRemoteBranch'),
					onPublishBranch,
					onAddRemote: dialogs.openAddRemote,
					onRemoveRemote: () => openPicker('removeRemote'),
					onCreateTag: dialogs.openCreateTag,
					onPushTags: pushTags,
					onDeleteTag: () => openPicker('deleteTag'),
					onDeleteRemoteTag: () => openPicker('deleteRemoteTag'),
					onStashChanges: () => openStash('changes'),
					onStashIncludeUntracked: () => openStash('includeUntracked'),
					onStashStaged: () => openStash('staged'),
					onViewStashes,
					onApplyLatestStash: applyLatestStash,
					onPopLatestStash: popLatestStash,
					// 清空所有储藏：确认后 git stash clear
					onClearAllStashes: clearAllStashes,
					onCreateWorktree: dialogs.openCreateWorktree,
					onOpenWorktree: () => openPicker('openWorktree'),
					onDeleteWorktree: () => openPicker('deleteWorktree'),
					onCloseRepository: openCloseRepository,
					onCloseOtherRepositories: openCloseOtherRepositories,
					onShowGitOutput,
				},
			}),
		[
			t,
			viewMenuItems,
			allowNoVerifyCommit,
			onCommitCommand,
			onChangesCommand,
			showWorktrees,
			refs,
			network,
			openPicker,
			openRebasePicker,
			openForcePicker,
			onOpenBranchList,
			onCreateBranch,
			clearAllStashes,
			onPublishBranch,
			dialogs.openAddRemote,
			dialogs.openCreateTag,
			dialogs.openCreateWorktree,
			pushTags,
			openStash,
			onViewStashes,
			applyLatestStash,
			popLatestStash,
			clone.openClone,
			openCloseRepository,
			openCloseOtherRepositories,
			onShowGitOutput,
		],
	);

	return { ...dialogs, ...picker, ...stash, clone, menuItems, busy };
}
