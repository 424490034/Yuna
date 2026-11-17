import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { ScmContextMenu, type ScmMenuItem } from './ScmContextMenu';
import { useGitOperationRunning } from '../../hooks/useGitCommandLog';
import { useScmViewPrefs } from '../../hooks/useScmViewPrefs';
import { ScmChangesView, type ScmChangesPrimaryState } from './scm/ScmChangesView';
import { ScmGroupModals } from './scm/ScmGroupModals';
import { ScmStashMessageModal } from './scm/ScmStashMessageModal';
import type { ScmMainGroupProps, ScmRepoGroupHandlers, ScmRepoRowHandlers } from './scm/scmGroupTypes';
import { useScmRepoViewModel } from './scm/useScmRepoViewModel';
import { useScmMainCommit } from './scm/useScmMainCommit';
import { useScmMainBranchList } from './scm/useScmMainBranchList';
import { useScmRemoteBranchList } from './scm/useScmRemoteBranchList';
import { useScmStashList } from './scm/useScmStashList';
import { useScmRevealToken } from './scm/useScmTreeSelection';
import { useScmGroupConfirm } from './scm/useScmGroupConfirm';
import { buildScmDiscardAllCopy, buildScmDiscardFileCopy, normalizeScmRel } from './scm/scmGroupActions';
import { ScmBranchQuickPick } from './scm/ScmBranchQuickPick';
import { ScmStashList } from './scm/ScmStashList';
import { useScmStashView } from './scm/hooks/useScmStashView';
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
	onOpenFile,
	onOpenChange,
	onOpenMergeEditor,
	copyPath,
	reveal,
	revealInOs,
	onOpenFileHead,
	onOpenFileHistory,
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
	// 储藏消息弹窗开关
	const [stashOpen, setStashOpen] = useState(false);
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
			onReveal: revealInOs,
			onRevealInExplorer: reveal,
			onOpenFileHead,
			// info 主项目根固定 main：行回调单参透传，props 双参保持与参考组一致的接线形态
			onOpenFileHistory: onOpenFileHistory ? (rel) => onOpenFileHistory(rel, 'main') : undefined,
			onCompareWithWorkspace: shell ? compare.openCompare : undefined,
			onStage: (rel) => void actions.stageFile(rel),
			onUnstage: (rel) => void actions.unstage(rel),
			// info 未跟踪文件写入 .gitignore（走写动作统一收口：busy 门 + toast + 刷新广播）
			onAddToGitignore: (rels) => void actions.addToGitignore(rels),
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
		[onOpenFile, onOpenChange, onOpenMergeEditor, copyPath, reveal, revealInOs, onOpenFileHead, onOpenFileHistory, compare.openCompare, shell, actions, t, untrackedSet, confirmDiscard]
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
	// 远程分支列表（弹框打开时拉取，与本地分支分组展示）
	const remoteBranchState = useScmRemoteBranchList({ shell, rootKey: 'main', open: branchState.open });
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
	// 储藏内容查看（只读差异弹窗）
	const stashView = useScmStashView({ shell, rootKey: 'main', t });

	/** 提交储藏：携带可选消息，等待写操作结束后关闭弹窗 */
	const submitStash = useCallback(
		async (message: string) => {
			await actions.stash(message);
			setStashOpen(false);
		},
		[actions]
	);

	/** 关闭储藏消息弹窗（不执行储藏） */
	const cancelStash = useCallback(() => setStashOpen(false), []);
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
	// 标题栏提交命令（VS Code More Actions 提交子菜单）
	type ScmTitleCommitCommand = 'commit' | 'amend' | 'signoff' | 'noVerify' | 'commitAll' | 'undo';
	// 标题栏动作处理器引用（窗口事件按 rootKey 分发）
	const titleActionRef = useRef({
		toggleBranch: branchState.toggle,
		createBranch: branchState.requestNewFocus,
		toggleStash: stash.toggle,
		focusChanges: () => view.containerRef.current?.querySelector<HTMLElement>('.ref-scmv-input')?.focus(),
		command: (_command: ScmTitleCommitCommand) => undefined,
		stageAll: () => undefined,
		unstageAll: () => undefined,
		discardAll: () => undefined,
		stash: (): void => undefined,
	});
	titleActionRef.current = {
		toggleBranch: branchState.toggle,
		createBranch: branchState.requestNewFocus,
		toggleStash: stash.toggle,
		focusChanges: () => view.containerRef.current?.querySelector<HTMLElement>('.ref-scmv-input')?.focus(),
		command: (command) => {
			switch (command) {
				case 'amend':
					void commit.submit({ amend: true });
					break;
				case 'signoff':
					void commit.submitOnce('commitSignoff');
					break;
				case 'noVerify':
					void commit.submitOnce('commitNoVerify');
					break;
				case 'commitAll':
					void commit.submitOnce('commitAll');
					break;
				case 'undo':
					void actions.undoCommit((message) => commit.setDraft(message));
					break;
				default:
					commit.requestAction(commit.commitAction);
					break;
			}
		},
		stageAll: () => void actions.stageAll(),
		unstageAll: () => void actions.unstageAll(),
		discardAll: () => {
			const copy = buildScmDiscardAllCopy(t, unstaged.length + untracked.length, false);
			void actions.discardAll(copy, !confirmDiscard);
		},
		stash: () => setStashOpen(true),
	};
	// 标题栏菜单动作（分支/储藏/提交/更改/批量操作）
	useEffect(() => {
		/** 判断事件是否归属主项目 */
		const isMine = (event: Event) => (event as CustomEvent<{ rootKey?: string }>).detail?.rootKey === 'main';
		const onOpenBranch = (event: Event) => {
			if (isMine(event)) {
				titleActionRef.current.toggleBranch();
			}
		};
		const onCreateBranch = (event: Event) => {
			if (isMine(event)) {
				titleActionRef.current.createBranch();
			}
		};
		const onToggleStash = (event: Event) => {
			if (isMine(event)) {
				titleActionRef.current.toggleStash();
			}
		};
		const onCommit = (event: Event) => {
			if (isMine(event)) {
				const command = (event as CustomEvent<{ command?: ScmTitleCommitCommand }>).detail?.command ?? 'commit';
				titleActionRef.current.command(command);
			}
		};
		const onFocusChanges = (event: Event) => {
			if (isMine(event)) {
				titleActionRef.current.focusChanges();
			}
		};
		const onStageAll = (event: Event) => {
			if (isMine(event)) {
				titleActionRef.current.stageAll();
			}
		};
		const onUnstageAll = (event: Event) => {
			if (isMine(event)) {
				titleActionRef.current.unstageAll();
			}
		};
		const onDiscardAll = (event: Event) => {
			if (isMine(event)) {
				titleActionRef.current.discardAll();
			}
		};
		const onStash = (event: Event) => {
			if (isMine(event)) {
				titleActionRef.current.stash();
			}
		};
		window.addEventListener('yuna:scm-open-branch', onOpenBranch);
		window.addEventListener('yuna:scm-create-branch', onCreateBranch);
		window.addEventListener('yuna:scm-toggle-stash', onToggleStash);
		window.addEventListener('yuna:scm-commit', onCommit);
		window.addEventListener('yuna:scm-focus-changes', onFocusChanges);
		window.addEventListener('yuna:scm-stage-all', onStageAll);
		window.addEventListener('yuna:scm-unstage-all', onUnstageAll);
		window.addEventListener('yuna:scm-discard-all', onDiscardAll);
		window.addEventListener('yuna:scm-stash', onStash);
		return () => {
			window.removeEventListener('yuna:scm-open-branch', onOpenBranch);
			window.removeEventListener('yuna:scm-create-branch', onCreateBranch);
			window.removeEventListener('yuna:scm-toggle-stash', onToggleStash);
			window.removeEventListener('yuna:scm-commit', onCommit);
			window.removeEventListener('yuna:scm-focus-changes', onFocusChanges);
			window.removeEventListener('yuna:scm-stage-all', onStageAll);
			window.removeEventListener('yuna:scm-unstage-all', onUnstageAll);
			window.removeEventListener('yuna:scm-discard-all', onDiscardAll);
			window.removeEventListener('yuna:scm-stash', onStash);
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
			{ key: 'stash', label: t('scm.stash'), disabled: actions.busy, onClick: () => setStashOpen(true) },
			{ key: 'stashList', label: `${t('scm.stashList')}${stash.open ? ' ✓' : ''}`, onClick: stash.toggle },
			{ key: 'undoCommit', label: t('scm.undoCommit'), disabled: actions.busy, danger: true, onClick: () => actions.undoCommit((msg) => commit.setDraft(msg)) }
		);
		return items;
	}, [t, stash.open, stash.toggle, actions, commit, view.model.operation]);

	/** 主提交动作区状态：按 VS Code 顺序选择继续/提交/发布/同步 */
	const primary = useMemo<ScmChangesPrimaryState>(() => {
		const operation = view.model.operation;
		const changeCount = staged.length + unstaged.length + untracked.length + conflicts.length;
		const hasUpstream = sync?.hasUpstream ?? false;
		const ahead = sync?.ahead ?? 0;
		const behind = sync?.behind ?? 0;
		const hasSyncDelta = ahead > 0 || behind > 0;
		// 同步文案与提示附带落后/领先计数（落后在前）
		const syncLabel = `${t('scm.action.syncChanges')}${behind > 0 ? ` ${behind}↓` : ''}${ahead > 0 ? ` ${ahead}↑` : ''}`;
		// 发布提示附带分支名
		const publishTitle = branch ? `${t('scm.action.publishBranch')} "${branch}"` : t('scm.action.publishBranch');
		const isMerge = operation === 'merge';
		const isRebase = operation === 'rebase-merge' || operation === 'rebase-apply';
		const continueLabel = isMerge
			? t('scm.action.continueMerge')
			: isRebase
				? t('scm.action.continueRebase')
				: null;
		// 进行中的合并/变基优先展示继续操作
		if (continueLabel) {
			return {
				kind: isMerge ? ('continueMerge' as const) : ('continueRebase' as const),
				label: continueLabel,
				title: continueLabel,
				icon: 'check' as const,
				action: commit.commitAction,
				disabled: actions.busy || !view.repoState || conflicts.length > 0,
				commitDisabled: true,
				running: actions.busy || isCommitting,
				canAmend: commit.canAmend,
				onPrimary: () => void actions.continueOperation(),
				onCancel: () => void actions.abort(),
				onSelect: commit.handleSelectAction,
			};
		}
		// 分离头指针 / 标签态：主按钮固定为提交，抑制发布与同步
		if (view.model.isDetached) {
			return {
				kind: 'commitDetached' as const,
				label: t('scm.commit'),
				title: t('scm.commit'),
				icon: 'check' as const,
				action: commit.commitAction,
				disabled: commit.commitDisabled,
				commitDisabled: commit.commitDisabled,
				running: isCommitting,
				canAmend: commit.canAmend,
				// 分离态只做普通提交，不沿用记忆的推送/同步动作
				onPrimary: () => {
					if (commit.smartCommitBlocked) {
						commit.requestAction('commit');
						return;
					}
					void commit.submit();
				},
				onCancel: () => void actions.abort(),
				onSelect: commit.handleSelectAction,
				smartCommitPrompt: commit.smartCommitPrompt,
			};
		}
		// 有变更时主按钮承载记忆的提交动作
		if (changeCount > 0) {
			const icon = commit.commitAction === 'commitPush' ? 'arrowUp' : commit.commitAction === 'commitSync' ? 'sync' : 'check';
			return {
				kind: commit.commitAction,
				label: commit.commitActionLabel,
				title: commit.commitActionLabel,
				icon: icon as 'check' | 'arrowUp' | 'sync',
				action: commit.commitAction,
				disabled: commit.commitDisabled,
				commitDisabled: commit.commitDisabled,
				running: isCommitting,
				canAmend: commit.canAmend,
				onPrimary: () => commit.requestAction(commit.commitAction),
				onCancel: () => void actions.abort(),
				onSelect: commit.handleSelectAction,
				smartCommitPrompt: commit.smartCommitPrompt,
			};
		}
		// 无变更：发布分支 → 同步更改 → 禁用提交
		if (!hasUpstream) {
			return {
				kind: 'publish' as const,
				label: t('scm.action.publishBranch'),
				title: publishTitle,
				icon: 'cloudUpload' as const,
				action: commit.commitAction,
				disabled: actions.busy,
				commitDisabled: true,
				running: actions.busy,
				canAmend: commit.canAmend,
				onPrimary: () => void actions.push(),
				onCancel: () => void actions.abort(),
				onSelect: commit.handleSelectAction,
			};
		}
		if (hasSyncDelta) {
			return {
				kind: 'sync' as const,
				label: syncLabel,
				title: syncLabel,
				icon: 'sync' as const,
				action: commit.commitAction,
				disabled: actions.busy,
				commitDisabled: true,
				running: actions.busy,
				canAmend: commit.canAmend,
				onPrimary: () => void actions.sync(),
				onCancel: () => void actions.abort(),
				onSelect: commit.handleSelectAction,
			};
		}
		return {
			kind: 'commit' as const,
			label: t('scm.commit'),
			title: t('scm.commit'),
			icon: 'check' as const,
			action: commit.commitAction,
			disabled: true,
			commitDisabled: true,
			running: isCommitting,
			canAmend: commit.canAmend,
			onPrimary: () => commit.requestAction(commit.commitAction),
			onCancel: () => void actions.abort(),
			onSelect: commit.handleSelectAction,
			smartCommitPrompt: commit.smartCommitPrompt,
		};
	}, [commit, branch, isCommitting, sync, actions, staged, unstaged, untracked, conflicts, view.model.operation, view.model.isDetached, view.repoState, t]);

	return (
		<div className={`ref-scm-main-group${alwaysShowActions ? ' ref-scm-show-actions' : ''}`} ref={view.containerRef}>
			<ScmChangesView
				model={view.model}
				repoCollapsed={!groupOpen}
				onToggleRepo={() => setGroupOpen(!groupOpen)}
				onMoreRepo={(event) => setMoreMenu({ x: event.clientX, y: event.clientY })}
				onCheckoutBranch={branchState.toggle}
				onSync={() => void actions.sync()}
				input={{
					value: commit.draft,
					onChange: commit.setDraft,
					onCommit: () => commit.requestAction(commit.commitAction),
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
				revealRel={revealRel}
				revealToken={revealToken}
				showActionButton={prefs.showActionButton}
				compactFolders={prefs.compactFolders}
				openDiffOnClick={prefs.openDiffOnClick}
				hideRepoHeader={hideRepoHeader}
			/>
			<ScmBranchQuickPick
				open={branchState.open}
				branches={branchList}
				remoteBranches={remoteBranchState.remoteBranches}
				current={branchListCurrent || branch || ''}
				onSelect={branchState.select}
				onSelectRemote={(name) => {
					branchState.close();
					void actions.checkoutRemoteBranch(name);
				}}
				onClose={branchState.close}
				onContextMenu={branchState.openMenu}
				renaming={branchState.renaming}
				onRenameChange={branchState.changeRename}
				onRenameSubmit={() => void branchState.submitRename()}
				onRenameCancel={branchState.cancelRename}
				newDraft={branchState.newDraft}
				newPlaceholder={t('scm.newBranchPlaceholder')}
				onNewDraftChange={branchState.changeNewDraft}
				onNewSubmit={() => branchState.submitNewBranch()}
				focusNewToken={branchState.newFocusToken}
				onNewFocused={branchState.consumeNewFocus}
				keyboardDisabled={branchState.menu !== null}
			/>
			{stash.open ? (
				<ScmStashList
					items={stash.items}
					viewingIndex={stashView.loading ? stashView.target?.index ?? null : null}
					onView={(index, message) => stashView.openStash({ index, message })}
					onPop={(index) => void actions.stashPop(index)}
					onDrop={(index, message) => actions.stashDrop(index, message)}
				/>
			) : null}
			{moreMenu ? <ScmContextMenu x={moreMenu.x} y={moreMenu.y} items={moreItems} onClose={() => setMoreMenu(null)} /> : null}
			{branchState.menu ? (
				<ScmContextMenu
					x={branchState.menu.x}
					y={branchState.menu.y}
					items={branchState.menuItems}
					onClose={branchState.closeMenu}
					zIndex={20100}
				/>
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
			<ScmStashMessageModal open={stashOpen} busy={actions.busy} onSubmit={submitStash} onCancel={cancelStash} />
			<ScmDiffTextModal {...compare.modal} />
			<ScmDiffTextModal {...stashView.modal} />
		</div>
	);
}
