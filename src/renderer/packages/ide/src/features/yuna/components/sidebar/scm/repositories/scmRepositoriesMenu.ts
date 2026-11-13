/**
 * 存储库工件右键菜单 — 按分组与条目生成菜单项。
 *
 * 标签、储藏与工作树动作统一使用本地化文案键。
 */

import type { TFunction } from '../../../../i18n';
import type { ScmMenuItem } from '../../ScmContextMenu';
import { readStashIndex } from './artifactGroups';
import type { ScmArtifactGroupId, ScmArtifactItem, ScmRepositoriesActions } from './types';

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

/** 构建分支类分组菜单项 */
function buildRefMenu(
	context: ScmArtifactMenuContext,
	ref: string,
	options: { readonly: boolean; current: boolean },
): ScmMenuItem[] {
	const { t, rootKey, item, actions } = context;
	const items: ScmMenuItem[] = [
		{
			key: 'checkout',
			label: t('scm.checkout'),
			disabled: options.current,
			onClick: () => actions.onCheckout(rootKey, ref),
		},
		{
			key: 'createBranchFrom',
			label: t('scm.createBranchFrom'),
			onClick: () => actions.onCreateBranchFrom(rootKey, ref),
		},
		{
			key: 'compare',
			label: t('scm.compareRef'),
			onClick: () => actions.onCompare(rootKey, ref),
		},
	];
	if (!options.readonly) {
		items.push({
			key: 'deleteBranch',
			label: t('scm.deleteBranch'),
			danger: true,
			disabled: options.current,
			separatorBefore: true,
			onClick: () => actions.onDeleteBranch(rootKey, item.label),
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
	return [
		{ key: 'apply', label: t('scm.stashApply'), onClick: () => actions.onStashApply(rootKey, index) },
		{ key: 'pop', label: t('scm.stashPop'), onClick: () => actions.onStashPop(rootKey, index) },
		{
			key: 'drop',
			label: t('scm.stashDrop'),
			danger: true,
			separatorBefore: true,
			onClick: () => actions.onStashDrop(rootKey, index),
		},
	];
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
			return buildRefMenu(context, ref, { readonly: false, current: context.item.current === true });
		case 'remoteBranches':
			return buildRefMenu(context, ref, { readonly: true, current: false });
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
