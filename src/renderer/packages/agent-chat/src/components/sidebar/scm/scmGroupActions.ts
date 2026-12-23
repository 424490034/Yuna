/**
 * SCM 分组头动作与行右键菜单装配：纯数据构建，视图层只负责渲染。
 */

import type { TFunction } from '../../../i18n';
import type { CommitDiagnosticsResult } from '../../../hooks/useCommitInputDiagnostics';
import type { ScmDangerConfirmCopy } from '../../../hooks/useScmWriteActions';
import type { ScmMenuItem } from '../ScmContextMenu';
import type { ScmGroupAction } from './ScmGroupHeader';
import type { ScmCommitValidation } from './ScmCommitInput';
import type { ScmGroupId, ScmResourceState } from './types';

/** 路径归一化（统一正斜杠后比较） */
export function normalizeScmRel(rel: string): string {
	return rel.replace(/\\/g, '/');
}

/** 提交诊断 → 输入框校验提示（首个 error 优先，其次首个 warning） */
export function mapScmCommitValidation(diagnostics: CommitDiagnosticsResult): ScmCommitValidation | null {
	const error = diagnostics.diagnostics.find((item) => item.severity === 'error');
	if (error) {
		return { severity: 'error', message: error.message };
	}
	const warning = diagnostics.diagnostics.find((item) => item.severity === 'warning');
	return warning ? { severity: 'warning', message: warning.message } : null;
}

/** 构造单个文件丢弃确认文案（未跟踪删除 / 已跟踪还原） */
export function buildScmDiscardFileCopy(t: TFunction, file: string, untracked: boolean): ScmDangerConfirmCopy {
	if (untracked) {
		return {
			body: t('scm.confirm.discardUntrackedFile', { file }),
			okText: t('scm.confirm.deleteFileButton'),
			hint: t('scm.confirm.recycleHint'),
		};
	}
	return {
		body: t('scm.confirm.discardTrackedFile', { file }),
		okText: t('scm.confirm.discardFileButton'),
	};
}

/** 构造全部丢弃确认文案（未跟踪删除 / 已跟踪还原） */
export function buildScmDiscardAllCopy(t: TFunction, count: number, untracked: boolean): ScmDangerConfirmCopy {
	if (untracked) {
		return {
			body: t('scm.confirm.discardAllUntracked', { count }),
			okText: t('scm.confirm.deleteAllButton', { count }),
			hint: t('scm.confirm.recycleHint'),
		};
	}
	return {
		body: t('scm.confirm.discardAllTracked'),
		okText: t('scm.confirm.discardAllButton'),
	};
}

/** 构造暂存冲突文件确认文案 */
export function buildScmStageConflictsCopy(t: TFunction, count: number): { title: string; body: string } {
	return { title: t('scm.stageAllConflicts'), body: t('scm.confirm.stageConflicts', { count }) };
}

/** 分组动作装配入参 */
export interface ScmGroupActionContext {
	/** 国际化函数 */
	t: TFunction;
	/** 是否有写操作进行中 */
	busy: boolean;
	/** 冲突路径 */
	mergeRels: readonly string[];
	/** 已暂存路径 */
	stagedRels: readonly string[];
	/** 未暂存路径 */
	unstagedRels: readonly string[];
	/** 未跟踪路径 */
	untrackedRels: readonly string[];
	/** 批量暂存 */
	onStageFiles(rels: readonly string[]): void;
	/** 取消暂存全部 */
	onUnstageAll(): void;
	/** 暂存全部（缺省时不提供） */
	onStageAll?(): void;
	/** 丢弃全部（缺省时不提供） */
	onDiscardAll?(): void;
	/** 丢弃全部未跟踪（缺省时不提供） */
	onDiscardAllUntracked?(): void;
	/** 打开聚合差异（缺省时不提供） */
	onOpenMultiDiff?(rels: readonly string[]): void;
}

