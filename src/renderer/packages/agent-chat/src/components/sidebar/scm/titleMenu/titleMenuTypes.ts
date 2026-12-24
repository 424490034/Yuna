/**
 * SCM 标题动作菜单类型：选择器选项、选择器种类与弹窗状态。
 */

/** Git 通道统一响应（宽松形状） */
export interface ScmActionResult {
	/** 是否成功 */
	ok?: boolean;
	/** 结构化错误 */
	error?: string;
	/** 人类可读错误 */
	message?: string;
}

/** 选择器候选项 */
export interface ScmTitlePickerOption {
	/** 提交值（分支名、引用名、路径或编码后的目标） */
	value: string;
	/** 主展示文案 */
	label: string;
	/** 次要说明（上游、远端或时间） */
	description?: string;
	/** 提交哈希（branchFrom 等需要以哈希为起点的候选携带） */
	hash?: string;
}

/** 选择器种类（决定候选数据源与后续动作） */
export type ScmTitlePickerKind =
	| 'merge'
	| 'rebase'
	| 'checkout'
	// 检出（分离 HEAD）：候选同 checkout，提交时按提交哈希分离检出
	| 'checkoutDetached'
	// 从…创建分支：候选为本地分支+远端分支+标签，提交值为起点提交哈希
	| 'branchFrom'
	| 'rename'
	| 'deleteBranch'
	| 'deleteRemoteBranch'
	| 'deleteTag'
	| 'deleteRemoteTag'
	| 'openWorktree'
	| 'deleteWorktree'
	| 'removeRemote'
	| 'pullFrom'
	// 拉取（变基）：候选同 pullFrom，提交时带 rebase 标志并可接续推送
	| 'pullFromRebase'
	| 'pushTo'
	// 推送第二步：选择待推送的本地分支
	| 'pushToBranch'
	// 强制推送第一步：选择远端（第二步走 pushToBranchForce）
	| 'pushToForce'
	// 强制推送第二步：选择分支后按 --force-with-lease 推送
	| 'pushToBranchForce'
	// 关闭存储库：候选为工作区参考根（主根不可关闭）
	| 'closeRepository'
	// 关闭其他存储库：候选为工作区参考根，选定一个保留并关闭其余
	| 'closeOtherRepositories';

/** 选择器弹窗状态 */
export interface ScmTitlePickerState {
	/** 选择器种类 */
	kind: ScmTitlePickerKind;
	/** 弹窗标题 */
	title: string;
	/** 候选项 */
	options: ScmTitlePickerOption[];
}

/** 确认弹窗状态 */
export interface ScmTitleConfirmState {
	/** 弹窗标题 */
	title: string;
	/** 正文 */
	body: string;
	/** 执行动作（成功返回 true） */
	run: () => Promise<boolean>;
}

/** 分支重命名弹窗状态 */
export interface ScmTitleRenameState {
	/** 原分支名 */
	name: string;
}

/** 新增远程弹窗提交值 */
export interface ScmTitleRemoteInput {
	/** 远程名称 */
	name: string;
	/** 远程地址 */
	url: string;
}

/** 新建工作树弹窗提交值 */
export interface ScmTitleWorktreeInput {
	/** 工作树路径 */
	path: string;
	/** 分支名称 */
	branch: string;
	/** 是否创建新分支 */
	createBranch: boolean;
}

/** 克隆仓库弹窗提交值 */
export interface ScmTitleCloneInput {
	/** 仓库地址 */
	url: string;
	/** 目标目录（空串表示未选择） */
	path: string;
}

/** 分支读取结果（宽松形状，字段缺失按空值降级） */
export interface ScmBranchListRaw {
	/** 是否成功 */
	ok?: boolean;
	/** 失败原因 */
	error?: string;
	/** 本地分支 */
	branches?: Array<{ name?: string; current?: boolean; hash?: string }>;
}

/** 远端分支读取结果 */
export interface ScmRemoteBranchListRaw {
	/** 是否成功 */
	ok?: boolean;
	/** 失败原因 */
	error?: string;
	/** 远端分支（名称形如 origin/feature） */
	branches?: Array<{ name?: string; remote?: string; hash?: string }>;
}

/** 标签读取结果 */
export interface ScmTagListRaw {
	/** 是否成功 */
	ok?: boolean;
	/** 失败原因 */
	error?: string;
	/** 标签列表 */
	tags?: Array<{ name?: string; hash?: string }>;
}

/** 远程读取结果 */
export interface ScmRemoteListRaw {
	/** 是否成功 */
	ok?: boolean;
	/** 失败原因 */
	error?: string;
	/** 远程列表 */
	remotes?: Array<{ name?: string }>;
}

/** 工作树读取结果 */
export interface ScmWorktreeListRaw {
	/** 是否成功 */
	ok?: boolean;
	/** 失败原因 */
	error?: string;
	/** 工作树列表 */
	worktrees?: Array<{ path?: string; branch?: string; head?: string }>;
}

/** 参考根候选项（关闭存储库选择器数据源） */
export interface ScmTitleReferenceRootOption {
	/** 参考根键 */
	rootKey: string;
	/** 展示名 */
	name: string;
}
