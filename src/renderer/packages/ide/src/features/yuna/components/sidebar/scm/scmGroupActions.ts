/**
 * SCM 分组头动作与行右键菜单装配：纯数据构建，视图层只负责渲染。
 */

import type { TFunction } from '../../../i18n';
import type { CommitDiagnosticsResult } from '../../../hooks/useCommitInputDiagnostics';
import type { ScmMenuItem } from '../ScmContextMenu';
import type { ScmGroupAction } from './ScmGroupHeader';
import type { ScmCommitValidation } from './ScmCommitInput';
import type { ScmGroupId, ScmResourceState } from './types';

/** 提交诊断 → 输入框校验提示（首个 error 优先，其次首个 warning） */
export function mapScmCommitValidation(diagnostics: CommitDiagnosticsResult): ScmCommitValidation | null {
	const error = diagnostics.diagnostics.find((item) => item.severity === 'error');
	if (error) {
		return { severity: 'error', message: error.message };
	}
	const warning = diagnostics.diagnostics.find((item) => item.severity === 'warning');
	return warning ? { severity: 'warning', message: warning.message } : null;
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
	const { t, busy, mergeRels, stagedRels, untrackedRels } = ctx;
	const merge: ScmGroupAction[] = [
		{
			key: 'stageAllMerge',
			title: t('scm.action.stageAllMergeChanges'),
			icon: 'add',
			disabled: busy || mergeRels.length === 0,
			onClick: () => ctx.onStageFiles(mergeRels),
		},
	];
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
	const workingTree: ScmGroupAction[] = [];
	if (ctx.onStageAll) {
		workingTree.push({
			key: 'stageAll',
			title: t('scm.action.stageAllChanges'),
			icon: 'add',
			disabled: busy,
			onClick: ctx.onStageAll,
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
	const untracked: ScmGroupAction[] = [
		{
			key: 'stageAllUntracked',
			title: t('scm.action.stageAllUntrackedChanges'),
			icon: 'add',
			disabled: busy || untrackedRels.length === 0,
			onClick: () => ctx.onStageFiles(untrackedRels),
		},
	];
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
	/** 复制路径 */
	onCopyPath(): void;
	/** 在资源管理器中显示 */
	onReveal(): void;
	/** 暂存（缺省时不提供） */
	onStage?(): void;
	/** 取消暂存（缺省时不提供） */
	onUnstage?(): void;
	/** 丢弃（缺省时不提供） */
	onDiscard?(): void;
	/** 打开合并编辑器（缺省时不提供） */
	onOpenMergeEditor?(): void;
}

/** 按源码管理视图顺序装配行右键菜单 */
export function buildScmRowMenuItems(ctx: ScmRowMenuContext): ScmMenuItem[] {
	const { t, state } = ctx;
	const items: ScmMenuItem[] = [
		{ key: 'openFile', label: t('scm.ctx.openFile'), onClick: ctx.onOpenFile },
		{ key: 'openChange', label: t('scm.ctx.openChange'), onClick: ctx.onOpenChange },
	];
	if (state === 'merge' && ctx.onOpenMergeEditor) {
		items.push({ key: 'openMergeEditor', label: t('scm.openMergeEditor'), onClick: ctx.onOpenMergeEditor });
	}
	const changeItems: ScmMenuItem[] = [];
	if (ctx.onStage) {
		changeItems.push({ key: 'stage', label: t('scm.ctx.stage'), onClick: ctx.onStage });
	}
	if (ctx.onUnstage) {
		changeItems.push({ key: 'unstage', label: t('scm.ctx.unstage'), onClick: ctx.onUnstage });
	}
	if (ctx.onDiscard) {
		changeItems.push({ key: 'discard', label: t('scm.ctx.discard'), danger: true, onClick: ctx.onDiscard });
	}
	if (changeItems.length > 0) {
		changeItems[0]!.separatorBefore = true;
		items.push(...changeItems);
	}
	items.push(
		{ key: 'copyPath', label: t('scm.ctx.copyPath'), separatorBefore: true, onClick: ctx.onCopyPath },
		{ key: 'reveal', label: t('scm.action.revealInExplorerView'), onClick: ctx.onReveal },
	);
	return items;
}