/** 装配四个分组的行内动作 */
export function buildScmGroupActionMap(ctx: ScmGroupActionContext): Record<ScmGroupId, ScmGroupAction[]> {
	const { t, busy, mergeRels, stagedRels, unstagedRels, untrackedRels } = ctx;
	// 合并分组：仅暂存所有合并更改
	const merge: ScmGroupAction[] = [
		{
			key: 'stageAllMerge',
			title: t('scm.action.stageAllMergeChanges'),
			icon: 'add',
			disabled: busy || mergeRels.length === 0,
			onClick: () => ctx.onStageFiles(mergeRels),
		},
	];
	// 已暂存分组：打开已暂存的更改 + 取消暂存所有更改
	const index: ScmGroupAction[] = [];
	if (ctx.onOpenMultiDiff) {
		index.push({
			key: 'openStagedChanges',
			title: t('scm.action.openStagedChanges'),
			icon: 'diff',
			disabled: stagedRels.length === 0,
			onClick: () => ctx.onOpenMultiDiff?.([...stagedRels]),
		});
	}
	index.push({
		key: 'unstageAll',
		title: t('scm.action.unstageAllChanges'),
		icon: 'remove',
		disabled: busy,
		onClick: ctx.onUnstageAll,
	});
	// 更改分组：打开更改 + 放弃所有更改 + 暂存所有更改
	const workingTree: ScmGroupAction[] = [];
	if (ctx.onOpenMultiDiff) {
		workingTree.push({
			key: 'openChanges',
			title: t('scm.action.openChanges'),
			icon: 'diff',
			disabled: unstagedRels.length === 0,
			onClick: () => ctx.onOpenMultiDiff?.([...unstagedRels]),
		});
	}
	if (ctx.onDiscardAll) {
		workingTree.push({
			key: 'discardAll',
			title: t('scm.action.discardAllChanges'),
			icon: 'discard',
			danger: true,
			disabled: busy,
			onClick: ctx.onDiscardAll,
		});
	}
	if (ctx.onStageAll) {
		workingTree.push({
			key: 'stageAll',
			title: t('scm.action.stageAllChanges'),
			icon: 'add',
			disabled: busy,
			onClick: ctx.onStageAll,
		});
	}
	// 未跟踪分组：打开更改 + 放弃所有未跟踪更改 + 暂存所有未跟踪更改
	const untracked: ScmGroupAction[] = [];
	if (ctx.onOpenMultiDiff) {
		untracked.push({
			key: 'openUntrackedChanges',
			title: t('scm.action.openUntrackedChanges'),
			icon: 'diff',
			disabled: untrackedRels.length === 0,
			onClick: () => ctx.onOpenMultiDiff?.([...untrackedRels]),
		});
	}
	if (ctx.onDiscardAllUntracked) {
		untracked.push({
			key: 'discardAllUntracked',
			title: t('scm.action.discardAllUntrackedChanges'),
			icon: 'discard',
			danger: true,
			disabled: busy,
			onClick: ctx.onDiscardAllUntracked,
		});
	}
	untracked.push({
		key: 'stageAllUntracked',
		title: t('scm.action.stageAllUntrackedChanges'),
		icon: 'add',
		disabled: busy || untrackedRels.length === 0,
		onClick: () => ctx.onStageFiles(untrackedRels),
	});
	return { merge, index, workingTree, untracked };
}

/** 行右键菜单装配入参 */
export interface ScmRowMenuContext {
	/** 国际化函数 */
	t: TFunction;
	/** 目标分区 */
	state: ScmResourceState;
	/** 打开文件 */
	onOpenFile(): void;
	/** 打开更改 */
	onOpenChange(): void;
	/** 打开文件（HEAD）（缺省时不提供） */
	onOpenFileHead?(): void;
	/** 与工作区比较（缺省时不提供） */
	onCompareWithWorkspace?(): void;
	/** 复制路径 */
	onCopyPath(): void;
	/** 在文件资源管理器中显示 */
	onReveal(): void;
	/** 在资源管理器视图中显示（缺省时不提供） */
	onRevealInExplorer?(): void;
	/** 暂存（缺省时不提供） */
	onStage?(): void;
	/** 取消暂存（缺省时不提供） */
	onUnstage?(): void;
	/** 丢弃（缺省时不提供） */
	onDiscard?(): void;
	/** 添加到 .gitignore（仅未跟踪分区提供；承载选中 rels 集合） */
	onAddToGitignore?(rels: readonly string[]): void;
	/** 目标行所在分区选中集合（多选时非空；缺省按单行处理） */
	selectedRels?: readonly string[];
	/** 打开合并编辑器（缺省时不提供） */
	onOpenMergeEditor?(): void;
	/** 查看文件历史（缺省时不提供） */
	onOpenFileHistory?(): void;
}

