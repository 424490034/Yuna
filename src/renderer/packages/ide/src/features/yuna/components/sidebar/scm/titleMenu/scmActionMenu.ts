/**
 * SCM 标题动作菜单构建：头部网络动作、视图排序与各分组子菜单。
 */

import type { TFunction } from '../../../../i18n';
import type { ScmMenuItem } from '../../ScmContextMenu';

/** 头部与分组动作回调 */
export interface ScmActionMenuHandlers {
	/** 同步更改 */
	onSync(): void;
	/** 同步（变基） */
	onSyncRebase(): void;
	/** 从指定远端分支拉取 */
	onPullFrom(): void;
	/** 拉取 */
	onPull(): void;
	/** 拉取（变基） */
	onPullRebase(): void;
	/** 推送 */
	onPush(): void;
	/** 推送到指定远端 */
	onPushTo(): void;
	/** 强制推送 */
	onForcePush(): void;
	/** 克隆仓库 */
	onClone(): void;
	/** 抓取 */
	onFetch(): void;
	/** 合并分支 */
	onMerge(): void;
	/** 变基分支 */
	onRebase(): void;
	/** 检出分支（头部入口） */
	onCheckout(): void;
	/** 检出分支（分支子菜单选择器） */
	onCheckoutBranch(): void;
	/** 检出（分离 HEAD） */
	onCheckoutDetached(): void;
	/** 创建分支 */
	onCreateBranch(): void;
	/** 从…创建分支 */
	onCreateBranchFrom(): void;
	/** 重命名分支 */
	onRenameBranch(): void;
	/** 删除本地分支 */
	onDeleteBranch(): void;
	/** 删除远程分支 */
	onDeleteRemoteBranch(): void;
	/** 发布分支 */
	onPublishBranch(): void;
	/** 添加远程 */
	onAddRemote(): void;
	/** 移除远程 */
	onRemoveRemote(): void;
	/** 创建标签 */
	onCreateTag(): void;
	/** 推送标签 */
	onPushTags(): void;
	/** 删除标签 */
	onDeleteTag(): void;
	/** 删除远程标签 */
	onDeleteRemoteTag(): void;
	/** 储藏更改 */
	onStashChanges(): void;
	/** 储藏（含未跟踪） */
	onStashIncludeUntracked(): void;
	/** 储藏（仅暂存） */
	onStashStaged(): void;
	/** 查看储藏列表 */
	onViewStashes(): void;
	/** 应用最新储藏 */
	onApplyLatestStash(): void;
	/** 弹出最新储藏 */
	onPopLatestStash(): void;
	/** 清空所有储藏 */
	onClearAllStashes(): void;
	/** 创建工作树 */
	onCreateWorktree(): void;
	/** 打开工作树 */
	onOpenWorktree(): void;
	/** 删除工作树 */
	onDeleteWorktree(): void;
	/** 关闭存储库（选择器入口） */
	onCloseRepository(): void;
	/** 关闭其他存储库（选择器入口） */
	onCloseOtherRepositories(): void;
	/** 显示 Git 输出 */
	onShowGitOutput(): void;
}

/** 提交动作标识 */
export type ScmCommitCommand = 'commit' | 'amend' | 'signoff' | 'noVerify' | 'commitAll' | 'undo';

/** 更改动作标识 */
export type ScmChangesCommand = 'stageAll' | 'unstageAll' | 'discardAll';

/** 菜单构建入参 */
export interface ScmActionMenuInput {
	/** 翻译函数 */
	t: TFunction;
	/** 视图与排序子菜单项 */
	viewMenuItems: ScmMenuItem[];
	/** 是否允许跳过校验提交 */
	allowNoVerifyCommit: boolean;
	/** 提交动作派发 */
	onCommitCommand(command: ScmCommitCommand): void;
	/** 更改动作派发 */
	onChangesCommand(command: ScmChangesCommand): void;
	/** 头部与分组动作 */
	handlers: ScmActionMenuHandlers;
	/** 是否展示工作树分组（后端通道缺失时隐藏） */
	showWorktrees?: boolean;
	/** 参考根数量（存储库分组禁用态判定；缺省 0 全禁用） */
	referenceRootCount?: number;
}

/** 构建头部克隆动作项 */
function buildCloneItem(t: TFunction, handlers: ScmActionMenuHandlers): ScmMenuItem {
	return { key: 'headerClone', label: t('scm.action.clone'), onClick: handlers.onClone };
}

/** 构建头部网络动作项 */
function buildHeaderItems(t: TFunction, handlers: ScmActionMenuHandlers): ScmMenuItem[] {
	return [
		{ key: 'headerPull', label: t('scm.pull'), onClick: handlers.onPull },
		{ key: 'headerPush', label: t('scm.push'), onClick: handlers.onPush },
		buildCloneItem(t, handlers),
		{ key: 'headerCheckout', label: t('scm.action.checkoutBranch'), onClick: handlers.onCheckout },
		{ key: 'headerFetch', label: t('scm.fetch'), onClick: handlers.onFetch },
	];
}

