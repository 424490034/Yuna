/**
 * SCM Graph 提交上下文菜单构造：动作全部通过外部回调派发。
 */

import type { TFunction } from '../../../../i18n/types';
import type { ScmMenuItem } from '../../ScmContextMenu';
import type { GraphCommit } from '../../../../types/scmGraph';
import type { GraphFileChange, GraphItem, GraphRef } from './types';

/** 构造菜单所需上下文 */
export interface GraphMenuContext {
	/** 目标提交 hash（null = 无菜单） */
	menuHash: string | null;
	/** 已加载提交行 */
	items: readonly GraphItem[];
	/** 已加载引用集合 */
	refs: readonly GraphRef[];
	/** 当前展开的提交 hash */
	expandedHash: string | null;
	/** 当前展开提交的文件列表 */
	expandedFiles: readonly GraphFileChange[];
	/** 翻译函数 */
	t: TFunction;
	/** 打开提交变更 */
	onOpenChanges(commit: GraphCommit, rels: string[]): void;
	/** 签出提交 */
	onCheckoutCommit(hash: string): void;
	/** 创建分支 */
	onCreateBranch(hash: string): void;
	/** 创建标签 */
	onCreateTag(hash: string): void;
	/** 拣选提交 */
	onCherryPick(hash: string): void;
	/** 还原提交 */
	onRevert(hash: string): void;
	/** 复制文本 */
	onCopy(text: string): void;
	/** 比较引用 */
	onCompare(base: string, target: string): void;
	/** 与合并基比较（缺省回退父提交比较语义） */
	onCompareMergeBase?(hash: string): void;
}

/** 构造提交上下文菜单项 */
export function buildGraphMenuItems(context: GraphMenuContext): ScmMenuItem[] {
	const { menuHash, items, refs, expandedHash, expandedFiles, t } = context;
	if (!menuHash) {
		return [];
	}
	const item = items.find((entry) => entry.commit.hash === menuHash);
	const commit = item?.commit;
	if (!commit) {
		return [];
	}
	const rels = expandedHash === commit.hash ? expandedFiles.map((file) => file.rel) : [];
	return [
		{ key: 'openChanges', label: t('scm.openChanges'), onClick: () => context.onOpenChanges(commit, rels) },
		{ key: 'checkout', label: t('scm.checkoutCommit'), onClick: () => context.onCheckoutCommit(commit.hash) },
		{ key: 'createBranch', label: t('scm.createBranchFrom'), onClick: () => context.onCreateBranch(commit.hash) },
		{ key: 'createTag', label: t('scm.graph.createTag'), onClick: () => context.onCreateTag(commit.hash) },
		{ key: 'cherryPick', label: t('scm.cherryPick'), onClick: () => context.onCherryPick(commit.hash) },
		{ key: 'revert', label: t('scm.revert'), danger: true, onClick: () => context.onRevert(commit.hash) },
		{ key: 'copyId', label: t('scm.copyCommitId'), separatorBefore: true, onClick: () => context.onCopy(commit.hash) },
		{
			key: 'copyMessage',
			label: t('scm.copyCommitMessage'),
			onClick: () => context.onCopy(commit.body ? `${commit.subject}\n\n${commit.body}` : commit.subject),
		},
		{
			key: 'compareRemote',
			label: t('scm.graph.compareRemote'),
			separatorBefore: true,
			onClick: () => context.onCompare(commit.hash, '@{u}'),
		},
		{
			key: 'compareMergeBase',
			label: t('scm.graph.compareMergeBase'),
			onClick: () =>
				context.onCompareMergeBase
					? context.onCompareMergeBase(commit.hash)
					: context.onCompare(commit.hash, `${commit.hash}^`),
		},
		{
			key: 'compareRef',
			label: t('scm.graph.compareRef'),
			children: [
				{ key: 'compareHead', label: 'HEAD', onClick: () => context.onCompare(commit.hash, 'HEAD') },
				...refs.map((ref) => ({
					key: `compare:${ref.kind}:${ref.name}`,
					label: ref.name,
					onClick: () => context.onCompare(commit.hash, ref.name),
				})),
			],
		},
	];
}
