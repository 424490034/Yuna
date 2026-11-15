/**
 * Repositories 分节动作共享类型。
 */

import type {
	ScmRepositoriesActions,
	ScmRepositoriesByRoot,
	ScmRepositoriesErrorByRoot,
	ScmRepositoriesLoadingByRoot,
	ScmRepositoriesRepoInput,
} from '../repositories/types';
import type { GraphShell } from '../graph/types';
import type { ScmRefCompareTarget } from './ScmRefCompareModal';
import type { ScmStashViewTarget } from '../hooks/useScmStashView';
import type { ScmDiffTextModalProps } from '../compare/ScmDiffTextModal';

/** git 操作响应（宽松形状，仅取错误字段） */
export type GitActionResult = { ok?: boolean; error?: string; detail?: string };

/** 待确认操作 */
export interface ScmRepoConfirm {
	/** 标题 */
	title: string;
	/** 正文 */
	body: string;
	/** 确认后执行 */
	run(): Promise<void>;
}

/** 新建分支目标 */
export interface ScmBranchFromTarget {
	/** 仓库根 */
	rootKey: string;
	/** 起点引用 */
	ref: string;
}

/** 分支重命名目标 */
export interface ScmRenameBranchTarget {
	/** 仓库根 */
	rootKey: string;
	/** 原分支名 */
	oldName: string;
}

/** 动作接线入参 */
export interface UseScmRepositoriesActionsOptions {
	/** shell 调用入口 */
	shell: GraphShell | undefined;
	/** 仓库工件加载入参 */
	repoInputs: readonly ScmRepositoriesRepoInput[];
	/** 分节是否展开 */
	expanded: boolean;
	/** 工件刷新信号 */
	refreshSignal: number;
	/** 刷新仓库状态（缺省全部） */
	onRefreshStatus(rootKey?: string): void;
	/** 错误提示 */
	onActionError(message: string): void;
}

/** 动作接线结果 */
export interface ScmRepositoriesActionsState {
	/** 每个仓库的工件分组 */
	byRoot: ScmRepositoriesByRoot;
	/** 每个仓库的加载态 */
	loadingByRoot: ScmRepositoriesLoadingByRoot;
	/** 每个仓库的错误态 */
	errorByRoot: ScmRepositoriesErrorByRoot;
	/** 工件动作集合 */
	actions: ScmRepositoriesActions;
	/** 操作进行中 */
	busy: boolean;
	/** 确认弹窗执行中 */
	confirmBusy: boolean;
	/** 待确认操作 */
	confirm: ScmRepoConfirm | null;
	/** 新建分支目标 */
	branchFrom: ScmBranchFromTarget | null;
	/** 新建标签仓库根 */
	tagRootKey: string | null;
	/** 分支重命名目标 */
	renameTarget: ScmRenameBranchTarget | null;
	/** 引用比较目标 */
	compareTarget: ScmRefCompareTarget | null;
	/** 储藏查看目标（null = 弹窗关闭） */
	stashViewTarget: ScmStashViewTarget | null;
	/** 储藏查看弹窗属性 */
	stashViewModal: ScmDiffTextModalProps;
	/** 关闭储藏查看 */
	closeStashView(): void;
	/** 取消新建分支 */
	cancelBranch(): void;
	/** 取消新建标签 */
	cancelTag(): void;
	/** 取消重命名 */
	cancelRename(): void;
	/** 取消确认 */
	cancelConfirm(): void;
	/** 关闭比较 */
	closeCompare(): void;
	/** 提交新建分支草稿 */
	submitBranch(payload: { name: string; message: string }): void;
	/** 提交新建标签草稿 */
	submitTag(payload: { name: string; message: string }): void;
	/** 提交重命名草稿 */
	submitRename(newName: string): void;
	/** 确认执行 */
	confirmOk(): void;
	/** 刷新全部工件与仓库状态 */
	refreshAll(): void;
	/** 刷新单个仓库工件与状态 */
	refreshRepo(rootKey: string): void;
}