/** 构建提交子菜单项 */
function buildCommitItems(input: ScmActionMenuInput): ScmMenuItem[] {
	const { t, allowNoVerifyCommit, onCommitCommand } = input;
	return [
		{ key: 'commit', label: t('scm.commit'), onClick: () => onCommitCommand('commit') },
		{ key: 'amend', label: t('scm.action.commitAmend'), onClick: () => onCommitCommand('amend') },
		{
			key: 'signoff',
			label: t('scm.action.commitSigned'),
			separatorBefore: true,
			onClick: () => onCommitCommand('signoff'),
		},
		{
			key: 'noVerify',
			label: t('scm.action.commitNoVerify'),
			disabled: !allowNoVerifyCommit,
			onClick: () => onCommitCommand('noVerify'),
		},
		{
			key: 'commitAll',
			label: t('scm.action.commitAll'),
			separatorBefore: true,
			onClick: () => onCommitCommand('commitAll'),
		},
		{
			key: 'undo',
			label: t('scm.undoCommit'),
			danger: true,
			separatorBefore: true,
			onClick: () => onCommitCommand('undo'),
		},
	];
}

/** 构建更改子菜单项 */
function buildChangeItems(input: ScmActionMenuInput): ScmMenuItem[] {
	const { t, onChangesCommand } = input;
	return [
		{ key: 'stageAll', label: t('scm.action.stageAllChanges'), onClick: () => onChangesCommand('stageAll') },
		{ key: 'unstageAll', label: t('scm.action.unstageAllChanges'), onClick: () => onChangesCommand('unstageAll') },
		{
			key: 'discardAll',
			label: t('scm.action.discardAllChanges'),
			danger: true,
			onClick: () => onChangesCommand('discardAll'),
		},
	];
}

/** 构建分支子菜单项（合并、变基、检出、分离检出、创建、从起点创建、重命名、删除、删除远程、发布） */
function buildBranchItems(input: ScmActionMenuInput): ScmMenuItem[] {
	const { t, handlers } = input;
	return [
		{ key: 'merge', label: t('scm.action.mergeBranch'), onClick: handlers.onMerge },
		{ key: 'rebase', label: t('scm.action.rebaseBranch'), onClick: handlers.onRebase },
		{ key: 'checkout', label: t('scm.action.checkoutBranch'), onClick: handlers.onCheckoutBranch },
		{
			key: 'checkoutDetached',
			label: t('scm.action.checkoutDetached'),
			onClick: handlers.onCheckoutDetached,
		},
		{ key: 'create', label: t('scm.action.createBranch'), onClick: handlers.onCreateBranch },
		{
			key: 'createFrom',
			label: t('scm.action.createBranchFrom'),
			onClick: handlers.onCreateBranchFrom,
		},
		{ key: 'rename', label: t('scm.renameBranch'), onClick: handlers.onRenameBranch },
		{ key: 'delete', label: t('scm.deleteBranch'), danger: true, onClick: handlers.onDeleteBranch },
		{
			key: 'deleteRemote',
			label: t('scm.action.deleteRemoteBranch'),
			danger: true,
			onClick: handlers.onDeleteRemoteBranch,
		},
		{
			key: 'publish',
			label: t('scm.action.publishBranch'),
			separatorBefore: true,
			onClick: handlers.onPublishBranch,
		},
	];
}

/** 构建储藏子菜单项 */
function buildStashItems(input: ScmActionMenuInput): ScmMenuItem[] {
	const { t, handlers } = input;
	return [
		{ key: 'stash', label: t('scm.action.stashChanges'), onClick: handlers.onStashChanges },
		{
			key: 'stashIncludeUntracked',
			label: t('scm.action.stashIncludeUntracked'),
			onClick: handlers.onStashIncludeUntracked,
		},
		{ key: 'stashStaged', label: t('scm.action.stashStaged'), onClick: handlers.onStashStaged },
		{ key: 'viewStashes', label: t('scm.stashList'), onClick: handlers.onViewStashes },
		{ key: 'applyLatest', label: t('scm.stashApplyLatest'), onClick: handlers.onApplyLatestStash },
		{ key: 'popLatest', label: t('scm.stashPopLatest'), onClick: handlers.onPopLatestStash },
		{
			key: 'clearAll',
			label: t('scm.stashDropAll'),
			danger: true,
			onClick: handlers.onClearAllStashes,
		},
	];
}

