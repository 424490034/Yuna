import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { useScmRevealToken } from './scm/useScmTreeSelection';
import { useScmGroupConfirm } from './scm/useScmGroupConfirm';
import { buildScmDiscardAllCopy, buildScmDiscardFileCopy, normalizeScmRel } from './scm/scmGroupActions';
import { ScmBranchList } from './scm/ScmBranchList';
import { ScmStashList } from './scm/ScmStashList';
import { ScmDiffTextModal } from './scm/compare/ScmDiffTextModal';
import { useScmCompareWithWorkspace } from './scm/compare/useScmCompareWithWorkspace';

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
	onOpenFileHead,
	viewMode,
	sortKey,
	onOpenMultiDiff,
	revealRel,
	sync,
	hideRepoHeader = false,
}: ScmMainGroupProps) {
	const { t } = useI18n();
	// 仓库组折叠态
	const [groupOpen, setGroupOpen] = useState(true);
	// 更多菜单锚点
	const [moreMenu, setMoreMenu] = useState<{ x: number; y: number } | null>(null);
	// 视图偏好（丢弃确认开关由偏好模块按需提供，缺省开启）
	const prefs = useScmViewPrefs();
	const alwaysShowActions = prefs.alwaysShowActions;
	const confirmDiscard = (prefs as { confirmDiscard?: boolean }).confirmDiscard !== false;
	// 自动定位信号（同一路径重复定位也能触发）
	const revealToken = useScmRevealToken(revealRel);
	// 主项目操作进行中判定
	const isCommitting = useGitOperationRunning('main')('commit');
	// 未跟踪与冲突路径集合（确认文案与暂存拦截共用）
	const untrackedSet = useMemo(() => new Set(untracked.map(normalizeScmRel)), [untracked]);
	const conflictSet = useMemo(() => new Set(conflicts.map(normalizeScmRel)), [conflicts]);
	// 冲突暂存确认
	const confirmStage = useScmGroupConfirm({
		t,
		busy: actions.busy,
		stage: (rels) => actions.stageFiles(rels),
	});
	// 工作区比较弹窗（单文件只读差异）
	const compare = useScmCompareWithWorkspace({ shell, rootKey: 'main', t });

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
			onOpenFileHead,
			onCompareWithWorkspace: shell ? compare.openCompare : undefined,
			onStage: (rel) => void actions.stageFile(rel),
			onUnstage: (rel) => void actions.unstage(rel),
			onDiscard: (rel) => {
				const untrackedRel = untrackedSet.has(normalizeScmRel(rel));
				const copy = buildScmDiscardFileCopy(t, rel, untrackedRel);
				if (untrackedRel) {
					void actions.discardUntracked([rel], copy, !confirmDiscard);
					return;
				}
				void actions.discardFile(rel, copy, !confirmDiscard);
			},
		}),
		[onOpenFile, onOpenChange, onOpenMergeEditor, copyPath, reveal, onOpenFileHead, compare.openCompare, shell, actions, t, untrackedSet, confirmDiscard]
	);
	// 分组级回调
	const groupHandlers = useMemo<ScmRepoGroupHandlers>(
		() => ({
			onStageFiles: (rels) => {
				const conflictRels = rels.filter((rel) => conflictSet.has(normalizeScmRel(rel)));
				if (conflictRels.length === rels.length && rels.length > 0) {
					confirmStage.requestStageConflicts(rels);
					return;
				}
				void actions.stageFiles(rels);
			},
			onUnstageAll: () => void actions.unstageAll(),
			onStageAll: () => void actions.stageAll(),
			onDiscardAll: () => {
				const copy = buildScmDiscardAllCopy(t, unstaged.length + untracked.length, false);
				void actions.discardAll(copy, !confirmDiscard);
			},
			onDiscardAllUntracked: () => {
				const copy = buildScmDiscardAllCopy(t, untracked.length, true);
				void actions.discardUntracked(untracked, copy, !confirmDiscard);
			},
			onOpenMultiDiff: onOpenMultiDiff ? (rels) => onOpenMultiDiff(rels) : undefined,
		}),
		[actions, onOpenMultiDiff, conflictSet, t, untracked, unstaged, confirmDiscard, confirmStage]
	);
	// 仓库视图模型（分组 / 选择 / 行菜单）
	const view = useScmRepoViewModel({
		t,
		shell,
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
	// 标题栏折叠/展开全部仓库（跨组件事件契约）
	const setAllCollapsed = view.setAllCollapsed;
	useEffect(() => {
		const onCollapseAll = (event: Event) => {
			const detail = (event as CustomEvent<{ collapsed?: boolean }>).detail;
			const collapsed = detail?.collapsed === true;
			setGroupOpen(!collapsed);
			setAllCollapsed(collapsed);
		};
		window.addEventListener('yuna:scm-collapse-all', onCollapseAll);
		return () => window.removeEventListener('yuna:scm-collapse-all', onCollapseAll);
	}, [setAllCollapsed]);
	// 储藏列表状态
	const stashList = useCallback(() => actions.stashList(), [actions]);
	const stash = useScmStashList({ list: stashList });
	// 提交状态（草稿 / 历史 / 诊断 / 动作）
	const commit = useScmMainCommit({
		t,
		shell,
		actions,
		staged,
		unstaged,
		untracked,
		conflicts,
		operation: view.model.operation,
		rebaseCommitMessage: view.repoState?.rebaseCommitMessage,
	});
	// 标题栏动作处理器引用（窗口事件按 rootKey 分发）
	const titleActionRef = useRef({
		toggleBranch: branchState.toggle,
		toggleStash: stash.toggle,
		commit: () => void commit.runAction(commit.commitAction),
		focusChanges: () => view.containerRef.current?.querySelector<HTMLElement>('.ref-scmv-input')?.focus(),
	});
	titleActionRef.current = {
		toggleBranch: branchState.toggle,
		toggleStash: stash.toggle,
		commit: () => void commit.runAction(commit.commitAction),
		focusChanges: () => view.containerRef.current?.querySelector<HTMLElement>('.ref-scmv-input')?.focus(),
	};
	// 标题栏菜单动作（分支/储藏/提交/更改定位）
	useEffect(() => {
		/** 判断事件是否归属主项目 */
		const isMine = (event: Event) => (event as CustomEvent<{ rootKey?: string }>).detail?.rootKey === 'main';
		const onOpenBranch = (event: Event) => {
			if (isMine(event)) {
				titleActionRef.current.toggleBranch();
			}
		};
		const onToggleStash = (event: Event) => {
			if (isMine(event)) {
				titleActionRef.current.toggleStash();
			}
		};
		const onCommit = (event: Event) => {
			if (isMine(event)) {
				titleActionRef.current.commit();
			}
		};
		const onFocusChanges = (event: Event) => {
			if (isMine(event)) {
				titleActionRef.current.focusChanges();
			}
		};
		window.addEventListener('yuna:scm-open-branch', onOpenBranch);
		window.addEventListener('yuna:scm-toggle-stash', onToggleStash);
		window.addEventListener('yuna:scm-commit', onCommit);
		window.addEventListener('yuna:scm-focus-changes', onFocusChanges);
		return () => {
			window.removeEventListener('yuna:scm-open-branch', onOpenBranch);
			window.removeEventListener('yuna:scm-toggle-stash', onToggleStash);
			window.removeEventListener('yuna:scm-commit', onCommit);
			window.removeEventListener('yuna:scm-focus-changes', onFocusChanges);
		};
	}, []);

	/** 更多菜单项 */
	const moreItems = useMemo((): ScmMenuItem[] => {
		const items: ScmMenuItem[] = [];
		// 进行中操作的「中止」入口按操作类型展示
		const operation = view.model.operation;
		const abortEntries: Array<{ key: string; label: string }> = [];
		if (operation === 'merge') {
			abortEntries.push({ key: 'abortMerge', label: t('scm.action.abortMerge') });
		} else if (operation === 'rebase-merge' || operation === 'rebase-apply') {
			abortEntries.push({ key: 'abortRebase', label: t('scm.action.abortRebase') });
		} else if (operation === 'cherry-pick') {
			abortEntries.push({ key: 'abortCherryPick', label: t('scm.action.abortCherryPick') });
		} else if (operation === 'revert') {
			abortEntries.push({ key: 'abortRevert', label: t('scm.action.abortRevert') });
		}
		for (const entry of abortEntries) {
			items.push({
				key: entry.key,
				label: entry.label,
				disabled: actions.busy,
				danger: true,
				onClick: () => actions.abortOperation({ title: entry.label, body: entry.label }),
			});
		}
		items.push(
			{ key: 'stageAll', label: t('scm.stageAll'), disabled: actions.busy, onClick: () => actions.stageAll() },
			{ key: 'unstageAll', label: t('scm.unstageAll'), disabled: actions.busy, onClick: () => actions.unstageAll() },
			{ key: 'pull', label: t('scm.pull'), disabled: actions.busy, onClick: () => actions.pull() },
			{ key: 'push', label: t('scm.push'), disabled: actions.busy, onClick: () => void actions.push() },
			{ key: 'fetch', label: t('scm.fetch'), disabled: actions.busy, onClick: () => actions.fetch() },
			{ key: 'stash', label: t('scm.stash'), disabled: actions.busy, onClick: () => void actions.stash() },
			{ key: 'stashList', label: `${t('scm.stashList')}${stash.open ? ' ✓' : ''}`, onClick: stash.toggle },
			{ key: 'undoCommit', label: t('scm.undoCommit'), disabled: actions.busy, danger: true, onClick: () => actions.undoCommit((msg) => commit.setDraft(msg)) }
		);
		return items;
	}, [t, stash.open, stash.toggle, actions, commit, view.model.operation]);

	/** 主提交动作区状态（合并/变基进行中切换为继续操作） */
	const primary = useMemo(() => {
		const operation = view.model.operation;
		const continueLabel =
			operation === 'merge'
				? t('scm.action.continueMerge')
				: operation === 'rebase-merge' || operation === 'rebase-apply'
					? t('scm.action.continueRebase')
					: null;
		const base = {
			action: commit.commitAction,
			label: commit.commitActionLabel,
			title: commit.commitActionLabel,
			disabled: commit.commitDisabled,
			running: isCommitting,
			canAmend: commit.canAmend,
			canSignoff: true,
			canNoVerify: prefs.allowNoVerifyCommit,
			canPublish: !(sync?.hasUpstream ?? false),
			canCommitAll: staged.length + unstaged.length + untracked.length + conflicts.length > 0,
			onPrimary: () => void commit.runAction(commit.commitAction),
			onCancel: () => void actions.abort(),
			onSelect: commit.handleSelectAction,
			onPublish: () => void actions.push(),
			onSync: () => void actions.sync(),
		};
		if (!continueLabel) {
			return base;
		}
		return {
			...base,
			label: continueLabel,
			title: continueLabel,
			disabled: actions.busy || !view.repoState,
			running: actions.busy,
			onPrimary: () => void actions.continueOperation(),
		};
	}, [commit, isCommitting, sync, actions, staged, unstaged, untracked, conflicts, prefs.allowNoVerifyCommit, view.model.operation, view.repoState, t]);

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
					onGenerate: prefs.showInputActionButton ? () => void commit.generate() : undefined,
					validation: commit.validation,
					historyPrevious: commit.historyPrevious,
					historyNext: commit.historyNext,
					minLines: prefs.inputMinLineCount,
					maxLines: prefs.inputMaxLineCount,
					fontSize: prefs.inputFontSize,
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
				onOpenChange={(resource) => (prefs.openDiffOnClick ? onOpenChange(resource.rel) : onOpenFile(resource.rel))}
				onMiddleClick={view.onMiddleClick}
				emptyLabel={t('app.gitNoChanges')}
				onSelectOnce={(action) => void commit.submitOnce(action)}
				revealRel={revealRel}
				revealToken={revealToken}
				showActionButton={prefs.showActionButton}
				compactFolders={prefs.compactFolders}
				hideRepoHeader={hideRepoHeader}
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
				confirm={confirmStage.modal}
				danger={{
					open: actions.pendingDanger != null,
					title: actions.pendingDanger?.title ?? '',
					body: actions.pendingDanger?.body ?? '',
					okText: actions.pendingDanger?.okText,
					hint: actions.pendingDanger?.hint,
					busy: actions.busy,
					onOk: () => void actions.confirmDanger(),
					onCancel: actions.cancelDanger,
				}}
			/>
			<ScmDiffTextModal {...compare.modal} />
		</div>
	);
}
