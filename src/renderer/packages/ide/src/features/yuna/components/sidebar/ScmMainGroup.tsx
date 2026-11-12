import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { ScmContextMenu, type ScmMenuItem } from './ScmContextMenu';
import { useGitOperationRunning } from '../../hooks/useGitCommandLog';
import { useScmViewPrefs } from '../../hooks/useScmViewPrefs';
import { ScmChangesView } from './scm/ScmChangesView';
import { ScmGroupModals } from './scm/ScmGroupModals';
import type { ScmMainGroupProps, ScmRepoGroupHandlers, ScmRepoRowHandlers } from './scm/scmGroupTypes';
import { useScmRepoViewModel } from './scm/useScmRepoViewModel';
import { useScmMainCommit } from './scm/useScmMainCommit';
import { useScmMainBranchList } from './scm/useScmMainBranchList';
import { useScmStashList } from './scm/useScmStashList';
import { ScmBranchList } from './scm/ScmBranchList';
import { ScmStashList } from './scm/ScmStashList';

/** SCM 主项目组：仓库头 + 提交输入 + 四分组变更列表 */
export function ScmMainGroup({
	repoName,
	shell,
	branch,
	staged,
	unstaged,
	untracked,
	conflicts,
	pathStatus,
	branchList,
	branchListCurrent,
	onCheckoutBranch,
	actions,
	onRefresh,
	onOpenFile,
	onOpenChange,
	onOpenMergeEditor,
	copyPath,
	reveal,
	viewMode,
	sortKey,
	onOpenMultiDiff,
	revealRel,
	sync,
}: ScmMainGroupProps) {
	const { t } = useI18n();
	// 仓库组折叠态
	const [groupOpen, setGroupOpen] = useState(true);
	// 更多菜单锚点
	const [moreMenu, setMoreMenu] = useState<{ x: number; y: number } | null>(null);
	// 行内操作是否恒显
	const { alwaysShowActions } = useScmViewPrefs();
	// 主项目操作进行中判定
	const isCommitting = useGitOperationRunning('main')('commit');

	// 变更分区（视图模型与提交范围共用）
	const status = useMemo(
		() => ({ branch, stagedRels: staged, unstagedRels: unstaged, untrackedRels: untracked, conflictRels: conflicts, pathStatus }),
		[branch, staged, unstaged, untracked, conflicts, pathStatus]
	);
	// 行级回调
	const rowHandlers = useMemo<ScmRepoRowHandlers>(
		() => ({
			onOpenFile,
			onOpenChange,
			onOpenMergeEditor,
			onCopyPath: copyPath,
			onReveal: reveal,
			onStage: (rel) => void actions.stageFile(rel),
			onUnstage: (rel) => void actions.unstage(rel),
			onDiscard: (rel) => actions.discardFile(rel),
		}),
		[onOpenFile, onOpenChange, onOpenMergeEditor, copyPath, reveal, actions]
	);
	// 分组级回调
	const groupHandlers = useMemo<ScmRepoGroupHandlers>(
		() => ({
			onStageFiles: (rels) => void actions.stageFiles(rels),
			onUnstageAll: () => void actions.unstageAll(),
			onStageAll: () => void actions.stageAll(),
			onDiscardAll: () => void actions.discardAll(),
			onOpenMultiDiff: onOpenMultiDiff ? (rels) => onOpenMultiDiff(rels) : undefined,
		}),
		[actions, onOpenMultiDiff]
	);
	// 仓库视图模型（分组 / 选择 / 行菜单）
	const view = useScmRepoViewModel({
		t,
		busy: actions.busy,
		rootKey: 'main',
		name: repoName,
		isRepo: true,
		status,
		sync,
		revealRel,
		rowHandlers,
		groupHandlers,
	});
	// 分支列表状态
	const branchState = useScmMainBranchList({ current: branchListCurrent, onCheckout: onCheckoutBranch, actions });
	// 储藏列表状态
	const stashList = useCallback(() => actions.stashList(), [actions]);
	const stash = useScmStashList({ list: stashList });
	// 提交状态（草稿 / 历史 / 诊断 / 动作）
	const commit = useScmMainCommit({ t, shell, actions, staged, unstaged, untracked, conflicts });

	/** 更多菜单项 */
	const moreItems = useMemo(
		(): ScmMenuItem[] => [
			{ key: 'stageAll', label: t('scm.stageAll'), disabled: actions.busy, onClick: () => actions.stageAll() },
			{ key: 'unstageAll', label: t('scm.unstageAll'), disabled: actions.busy, onClick: () => actions.unstageAll() },
			{ key: 'pull', label: t('scm.pull'), disabled: actions.busy, onClick: () => actions.pull() },
			{ key: 'push', label: t('scm.push'), disabled: actions.busy, onClick: () => void actions.push() },
			{ key: 'fetch', label: t('scm.fetch'), disabled: actions.busy, onClick: () => actions.fetch() },
			{ key: 'stash', label: t('scm.stash'), disabled: actions.busy, onClick: () => void actions.stash() },
			{ key: 'stashList', label: `${t('scm.stashList')}${stash.open ? ' ✓' : ''}`, onClick: stash.toggle },
			{ key: 'undoCommit', label: t('scm.undoCommit'), disabled: actions.busy, danger: true, onClick: () => actions.undoCommit((msg) => commit.setDraft(msg)) },
		],
		[t, stash.open, stash.toggle, actions, commit]
	);

	/** 主提交动作区状态 */
	const primary = useMemo(
		() => ({
			action: commit.commitAction,
			label: commit.commitActionLabel,
			title: commit.commitActionLabel,
			disabled: commit.commitDisabled,
			running: isCommitting,
			canAmend: commit.canAmend,
			canPublish: !(sync?.hasUpstream ?? false),
			onPrimary: () => void commit.runAction(commit.commitAction),
			onCancel: () => void actions.abort(),
			onSelect: commit.handleSelectAction,
			onPublish: () => void actions.push(),
			onSync: () => void actions.sync(),
		}),
		[commit, isCommitting, sync, actions]
	);

	return (
		<div className={`ref-scm-main-group${alwaysShowActions ? ' ref-scm-show-actions' : ''}`} ref={view.containerRef}>
			<ScmChangesView
				model={view.model}
				repoCollapsed={!groupOpen}
				onToggleRepo={() => setGroupOpen(!groupOpen)}
				onRefresh={onRefresh}
				onMoreRepo={(event) => setMoreMenu({ x: event.clientX, y: event.clientY })}
				onCheckoutBranch={branchState.toggle}
				onSync={() => void actions.sync()}
				input={{
					value: commit.draft,
					onChange: commit.setDraft,
					onCommit: () => void commit.runAction(commit.commitAction),
					generating: commit.generating,
					onGenerate: () => void commit.generate(),
					validation: commit.validation,
					historyPrevious: commit.historyPrevious,
					historyNext: commit.historyNext,
				}}
				primary={primary}
				viewMode={viewMode}
				sortKey={sortKey}
				collapsedGroups={view.collapsedGroups}
				onToggleGroup={view.toggleGroup}
				groupActions={view.groupActions}
				onGroupContextMenu={() => undefined}
				selection={view.selection}
				labels={view.labels}
				rowActions={view.rowActions}
				onOpenChange={(resource) => onOpenChange(resource.rel)}
				onMiddleClick={view.onMiddleClick}
				emptyLabel={t('app.gitNoChanges')}
			/>
			{branchState.open ? (
				<ScmBranchList
					branches={branchList}
					current={branchListCurrent}
					renaming={branchState.renaming}
					newDraft={branchState.newDraft}
					newPlaceholder={t('scm.newBranchPlaceholder')}
					onCheckout={branchState.select}
					onContextMenu={branchState.openMenu}
					onRenameChange={branchState.changeRename}
					onRenameSubmit={() => void branchState.submitRename()}
					onRenameCancel={branchState.cancelRename}
					onNewDraftChange={branchState.changeNewDraft}
					onNewSubmit={() => void branchState.submitNewBranch()}
				/>
			) : null}
			{stash.open ? (
				<ScmStashList
					items={stash.items}
					onPop={(index) => void actions.stashPop(index)}
					onDrop={(index, message) => actions.stashDrop(index, message)}
				/>
			) : null}
			{moreMenu ? <ScmContextMenu x={moreMenu.x} y={moreMenu.y} items={moreItems} onClose={() => setMoreMenu(null)} /> : null}
			{branchState.menu ? (
				<ScmContextMenu x={branchState.menu.x} y={branchState.menu.y} items={branchState.menuItems} onClose={branchState.closeMenu} />
			) : null}
			{view.rowMenu ? (
				<ScmContextMenu x={view.rowMenu.x} y={view.rowMenu.y} items={view.rowMenuItems} onClose={view.closeRowMenu} />
			) : null}
			<ScmGroupModals
				danger={{
					open: actions.pendingDanger != null,
					title: actions.pendingDanger?.title ?? '',
					body: actions.pendingDanger?.body ?? '',
					busy: actions.busy,
					onOk: () => void actions.confirmDanger(),
					onCancel: actions.cancelDanger,
				}}
			/>
		</div>
	);
}