/** 构建标签子菜单项 */
function buildTagItems(input: ScmActionMenuInput): ScmMenuItem[] {
	const { t, handlers } = input;
	return [
		{ key: 'createTag', label: t('scm.graph.createTag'), onClick: handlers.onCreateTag },
		{ key: 'deleteTag', label: t('scm.deleteTag'), danger: true, onClick: handlers.onDeleteTag },
		{
			key: 'deleteRemoteTag',
			label: t('scm.deleteRemoteTag'),
			danger: true,
			onClick: handlers.onDeleteRemoteTag,
		},
		{
			key: 'pushTags',
			label: t('scm.pushTags'),
			separatorBefore: true,
			onClick: handlers.onPushTags,
		},
	];
}

/** 构建工作树子菜单项 */
function buildWorktreeItems(input: ScmActionMenuInput): ScmMenuItem[] {
	const { t, handlers } = input;
	return [
		{ key: 'createWorktree', label: t('scm.createWorktree'), onClick: handlers.onCreateWorktree },
		{ key: 'openWorktree', label: t('scm.openWorktree'), onClick: handlers.onOpenWorktree },
		{
			key: 'deleteWorktree',
			label: t('scm.deleteWorktree'),
			danger: true,
			onClick: handlers.onDeleteWorktree,
		},
	];
}

/** 构建存储库子菜单项（关闭存储库/关闭其他存储库选择器入口） */
function buildRepositoryItems(input: ScmActionMenuInput): ScmMenuItem[] {
	const { t, handlers, referenceRootCount = 0 } = input;
	return [
		{
			key: 'closeRepository',
			label: t('scm.action.closeRepository'),
			disabled: referenceRootCount < 1,
			onClick: handlers.onCloseRepository,
		},
		{
			key: 'closeOtherRepositories',
			label: t('scm.action.closeOtherRepositories'),
			disabled: referenceRootCount < 2,
			onClick: handlers.onCloseOtherRepositories,
		},
	];
}

/** 构建完整标题动作菜单 */
export function buildScmActionMenuItems(input: ScmActionMenuInput): ScmMenuItem[] {
	const { t, handlers, viewMenuItems, showWorktrees = true } = input;
	const items: ScmMenuItem[] = [...buildHeaderItems(t, handlers)];
	items.push({ key: 'viewSort', label: t('scm.action.viewAndSort'), children: viewMenuItems, separatorBefore: true });
	items.push({ key: 'commitGroup', label: t('scm.menu.commit'), children: buildCommitItems(input) });
	items.push({ key: 'changesGroup', label: t('scm.menu.changes'), children: buildChangeItems(input) });
	items.push({
		key: 'pullPushGroup',
		label: t('scm.menu.pullPush'),
		children: [
			{ key: 'sync', label: t('scm.action.syncChanges'), onClick: handlers.onSync },
			{ key: 'syncRebase', label: t('scm.action.syncRebase'), onClick: handlers.onSyncRebase },
			{ key: 'pullFrom', label: t('scm.action.pullFrom'), onClick: handlers.onPullFrom },
			{ key: 'pull', label: t('scm.pull'), onClick: handlers.onPull },
			{ key: 'pullRebase', label: t('scm.action.pullRebase'), onClick: handlers.onPullRebase },
			{ key: 'push', label: t('scm.push'), onClick: handlers.onPush },
			{ key: 'pushTo', label: t('scm.action.pushTo'), onClick: handlers.onPushTo },
			{
				key: 'forcePush',
				label: t('scm.action.forcePush'),
				danger: true,
				onClick: handlers.onForcePush,
			},
			{ key: 'fetch', label: t('scm.fetch'), onClick: handlers.onFetch },
		],
	});
	items.push({ key: 'branchGroup', label: t('scm.menu.branch'), children: buildBranchItems(input) });
	items.push({
		key: 'remotesGroup',
		label: t('scm.menu.remotes'),
		children: [
			{ key: 'addRemote', label: t('scm.addRemote'), onClick: handlers.onAddRemote },
			{ key: 'removeRemote', label: t('scm.removeRemote'), danger: true, onClick: handlers.onRemoveRemote },
		],
	});
	items.push({ key: 'stashGroup', label: t('scm.menu.stash'), children: buildStashItems(input) });
	items.push({ key: 'tagsGroup', label: t('scm.menu.tags'), children: buildTagItems(input) });
	if (showWorktrees) {
		items.push({ key: 'worktreesGroup', label: t('scm.menu.worktrees'), children: buildWorktreeItems(input) });
	}
	// 存储库分组：关闭存储库/关闭其他存储库（工作树分组之后、显示 Git 输出之前）
	items.push({ key: 'repositoriesGroup', label: t('scm.title.repositories'), children: buildRepositoryItems(input) });
	items.push({
		key: 'showGitOutput',
		label: t('scm.menu.showOutput'),
		separatorBefore: true,
		onClick: handlers.onShowGitOutput,
	});
	return items;
}
