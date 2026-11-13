/**
 * 存储库视图类型 — 描述仓库工件分组、条目与动作回调。
 *
 * 视图只依赖这些类型；数据装配由 useScmRepositoriesData 承担。
 */

import type { ScmSyncSummary } from '../types';

/** 仓库工件分组标识（固定展示顺序） */
export type ScmArtifactGroupId = 'branches' | 'remoteBranches' | 'tags' | 'stashes' | 'worktrees';

/** 单个仓库工件条目 */
export interface ScmArtifactItem {
	/** 条目唯一标识（分组内稳定） */
	id: string;
	/** 主展示文案 */
	label: string;
	/** 次要说明（上游、远端、提交标题等） */
	description?: string;
	/** 是否为当前分支/当前工作树 */
	current?: boolean;
	/** 引用名（检出、比较目标） */
	ref?: string;
	/** 提交哈希 */
	hash?: string;
	/** 提交或创建时间 */
	date?: string;
	/** 储藏消息或标签标题 */
	message?: string;
}

/** 一个仓库的工件分组 */
export interface ScmRepositoryArtifactGroup {
	/** 分组标识 */
	id: ScmArtifactGroupId;
	/** 分组标题文案键（缺失时按原文回退） */
	labelKey: string;
	/** 分组内条目 */
	items: ScmArtifactItem[];
}

/** 仓库数据入参 */
export interface ScmRepositoriesRepoInput {
	/** 仓库根标识 */
	rootKey: string;
	/** 展示名 */
	name: string;
	/** 是否 git 仓库（显式 false 时跳过加载） */
	isRepo?: boolean;
}

/** 仓库列表展示模型 */
export interface ScmRepositoriesRepoView {
	/** 仓库根标识 */
	rootKey: string;
	/** 展示名 */
	name: string;
	/** 当前分支（分离头指针时为空） */
	branch: string;
	/** 上游同步摘要 */
	sync?: ScmSyncSummary;
	/** 变更总数 */
	totalChanges?: number;
}

/** 工件条目动作回调（首个参数为仓库根标识，便于多仓库派发） */
export interface ScmRepositoriesActions {
	/** 检出引用 */
	onCheckout(rootKey: string, ref: string): void;
	/** 基于引用新建分支 */
	onCreateBranchFrom(rootKey: string, ref: string): void;
	/** 重命名本地分支（未接线时不渲染对应菜单项） */
	onRenameBranch?(rootKey: string, oldName: string): void;
	/** 删除本地分支 */
	onDeleteBranch(rootKey: string, name: string): void;
	/** 删除标签 */
	onDeleteTag(rootKey: string, name: string): void;
	/** 新建标签 */
	onCreateTag(rootKey: string): void;
	/** 应用储藏 */
	onStashApply(rootKey: string, index: number): void;
	/** 弹出储藏 */
	onStashPop(rootKey: string, index: number): void;
	/** 删除储藏 */
	onStashDrop(rootKey: string, index: number): void;
	/** 打开工作树目录 */
	onOpenWorktree(rootKey: string, path: string): void;
	/** 删除工作树 */
	onDeleteWorktree(rootKey: string, path: string): void;
	/** 与引用比较 */
	onCompare(rootKey: string, ref: string): void;
}

/** 每个仓库的工件分组集合 */
export type ScmRepositoriesByRoot = Readonly<Record<string, readonly ScmRepositoryArtifactGroup[]>>;

/** 每个仓库的加载态 */
export type ScmRepositoriesLoadingByRoot = Readonly<Record<string, boolean>>;

/** 每个仓库的错误态 */
export type ScmRepositoriesErrorByRoot = Readonly<Record<string, string | null | undefined>>;
