/**
 * SCM 仓库组属性与写操作契约：主项目组与参考根组共享的类型定义。
 */

import type { GitPathStatusMap } from '../../../explorer/types';
import type { GitSyncSummary } from '../../../hooks/useGitIntegration';
import type { ScmCommitOptions, ScmWriteActions } from '../../../hooks/useScmWriteActions';
import type { ScmViewMode } from '../../../hooks/useScmViewPrefs';
import type { ReferencePendingDanger } from '../../../hooks/useReferenceGitActions';
import type { ScmPathSortKey } from '../../../utils/scmResourceTree';
import type { YunaFolder } from '../../../utils/workspaceFolders';

type Shell = NonNullable<Window['yunaShell']>;

/** 行级回调 */
export interface ScmRepoRowHandlers {
	/** 打开文件 */
	onOpenFile(rel: string): void;
	/** 打开更改 */
	onOpenChange(rel: string): void;
	/** 打开合并编辑器 */
	onOpenMergeEditor(rel: string): void;
	/** 复制路径 */
	onCopyPath(rel: string): void;
	/** 在文件资源管理器中显示 */
	onReveal(rel: string): void;
	/** 在资源管理器视图中显示（缺省时不提供） */
	onRevealInExplorer?(rel: string): void;
	/** 暂存 */
	onStage(rel: string): void;
	/** 取消暂存 */
	onUnstage(rel: string): void;
	/** 丢弃 */
	onDiscard(rel: string): void;
	/** 添加到 .gitignore（未跟踪分区右键；缺省时不渲染菜单项） */
	onAddToGitignore?(rels: readonly string[]): void;
	/** 打开文件（HEAD 版本；缺省时不提供） */
	onOpenFileHead?(rel: string): void;
	/** 与工作区比较（缺省时不提供） */
	onCompareWithWorkspace?(rel: string): void;
	/** 查看文件历史（缺省时不提供） */
	onOpenFileHistory?(rel: string): void;
}

/** 分组级回调 */
export interface ScmRepoGroupHandlers {
	/** 批量暂存 */
	onStageFiles(rels: readonly string[]): void;
	/** 取消暂存全部 */
	onUnstageAll(): void;
	/** 暂存全部（缺省不提供） */
	onStageAll?(): void;
	/** 丢弃全部（缺省不提供） */
	onDiscardAll?(): void;
	/** 丢弃全部未跟踪（缺省不提供） */
	onDiscardAllUntracked?(): void;
	/** 聚合多文件 Diff（缺省不提供） */
	onOpenMultiDiff?(rels: readonly string[]): void;
}

/** 主项目组属性 */
export interface ScmMainGroupProps {
	/** 单仓库时隐藏仓库头行（alwaysShowRepositories=false） */
	hideRepoHeader?: boolean;
	/** 主项目显示名 */
	repoName: string;
	/** shell（提交信息历史与生成通道） */
	shell: Shell | undefined;
	/** 当前分支名 */
	branch: string;
	/** 已暂存路径 */
	staged: string[];
	/** 未暂存路径 */
	unstaged: string[];
	/** 未跟踪路径 */
	untracked: string[];
	/** 冲突路径 */
	conflicts: string[];
	/** 路径状态表 */
	pathStatus: GitPathStatusMap;
	/** 分支列表 */
	branchList: string[];
	/** 当前分支 */
	branchListCurrent: string;
	/** 检出分支 */
	onCheckoutBranch: (name: string) => void;
	/** 写操作集合 */
	actions: ScmWriteActions;
	/** 组头刷新 */
	onRefresh: () => void;
	/** 打开文件 */
	onOpenFile: (rel: string) => void;
	/** 打开更改 */
	onOpenChange: (rel: string) => void;
	/** 打开合并编辑器 */
	onOpenMergeEditor: (rel: string) => void;
	/** 复制路径 */
	copyPath: (rel: string) => void;
	/** 在资源管理器视图中显示 */
	reveal: (rel: string) => void;
	/** 在文件资源管理器中显示 */
	revealInOs: (rel: string) => void;
	/** 打开文件（HEAD 版本；缺省时不提供菜单项） */
	onOpenFileHead?: (rel: string) => void;
	/** 查看文件历史（rootKey 固定 main；缺省时不提供菜单项） */
	onOpenFileHistory?: (rel: string, rootKey: string) => void;
	/** 视图模式 */
	viewMode: ScmViewMode;
	/** 列表排序键 */
	sortKey: ScmPathSortKey;
	/** 聚合多文件 Diff */
	onOpenMultiDiff?: (rels: readonly string[]) => void;
	/** 自动定位目标行 */
	revealRel?: string;
	/** 上游领先/落后 */
	sync?: GitSyncSummary;
}

