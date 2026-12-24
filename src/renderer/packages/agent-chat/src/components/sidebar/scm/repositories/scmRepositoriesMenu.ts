/**
 * 存储库工件右键菜单 — 按分组与条目生成菜单项。
 *
 * 标签、储藏与工作树动作统一使用本地化文案键。
 */

import type { TFunction } from '../../../../i18n';
import type { ScmMenuItem } from '../../ScmContextMenu';
import { readStashIndex } from './artifactGroups';
import type { ScmArtifactGroupId, ScmArtifactItem, ScmRepositoriesActions } from './types';

/** 引用操作扩展动作（缺失时不渲染对应菜单项） */
type ScmRefOpsActions = ScmRepositoriesActions & {
	/** 检出远端引用并建立本地跟踪分支 */
	onCheckoutRemoteBranch?(rootKey: string, ref: string): void;
	/** 删除远端分支 */
	onDeleteRemoteBranch?(rootKey: string, remote: string, branch: string): void;
	/** 合并分支到当前分支 */
	onMergeBranch?(rootKey: string, ref: string): void;
	/** 当前分支变基到指定引用 */
	onRebaseBranch?(rootKey: string, ref: string): void;
	/** 查看储藏差异内容 */
	onStashView?(rootKey: string, index: number, message: string): void;
};

/** 菜单构建上下文 */
export interface ScmArtifactMenuContext {
	/** 翻译函数 */
	t: TFunction;
	/** 仓库根标识 */
	rootKey: string;
	/** 条目所属分组 */
	groupId: ScmArtifactGroupId;
	/** 目标条目 */
	item: ScmArtifactItem;
	/** 动作集合 */
	actions: ScmRepositoriesActions;
}

/** 构建本地分支菜单项 */
function buildLocalRefMenu(
	context: ScmArtifactMenuContext,
	ref: string,
	current: boolean,
): ScmMenuItem[] {
	const { t, rootKey, item, actions } = context;
	const refOps = actions as ScmRefOpsActions;
	const items: ScmMenuItem[] = [
		{
			key: 'checkout',
			label: t('scm.checkout'),
			disabled: current,
			onClick: () => actions.onCheckout(rootKey, ref),
		},
		{
			key: 'createBranchFrom',
			label: t('scm.createBranchFrom'),
			onClick: () => actions.onCreateBranchFrom(rootKey, ref),
		},
	];
	// info 合并/变基仅在动作已接线时展示，避免出现空操作菜单项
	const mergeBranch = refOps.onMergeBranch;
	if (mergeBranch) {
		items.push({
			key: 'mergeBranch',
			label: t('scm.action.mergeBranch'),
			disabled: current,
			onClick: () => mergeBranch(rootKey, ref),
		});
	}
	const rebaseBranch = refOps.onRebaseBranch;
	if (rebaseBranch) {
		items.push({
			key: 'rebaseBranch',
			label: t('scm.action.rebaseBranch'),
			disabled: current,
			onClick: () => rebaseBranch(rootKey, ref),
		});
	}
	// info 本地分支均可重命名，仅在动作接线后渲染
	const renameBranch = refOps.onRenameBranch;
	if (renameBranch) {
		items.push({
			key: 'renameBranch',
			label: t('scm.renameBranch'),
			onClick: () => renameBranch(rootKey, ref),
		});
	}
	items.push(
		{ key: 'compare', label: t('scm.compareRef'), onClick: () => actions.onCompare(rootKey, ref) },
		{
			key: 'deleteBranch',
			label: t('scm.deleteBranch'),
			danger: true,
			disabled: current,
			separatorBefore: true,
			onClick: () => actions.onDeleteBranch(rootKey, item.label),
		},
	);
	return items;
}

/** 拆分远端引用（首段为远端名，其余为分支名） */
function splitRemoteRef(ref: string): { remote: string; branch: string } {
	const index = ref.indexOf('/');
	if (index <= 0) {
		return { remote: '', branch: '' };
	}
	return { remote: ref.slice(0, index), branch: ref.slice(index + 1) };
}