/**
 * 按源码管理视图顺序装配行右键菜单。
 * onAddToGitignore 走 rels 入参：单行时由 useScmRowMenu 填充目标行，多选时由视图模型传入分区选中集合。
 */
export function buildScmRowMenuItems(ctx: ScmRowMenuContext): ScmMenuItem[] {
	const { t, state } = ctx;
	const items: ScmMenuItem[] = [
		{ key: 'openChange', label: t('scm.ctx.openChange'), onClick: ctx.onOpenChange },
		{ key: 'openFile', label: t('scm.action.openFile'), onClick: ctx.onOpenFile },
	];
	if (ctx.onOpenFileHistory) {
		items.push({ key: 'openFileHistory', label: t('scm.action.openFileHistory'), onClick: ctx.onOpenFileHistory });
	}
	if (ctx.onOpenFileHead) {
		items.push({ key: 'openFileHead', label: t('scm.action.openFileHead'), onClick: ctx.onOpenFileHead });
	}
	if (state === 'merge' && ctx.onOpenMergeEditor) {
		items.push({ key: 'openMergeEditor', label: t('scm.openMergeEditor'), onClick: ctx.onOpenMergeEditor });
	}
	const changeItems: ScmMenuItem[] = [];
	if (ctx.onStage) {
		changeItems.push({ key: 'stage', label: t('scm.action.stageChanges'), onClick: ctx.onStage });
	}
	if (ctx.onUnstage) {
		changeItems.push({ key: 'unstage', label: t('scm.action.unstageChanges'), onClick: ctx.onUnstage });
	}
	if (ctx.onDiscard) {
		changeItems.push({ key: 'discard', label: t('scm.action.discardChanges'), danger: true, onClick: ctx.onDiscard });
	}
	if (changeItems.length > 0) {
		changeItems[0]!.separatorBefore = true;
		items.push(...changeItems);
	}
	// info 未跟踪分区专属：多选时携带全部分区选中集合，单行只传目标行自身
	if (state === 'untracked' && ctx.onAddToGitignore) {
		const multiSelected = ctx.selectedRels && ctx.selectedRels.length > 1;
		const ignoreRels = multiSelected ? [...ctx.selectedRels!] : [];
		items.push({
			key: 'addToGitignore',
			label: t('scm.action.addToGitignore'),
			separatorBefore: true,
			onClick: () => ctx.onAddToGitignore?.(ignoreRels),
		});
	}
	if (ctx.onCompareWithWorkspace) {
		items.push({
			key: 'compareWithWorkspace',
			label: t('scm.action.compareWithWorkspace'),
			separatorBefore: true,
			onClick: ctx.onCompareWithWorkspace,
		});
	}
	if (ctx.onReveal) {
		items.push({
			key: 'revealInOs',
			label: t('scm.action.revealInOS'),
			separatorBefore: true,
			onClick: ctx.onReveal,
		});
	}
	if (ctx.onRevealInExplorer) {
		items.push({
			key: 'revealInExplorer',
			label: t('scm.action.revealInExplorerView'),
			separatorBefore: !ctx.onReveal,
			onClick: ctx.onRevealInExplorer,
		});
	}
	items.push({
		key: 'copyPath',
		label: t('scm.ctx.copyPath'),
		separatorBefore: !ctx.onReveal && !ctx.onRevealInExplorer,
		onClick: ctx.onCopyPath,
	});
	return items;
}
