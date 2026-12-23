/**
 * SCM 视图共享类型 — 描述仓库、分组与资源行的统一模型。
 *
 * 视图层组件只依赖这些类型，数据装配由 hooks 完成，
 * 便于按 SCM 视图结构组合渲染并单独测试。
 */

/** 资源所属分区（与 git 分组对应） */
export type ScmResourceState = 'merge' | 'index' | 'workingTree' | 'untracked';

/** 分组标识：merge / index / workingTree / untracked */
export type ScmGroupId = ScmResourceState;

/** 单个变更资源 */
export interface ScmResource {
	/** 工作区相对路径（重命名条目为新路径） */
	rel: string;
	/** porcelain v1 两位状态 */
	xy: string;
	/** 徽标字母（M/A/D/R/C/T/U/! 等） */
	label: string;
	/** 所属分组 */
	state: ScmGroupId;
	/** 重命名原路径 */
	renamedFrom?: string;
	/** 是否为子模块条目 */
	isSubmodule?: boolean;
}

/** 一个变更分组 */
export interface ScmGroup {
	id: ScmGroupId;
	/** 分组标题的 i18n key */
	labelKey: string;
	/** 分组内资源（已排序） */
	resources: ScmResource[];
	/** 分组是否默认折叠 */
	collapsedByDefault: boolean;
	/** 是否允许整组打开多文件差异 */
	multiDiff: boolean;
}

/** 仓库状态摘要（仓库头与动作按钮的数据源） */
export type ScmOperationState =
	| 'none'
	| 'merge'
	| 'rebase-merge'
	| 'rebase-apply'
	| 'cherry-pick'
	| 'revert';

/** 上游同步摘要 */
export interface ScmSyncSummary {
	hasUpstream: boolean;
	ahead: number;
	behind: number;
	upstream: string;
}

/** 一个仓库的完整视图模型 */
export interface ScmRepositoryModel {
	/** 仓库根标识（主项目为 main） */
	rootKey: string;
	/** 展示名 */
	name: string;
	/** 是否 git 仓库 */
	isRepo: boolean;
	/** 当前分支名（分离头指针时为空） */
	branch: string;
	/** 是否分离头指针 */
	isDetached: boolean;
	/** 是否已有 HEAD 提交 */
	hasHead: boolean;
	/** 操作进行中状态 */
	operation: ScmOperationState;
	/** 上游同步摘要 */
	sync: ScmSyncSummary;
	/** 有序分组：merge → index → workingTree → untracked */
	groups: ScmGroup[];
	/** 变更总数（用于仓库头计数徽章） */
	totalChanges: number;
}

/** 未跟踪文件的展示方式（git.untrackedChanges 语义） */
export type ScmUntrackedChanges = 'mixed' | 'separate' | 'hidden';

/** 列表模式排序键 */
export type ScmSortKey = 'path' | 'name' | 'status';

/** 视图模式 */
export type ScmViewMode = 'tree' | 'list';

/** 提交后续动作（git.postCommitCommand 语义） */
export type ScmPostCommitCommand = 'none' | 'push' | 'sync';

/** 提交动作按钮主命令 */
export type ScmCommitPrimaryAction = 'commit' | 'commitAmend' | 'commitPush' | 'commitSync';

/** 提交动作菜单中的一次性动作 */
export type ScmCommitOnceAction = 'commitAmend' | 'commitSignoff' | 'commitAll' | 'commitNoVerify';