/** 构建远端分支菜单项（跟踪检出、分离检出、创建、合并变基、比较、删除远端） */
function buildRemoteRefMenu(context: ScmArtifactMenuContext, ref: string): ScmMenuItem[] {
	const { t, rootKey, actions } = context;
	const refOps = actions as ScmRefOpsActions;
	const { remote, branch } = splitRemoteRef(ref);
	const items: ScmMenuItem[] = [];
	// info 跟踪检出优先于分离检出，缺失接线时不渲染避免空操作
	const checkoutRemote = refOps.onCheckoutRemoteBranch;
	if (checkoutRemote) {
		items.push({
			key: 'checkoutRemote',
			label: t('scm.checkout'),
			onClick: () => checkoutRemote(rootKey, ref),
		});
	}
	items.push(
		{ key: 'checkout', label: t('scm.checkoutCommit'), onClick: () => actions.onCheckout(rootKey, ref) },
		{
			key: 'createBranchFrom',
			label: t('scm.createBranchFrom'),
			onClick: () => actions.onCreateBranchFrom(rootKey, ref),
		},
	);
	// info 合并/变基仅在动作已接线时展示
	const mergeBranch = refOps.onMergeBranch;
	if (mergeBranch) {
		items.push({
			key: 'mergeBranch',
			label: t('scm.action.mergeBranch'),
			onClick: () => mergeBranch(rootKey, ref),
		});
	}
	const rebaseBranch = refOps.onRebaseBranch;
	if (rebaseBranch) {
		items.push({
			key: 'rebaseBranch',
			label: t('scm.action.rebaseBranch'),
			onClick: () => rebaseBranch(rootKey, ref),
		});
	}
	items.push({ key: 'compare', label: t('scm.compareRef'), onClick: () => actions.onCompare(rootKey, ref) });
	// info 删除远端为危险操作，确认由动作侧负责
	const deleteRemote = refOps.onDeleteRemoteBranch;
	if (deleteRemote && remote && branch) {
		items.push({
			key: 'deleteRemoteBranch',
			label: t('scm.action.deleteRemoteBranch'),
			danger: true,
			separatorBefore: true,
			onClick: () => deleteRemote(rootKey, remote, branch),
		});
	}
	return items;
}

/** 构建标签分组菜单项 */
function buildTagMenu(context: ScmArtifactMenuContext, ref: string): ScmMenuItem[] {
	const { t, rootKey, item, actions } = context;
	return [
		{ key: 'checkout', label: t('scm.checkout'), onClick: () => actions.onCheckout(rootKey, ref) },
		{
			key: 'createBranchFrom',
			label: t('scm.createBranchFrom'),
			onClick: () => actions.onCreateBranchFrom(rootKey, ref),
		},
		{ key: 'compare', label: t('scm.compareRef'), onClick: () => actions.onCompare(rootKey, ref) },
		{
			key: 'deleteTag',
			label: t('scm.deleteTag'),
			danger: true,
			separatorBefore: true,
			onClick: () => actions.onDeleteTag(rootKey, item.label),
		},
	];
}

/** 构建储藏分组菜单项 */
function buildStashMenu(context: ScmArtifactMenuContext): ScmMenuItem[] {
	const { t, rootKey, item, actions } = context;
	const index = readStashIndex(item);
	// info 查看入口仅在动作接线后渲染，避免出现空操作菜单项
	const stashView = (actions as ScmRefOpsActions).onStashView;
	const items: ScmMenuItem[] = [];
	if (stashView) {
		items.push({
			key: 'stashView',
			label: t('scm.stashView'),
			onClick: () => stashView(rootKey, index, item.message ?? item.label),
		});
	}
	items.push(
		{ key: 'apply', label: t('scm.stashApply'), onClick: () => actions.onStashApply(rootKey, index) },
		{ key: 'pop', label: t('scm.stashPop'), onClick: () => actions.onStashPop(rootKey, index) },
		{
			key: 'drop',
			label: t('scm.stashDrop'),
			danger: true,
			separatorBefore: true,
			onClick: () => actions.onStashDrop(rootKey, index),
		},
	);
	return items;
}

/** 构建工作树分组菜单项 */
function buildWorktreeMenu(context: ScmArtifactMenuContext): ScmMenuItem[] {
	const { t, rootKey, item, actions } = context;
	const items: ScmMenuItem[] = [
		{
			key: 'open',
			label: t('scm.openWorktree'),
			onClick: () => actions.onOpenWorktree(rootKey, item.label),
		},
	];
	if (item.ref) {
		items.push({ key: 'compare', label: t('scm.compareRef'), onClick: () => actions.onCompare(rootKey, item.ref ?? '') });
	}
	items.push({
		key: 'delete',
		label: t('scm.deleteWorktree'),
		danger: true,
		separatorBefore: true,
		onClick: () => actions.onDeleteWorktree(rootKey, item.label),
	});
	return items;
}

/** 按分组构建条目右键菜单 */
export function buildScmArtifactMenuItems(context: ScmArtifactMenuContext): ScmMenuItem[] {
	const ref = context.item.ref ?? context.item.label;
	switch (context.groupId) {
		case 'branches':
			return buildLocalRefMenu(context, ref, context.item.current === true);
		case 'remoteBranches':
			return buildRemoteRefMenu(context, ref);
		case 'tags':
			return buildTagMenu(context, ref);
		case 'stashes':
			return buildStashMenu(context);
		case 'worktrees':
			return buildWorktreeMenu(context);
		default:
			return [];
	}
}