/** 参考项目 SCM 写操作子集 */
export interface ReferenceScmActions {
	/** 暂存全部变更 */
	stageAll: (rootKey: string) => Promise<boolean>;
	/** 单文件暂存 */
	stageFile: (rootKey: string, rel: string) => Promise<boolean>;
	/** 单文件取消暂存 */
	unstage: (rootKey: string, rel: string) => Promise<boolean>;
	/** 批量暂存 */
	stageFiles: (rootKey: string, rels: readonly string[]) => Promise<boolean>;
	/** 批量取消暂存 */
	unstageFiles: (rootKey: string, rels: readonly string[]) => Promise<boolean>;
	/** 单文件丢弃 */
	discardFile: (rootKey: string, rel: string) => Promise<boolean>;
	/** 目录级丢弃 */
	discardFolder: (rootKey: string, rel: string) => Promise<boolean>;
	/** 提交 */
	commit: (rootKey: string, message: string, includeUnstaged: boolean, options?: ScmCommitOptions) => Promise<boolean>;
	/** 取消暂存全部 */
	unstageAll: (rootKey: string) => Promise<boolean>;
	/** 推送 */
	push: (rootKey: string) => Promise<boolean>;
	/** 同步更改 */
	sync: (rootKey: string) => Promise<boolean>;
	/** 拉取 */
	pull: (rootKey: string) => Promise<boolean>;
	/** 抓取全部远端 */
	fetch: (rootKey: string) => Promise<boolean>;
	/** 储藏工作区更改（message 为空串时由 git 生成默认储藏信息） */
	stash: (rootKey: string, message?: string) => Promise<boolean>;
	/** stash 列表 */
	stashList: (rootKey: string) => Promise<{ items?: Array<{ index: number; ref: string; date: string; message: string }> } | null>;
	/** 弹出指定 stash */
	stashPop: (rootKey: string, index: number) => Promise<boolean>;
	/** 丢弃指定 stash */
	stashDrop: (rootKey: string, index: number, label?: string) => void;
	/** 撤销上次提交 */
	undoCommit: (rootKey: string, onUndone?: (commitMessage: string) => void) => void;
	/** 待确认危险操作 */
	pendingDanger: ReferencePendingDanger | null;
	/** 执行挂起的危险操作 */
	confirmDanger: () => Promise<void>;
	/** 取消挂起的危险操作 */
	cancelDanger: () => void;
	/** 本地分支列表 */
	listBranches: (rootKey: string) => Promise<{ branches: string[]; current: string } | null>;
	/** 切换分支 */
	checkoutBranch: (rootKey: string, name: string) => Promise<boolean>;
	/** 切换远程分支（已有跟踪本地分支则切本地，否则建立本地跟踪分支） */
	checkoutRemoteBranch: (rootKey: string, name: string) => Promise<boolean>;
	/** 中止运行中的 git 命令 */
	abort: (rootKey: string) => Promise<boolean>;
}

/** 参考项目组属性 */
export interface ReferenceScmGroupProps {
	/** 单仓库时隐藏仓库头行（alwaysShowRepositories=false） */
	hideRepoHeader?: boolean;
	/** 参考项目 folder */
	folder: YunaFolder;
	/** shell（提交信息历史通道） */
	shell: Shell | undefined;
	/** 该根变更相对路径列表 */
	paths: string[];
	/** 该根路径状态表 */
	pathStatus: GitPathStatusMap;
	/** 该根是否 git 仓库 */
	isRepo: boolean | undefined;
	/** 该根写操作进行中 */
	busy: boolean;
	/** SCM 写操作集合 */
	actions: ReferenceScmActions;
	/** 打开文件 */
	onOpenFile: (rel: string, rootKey: string) => void;
	/** 打开更改 */
	onOpenChange: (rel: string, rootKey: string) => void;
	/** 打开合并编辑器 */
	onOpenMergeEditor: (rel: string, rootKey: string) => void;
	/** 复制路径 */
	copyPath: (rel: string, rootKey: string) => void;
	/** 在资源管理器视图中显示 */
	reveal: (rel: string, rootKey: string) => void;
	/** 在文件资源管理器中显示 */
	revealInOs: (rel: string, rootKey: string) => void;
	/** 打开文件（HEAD 版本；缺省时不提供菜单项） */
	onOpenFileHead?: (rel: string, rootKey: string) => void;
	/** 查看文件历史（缺省时不提供菜单项） */
	onOpenFileHistory?: (rel: string, rootKey: string) => void;
	/** 视图模式 */
	viewMode: ScmViewMode;
	/** 列表排序键 */
	sortKey: ScmPathSortKey;
	/** 聚合多文件 Diff */
	onOpenMultiDiff?: (rels: readonly string[], rootKey: string) => void;
	/** 自动定位目标行 */
	revealRel?: string;
	/** 上游领先/落后 */
	sync?: GitSyncSummary;
}
