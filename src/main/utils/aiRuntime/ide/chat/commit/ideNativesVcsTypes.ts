/**
 * 原生 Git 引擎适配层的类型面：与 ide-natives 的 JS 声明同构。
 *
 * 全部字段显式声明，禁止 any；加载细节见 ideNativesVcsLoader，错误映射见 ideNativesVcsErrors。
 */

/** 进行中的 Git 操作类型 */
export type PiVcsOperation = 'merge' | 'cherry-pick' | 'revert' | 'rebase' | 'am' | 'unmerged-index';

/** 原生提交选项 */
export interface PiCommitOptions {
	indexPath: string;
	expectedHead?: string;
	amend?: boolean;
	noVerify?: boolean;
}

/** 原生对账提交结果 */
export interface PiReconciledCommit {
	sha: string;
	indexNotes: string[];
}

/** 已入库 blob 的同路径变更 */
export interface PiBlobChange {
	path: string;
	oldId?: string;
	newId?: string;
	oldMode?: string;
	newMode?: string;
}

/** 补丁写入选项 */
export interface PiApplyOptions {
	cached?: boolean;
	indexPath?: string;
}

/** 提交日志查询选项 */
export interface PiVcsLogOptions {
	rev?: string;
	base?: string;
	path?: string;
	grep?: string;
	limit?: number;
}

/** 提交日志条目 */
export interface PiVcsLogEntry {
	sha: string;
	shortSha: string;
	authorName: string;
	date: string;
	subject: string;
}

/** 树内节点类型 */
export type PiVcsTreeNodeKind = 'blob' | 'tree' | 'symlink' | 'submodule';

/** 树目录的直接子项 */
export interface PiVcsTreeDirEntry {
	name: string;
	kind: PiVcsTreeNodeKind;
}

/** 树内单个条目的元信息 */
export interface PiVcsTreeEntryInfo {
	kind: PiVcsTreeNodeKind;
	size: number;
}

/** 有界对象内容 */
export interface PiVcsShowResult {
	data: Buffer;
	truncated: boolean;
}

/** 逐文件行数统计 */
export interface PiVcsNumstatEntry {
	path: string;
	added?: number;
	removed?: number;
	skipped: boolean;
}

/** 差异生成选项；maxInputBytes 与 skipLargeFiles 约束大文件输入预算 */
export interface PiVcsDiffOptions {
	cached?: boolean;
	base?: string;
	head?: string;
	files?: string[];
	context?: number;
	binary?: boolean;
	maxBytes?: number;
	maxInputBytes?: number;
	skipLargeFiles?: boolean;
}

/** Git 发现选项 */
export interface PiVcsGitDiscoverOptions {
	gitDirs?: boolean;
}

/** 原生仓库能力面；核心 5 能力必选，增量读取/差异能力按需断言 */
export interface PiVcsRepo {
	commitReconciled(
		message: string,
		options: PiCommitOptions,
		selection: string,
		signal?: AbortSignal,
	): Promise<PiReconciledCommit>;
	diffBlobs(change: PiBlobChange, binary: boolean, signal?: AbortSignal): Promise<string>;
	operationKind(signal?: AbortSignal): Promise<PiVcsOperation | null>;
	readTreeKeepingSparse(treeish: string, indexPath: string, signal?: AbortSignal): Promise<void>;
	applyPatch(patch: string, options: PiApplyOptions, signal?: AbortSignal): Promise<void>;
	/** 结构化提交日志，服务 git://log；缺失时由调用方显式断言 */
	logCommits?(options: PiVcsLogOptions, signal?: AbortSignal): Promise<PiVcsLogEntry[]>;
	/** 读取树内单个条目的类型与大小，不拉取 blob 内容 */
	treeEntryInfo?(rev: string, entryPath: string, signal?: AbortSignal): Promise<PiVcsTreeEntryInfo | null>;
	/** 列出树内目录的直接子项 */
	readTreeDir?(rev: string, dirPath: string, signal?: AbortSignal): Promise<PiVcsTreeDirEntry[]>;
	/** 读取树内 blob 或符号链接目标，可按 maxBytes 截断 */
	readTreeBlob?(rev: string, blobPath: string, maxBytes?: number, signal?: AbortSignal): Promise<PiVcsShowResult>;
	/** 渲染差异文本，受 maxInputBytes 与 skipLargeFiles 预算约束 */
	diffText?(options: PiVcsDiffOptions, signal?: AbortSignal): Promise<string>;
	/** 逐文件行数统计；二进制或跳过大文件时 added/removed 缺省 */
	numstat?(options: PiVcsDiffOptions, signal?: AbortSignal): Promise<PiVcsNumstatEntry[]>;
}

/** 原生模块最小能力面 */
export interface IdeNativesModule {
	vcsGitDiscover(dir: string, options?: PiVcsGitDiscoverOptions): PiVcsRepo | null;
	vcsJoinPatches?: (parts: string[]) => string;
}

/** 根目录解析入参 */
export interface IdeNativesRootInput {
	cwd?: string;
	envRoot?: string;
	resourcesPath?: string;
}

/** 已解析的原生入口 */
export interface IdeNativesEntry {
	root: string;
	entry: string;
}
