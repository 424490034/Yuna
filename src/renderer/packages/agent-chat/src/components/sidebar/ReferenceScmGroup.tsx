import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { useGitOperationRunning } from '../../hooks/useGitCommandLog';
import { useScmViewPrefs } from '../../hooks/useScmViewPrefs';
import { notifyScmError } from '../../hooks/useScmErrorToast';
import { ScmContextMenu, type ScmMenuItem } from './ScmContextMenu';
import { ScmChangesView, type ScmChangesPrimaryState } from './scm/ScmChangesView';
import type { ReferenceScmGroupProps, ScmRepoGroupHandlers, ScmRepoRowHandlers } from './scm/scmGroupTypes';
import { buildSections } from './scm/scmGroupUtils';
import { ScmGroupModals } from './scm/ScmGroupModals';
import { ScmStashMessageModal } from './scm/ScmStashMessageModal';
import { useScmRepoViewModel } from './scm/useScmRepoViewModel';
import { useScmReferenceCommit } from './scm/useScmReferenceCommit';
import { useScmReferenceBranchList } from './scm/useScmReferenceBranchList';
import { useScmRemoteBranchList } from './scm/useScmRemoteBranchList';
import { useScmStashList } from './scm/useScmStashList';
import { useScmRevealToken } from './scm/useScmTreeSelection';
import { useScmGroupConfirm } from './scm/useScmGroupConfirm';
import { buildScmDiscardFileCopy, normalizeScmRel } from './scm/scmGroupActions';
import { ScmBranchQuickPick } from './scm/ScmBranchQuickPick';
import { ScmStashList } from './scm/ScmStashList';
import { useScmStashView } from './scm/hooks/useScmStashView';
import { ScmDiffTextModal } from './scm/compare/ScmDiffTextModal';
import { useScmCompareWithWorkspace } from './scm/compare/useScmCompareWithWorkspace';

/** 本地危险操作确认态（回收站丢弃 / 操作中止） */
interface LocalScmDanger {
	title: string;
	body: string;
	okText?: string;
	hint?: string;
	run: () => Promise<unknown>;
}

export type { ReferenceScmActions } from './scm/scmGroupTypes';

/** 参考项目 SCM 分组（多仓库形态） */
export const ReferenceScmGroup = memo(function ReferenceScmGroup({
	folder,
	shell,
	paths,
	pathStatus,
	isRepo,
	busy,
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
}: ReferenceScmGroupProps) {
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
	// 该根操作进行中判定
	const isCommitting = useGitOperationRunning(folder.rootKey)('commit');
	// 本地写操作进行中（回收站丢弃 / 继续与中止操作）
	const [localBusy, setLocalBusy] = useState(false);
	// 储藏消息弹窗开关
	const [stashOpen, setStashOpen] = useState(false);
	// 本地危险操作确认态
	const [localDanger, setLocalDanger] = useState<LocalScmDanger | null>(null);
	// 组件是否仍挂载（异步写操作完成后避免更新已卸载组件）
	const mountedRef = useRef(true);
	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	// 四分区列表（与主项目 parseGitStatusZ 规则同口径推导）
	const sections = useMemo(() => buildSections(paths, pathStatus), [paths, pathStatus]);
	// 冲突路径集合（暂存拦截用）
	const conflictSet = useMemo(() => new Set(sections.conflictRels.map(normalizeScmRel)), [sections.conflictRels]);
	// 本地确认（丢弃 / 暂存冲突）
	const confirm = useScmGroupConfirm({
		t,
		busy,
		discard: (rel) => actions.discardFile(folder.rootKey, rel),
		stage: (rels) => actions.stageFiles(folder.rootKey, rels),
	});
	// 工作区比较弹窗（单文件只读差异，按该根通道取数）
	const compare = useScmCompareWithWorkspace({ shell, rootKey: folder.rootKey, t });
	// 储藏内容查看（只读差异弹窗，按该根通道取数）
	const stashView = useScmStashView({ shell, rootKey: folder.rootKey, t });

	/** 本地写操作执行：busy 门 + 失败提示 + 通知父层刷新该根状态 */
	const runLocal = useCallback(
		async (fn: () => Promise<{ ok?: boolean; error?: string; message?: string; detail?: string }>): Promise<boolean> => {
			if (!shell || localBusy) {
				return false;
			}
			setLocalBusy(true);
			try {
				const r = await fn();
				if (r?.ok !== true) {
					notifyScmError({ ...r, rootKey: folder.rootKey });
					return false;
				}
				if (typeof window !== 'undefined') {
					window.dispatchEvent(new CustomEvent<{ rootKey: string }>('yuna:scm-refresh-root', { detail: { rootKey: folder.rootKey } }));
				}
				return true;
			} catch (error) {
				notifyScmError({
					error: error instanceof Error ? error.message : String(error),
					message: t('app.commitGenericError'),
					rootKey: folder.rootKey,
				});
				return false;
			} finally {
				if (mountedRef.current) {
					setLocalBusy(false);
				}
			}
		},
		[shell, localBusy, folder.rootKey, t]
	);

	/** 未跟踪文件丢弃到回收站（确认文案沿用删除语义） */
	const requestDiscardUntracked = useCallback(
		(rels: readonly string[], copy: { body: string; okText?: string; hint?: string }) => {
			if (!shell) {
				return;
			}
			const exec = () =>
				runLocal(() => shell.invoke('git:discardUntracked', { rels: [...rels] }, folder.rootKey) as Promise<{ ok?: boolean }>);
			if (!confirmDiscard) {
				void exec();
				return;
			}
			setLocalDanger({
				title: t('scm.discardConfirmTitle'),
				body: copy.body,
				okText: copy.okText,
				hint: copy.hint,
				run: exec,
			});
		},
		[shell, folder.rootKey, confirmDiscard, runLocal, t]
	);

	/** 继续/中止当前仓库操作 */
	const runOperation = useCallback(
		(action: 'git:continueOperation' | 'git:abortOperation') =>
			runLocal(() => shell!.invoke(action, folder.rootKey) as Promise<{ ok?: boolean; error?: string; message?: string }>),
		[runLocal, shell, folder.rootKey]
	);

	/** 请求中止进行中的操作（先确认） */
	const requestAbort = useCallback(
		(label: string) => {
			setLocalDanger({ title: label, body: label, run: () => runOperation('git:abortOperation') });
		},
		[runOperation]
	);

	/** 拉取分支列表 */
	const listBranches = useCallback(() => actions.listBranches(folder.rootKey), [actions, folder.rootKey]);
	/** 检出分支 */
	const checkoutBranch = useCallback((name: string) => void actions.checkoutBranch(folder.rootKey, name), [actions, folder.rootKey]);
	// 分支列表状态
	const branchState = useScmReferenceBranchList({ list: listBranches, checkout: checkoutBranch });
	// 远程分支列表（弹框打开时拉取，与本地分支分组展示）
	const remoteBranchState = useScmRemoteBranchList({
		shell,
		rootKey: folder.rootKey,
		open: branchState.open,
	});
	// 变更分区（视图模型与提交范围共用）
	const currentBranch = branchState.current;
	const status = useMemo(
		() => ({ branch: currentBranch || sync?.branch || '', ...sections, pathStatus }),
		[currentBranch, sync, sections, pathStatus]
	);
	// 行级回调
	const rowHandlers = useMemo<ScmRepoRowHandlers>(
		() => ({
			onOpenFile: (rel) => onOpenFile(rel, folder.rootKey),
			onOpenChange: (rel) => onOpenChange(rel, folder.rootKey),
			onOpenMergeEditor: (rel) => onOpenMergeEditor(rel, folder.rootKey),
			onCopyPath: (rel) => copyPath(rel, folder.rootKey),
			onReveal: (rel) => revealInOs(rel, folder.rootKey),
			onRevealInExplorer: (rel) => reveal(rel, folder.rootKey),
			onOpenFileHead: onOpenFileHead ? (rel) => onOpenFileHead(rel, folder.rootKey) : undefined,
			onOpenFileHistory: onOpenFileHistory ? (rel) => onOpenFileHistory(rel, folder.rootKey) : undefined,
			onCompareWithWorkspace: shell ? compare.openCompare : undefined,
			onStage: (rel) => void actions.stageFile(folder.rootKey, rel),
			onUnstage: (rel) => void actions.unstage(folder.rootKey, rel),
			// info 未跟踪文件写入该根 .gitignore（沿用 runLocal 收口：busy 门 + toast + 根刷新广播）
			onAddToGitignore: (rels) =>
				void runLocal(() => shell!.invoke('git:addToGitignore', { rels: [...rels] }, folder.rootKey) as Promise<{ ok?: boolean }>),
			onDiscard: (rel) => {
				const untracked = sections.untrackedRels.some((item) => normalizeScmRel(item) === normalizeScmRel(rel));
				// 未跟踪文件优先走回收站删除通道
				if (untracked && shell) {
					requestDiscardUntracked([rel], buildScmDiscardFileCopy(t, rel, true));
					return;
				}
				if (!confirmDiscard) {
					void actions.discardFile(folder.rootKey, rel);
					return;
				}
				confirm.requestDiscard(rel, untracked);
			},
		}),
		[onOpenFile, onOpenChange, onOpenMergeEditor, copyPath, reveal, revealInOs, onOpenFileHead, onOpenFileHistory, compare.openCompare, actions, folder.rootKey, sections, confirmDiscard, confirm, shell, requestDiscardUntracked, runLocal, t]
	);
	// 分组级回调（丢弃全部能力缺失，省略）
	const groupHandlers = useMemo<ScmRepoGroupHandlers>(
		() => ({
			onStageFiles: (rels) => {
				const conflictRels = rels.filter((rel) => conflictSet.has(normalizeScmRel(rel)));
				if (conflictRels.length === rels.length && rels.length > 0) {
					confirm.requestStageConflicts(rels);
					return;
				}
				void actions.stageFiles(folder.rootKey, rels);
			},
			onUnstageAll: () => void actions.unstageAll(folder.rootKey),
			onStageAll: () => void actions.stageAll(folder.rootKey),
			onOpenMultiDiff: onOpenMultiDiff ? (rels) => onOpenMultiDiff(rels, folder.rootKey) : undefined,
		}),
		[actions, folder.rootKey, onOpenMultiDiff, conflictSet, confirm]
	);
	// 仓库视图模型（分组 / 选择 / 行菜单）
	const view = useScmRepoViewModel({
		t,
		shell,
		busy,
		rootKey: folder.rootKey,
		name: folder.name,
		isRepo: isRepo !== false,
		status,
		sync,
		revealRel,
		rowHandlers,
		groupHandlers,
	});
	// 储藏列表状态
	const stashList = useCallback(() => actions.stashList(folder.rootKey), [actions, folder.rootKey]);
	const stash = useScmStashList({ list: stashList });

	/** 提交储藏：携带可选消息，等待写操作结束后关闭弹窗 */
	const submitStash = useCallback(
		async (message: string) => {
			await actions.stash(folder.rootKey, message);
			setStashOpen(false);
		},
		[actions, folder.rootKey]
	);

	/** 关闭储藏消息弹窗（不执行储藏） */
	const cancelStash = useCallback(() => setStashOpen(false), []);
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
	// 提交状态（草稿 / 历史 / 诊断 / 动作）
	const commit = useScmReferenceCommit({
		t,
		shell,
		rootKey: folder.rootKey,
		actions,
		paths,
		stagedCount: sections.stagedRels.length,
		busy,
		operation: view.model.operation,
		rebaseCommitMessage: view.repoState?.rebaseCommitMessage,
	});
	// 标题栏动作处理器引用（窗口事件按 rootKey 分发）
	const titleActionRef = useRef({
		toggleBranch: branchState.toggle,
		createBranch: () => undefined,
		toggleStash: stash.toggle,
		stash: (): void => undefined,
		commit: () => commit.requestAction(commit.commitAction),
		focusChanges: () => view.containerRef.current?.querySelector<HTMLElement>('.ref-scmv-input')?.focus(),
	});
	titleActionRef.current = {
		toggleBranch: branchState.toggle,
		createBranch: () => {
			// 该根分支列表仅支持检出：未展开时展开，已展开保持现状
			if (!branchState.open) {
				branchState.toggle();
			}
		},
		toggleStash: stash.toggle,
		stash: () => setStashOpen(true),
		commit: () => commit.requestAction(commit.commitAction),
		focusChanges: () => view.containerRef.current?.querySelector<HTMLElement>('.ref-scmv-input')?.focus(),
	};
	// 标题栏菜单动作（分支/储藏/提交/更改定位）
	useEffect(() => {
		/** 判断事件是否归属当前参考根 */
		const isMine = (event: Event) => (event as CustomEvent<{ rootKey?: string }>).detail?.rootKey === folder.rootKey;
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
		const onStash = (event: Event) => {
			if (isMine(event)) {
				titleActionRef.current.stash();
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
		window.addEventListener('yuna:scm-create-branch', onCreateBranch);
		window.addEventListener('yuna:scm-toggle-stash', onToggleStash);
		window.addEventListener('yuna:scm-stash', onStash);
		window.addEventListener('yuna:scm-commit', onCommit);
		window.addEventListener('yuna:scm-focus-changes', onFocusChanges);
		return () => {
			window.removeEventListener('yuna:scm-open-branch', onOpenBranch);
			window.removeEventListener('yuna:scm-create-branch', onCreateBranch);
			window.removeEventListener('yuna:scm-toggle-stash', onToggleStash);
			window.removeEventListener('yuna:scm-stash', onStash);
			window.removeEventListener('yuna:scm-commit', onCommit);
			window.removeEventListener('yuna:scm-focus-changes', onFocusChanges);
		};
	}, [folder.rootKey]);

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
				disabled: busy || localBusy,
				danger: true,
				onClick: () => requestAbort(entry.label),
			});
		}
		items.push(
			{ key: 'stageAll', label: t('scm.stageAll'), disabled: busy, onClick: () => void actions.stageAll(folder.rootKey) },
			{ key: 'unstageAll', label: t('scm.unstageAll'), disabled: busy, onClick: () => void actions.unstageAll(folder.rootKey) },
			{ key: 'pull', label: t('scm.pull'), disabled: busy, onClick: () => void actions.pull(folder.rootKey) },
			{ key: 'push', label: t('scm.push'), disabled: busy, onClick: () => void actions.push(folder.rootKey) },
			{ key: 'fetch', label: t('scm.fetch'), disabled: busy, onClick: () => void actions.fetch(folder.rootKey) },
			{ key: 'stash', label: t('scm.stash'), disabled: busy, onClick: () => setStashOpen(true) },
			{ key: 'stashList', label: `${t('scm.stashList')}${stash.open ? ' ✓' : ''}`, onClick: stash.toggle },
			{ key: 'undoCommit', label: t('scm.undoCommit'), danger: true, disabled: busy, onClick: () => actions.undoCommit(folder.rootKey, (msg) => commit.setDraft(msg)) }
		);
		return items;
	}, [t, busy, localBusy, actions, folder.rootKey, stash.open, stash.toggle, commit, view.model.operation, requestAbort]);

	/** 主提交动作区状态（合并/变基进行中切换为继续操作） */
	const primary = useMemo<ScmChangesPrimaryState>(() => {
		const operation = view.model.operation;
		const disabled = busy || localBusy;
		const hasUpstream = sync?.hasUpstream ?? false;
		const ahead = sync?.ahead ?? 0;
		const behind = sync?.behind ?? 0;
		const hasSyncDelta = ahead > 0 || behind > 0;
		// 同步文案与提示附带落后/领先计数（落后在前）
		const syncLabel = `${t('scm.action.syncChanges')}${behind > 0 ? ` ${behind}↓` : ''}${ahead > 0 ? ` ${ahead}↑` : ''}`;
		// 发布提示附带分支名
		const branchName = currentBranch || sync?.branch || '';
		const publishTitle = branchName
			? `${t('scm.action.publishBranch')} "${branchName}"`
			: t('scm.action.publishBranch');
		const isMerge = operation === 'merge';
		const isRebase = operation === 'rebase-merge' || operation === 'rebase-apply';
		const continueLabel = isMerge
			? t('scm.action.continueMerge')
			: isRebase
				? t('scm.action.continueRebase')
				: null;
		if (continueLabel) {
			return {
				kind: isMerge ? ('continueMerge' as const) : ('continueRebase' as const),
				label: continueLabel,
				title: continueLabel,
				icon: 'check' as const,
				action: commit.commitAction,
				disabled: disabled || !view.repoState,
				commitDisabled: true,
				running: disabled,
				canAmend: false,
				onPrimary: () => void runOperation('git:continueOperation'),
				onCancel: () => void actions.abort(folder.rootKey),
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
				canAmend: false,
				// 分离态只做普通提交，不沿用记忆的推送/同步动作
				onPrimary: () => {
					if (commit.smartCommitBlocked) {
						commit.requestAction('commit');
						return;
					}
					void commit.submit();
				},
				onCancel: () => void actions.abort(folder.rootKey),
				onSelect: commit.handleSelectAction,
				smartCommitPrompt: commit.smartCommitPrompt,
			};
		}
		if (paths.length > 0) {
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
				canAmend: false,
				onPrimary: () => commit.requestAction(commit.commitAction),
				onCancel: () => void actions.abort(folder.rootKey),
				onSelect: commit.handleSelectAction,
				smartCommitPrompt: commit.smartCommitPrompt,
			};
		}
		if (!hasUpstream) {
			return {
				kind: 'publish' as const,
				label: t('scm.action.publishBranch'),
				title: publishTitle,
				icon: 'cloudUpload' as const,
				action: commit.commitAction,
				disabled,
				commitDisabled: true,
				running: disabled,
				canAmend: false,
				onPrimary: () => void actions.push(folder.rootKey),
				onCancel: () => void actions.abort(folder.rootKey),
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
				disabled,
				commitDisabled: true,
				running: disabled,
				canAmend: false,
				onPrimary: () => void actions.sync(folder.rootKey),
				onCancel: () => void actions.abort(folder.rootKey),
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
			canAmend: false,
			onPrimary: () => commit.requestAction(commit.commitAction),
			onCancel: () => void actions.abort(folder.rootKey),
			onSelect: commit.handleSelectAction,
			smartCommitPrompt: commit.smartCommitPrompt,
		};
	}, [
		commit,
		currentBranch,
		isCommitting,
		actions,
		folder.rootKey,
		paths,
		sync,
		busy,
		localBusy,
		view.model.operation,
		view.model.isDetached,
		view.repoState,
		runOperation,
		t,
	]);

	/** 非 git 仓库根：仅展示灰态文案 */
	if (isRepo === false) {
		return (
			<div className="ref-scm-ref-group">
				<div className="ref-scm-group-head">
					<span className="ref-scm-group-name" title={folder.name}>
						{folder.name}
					</span>
					<span className="ref-scm-not-repo">{t('app.scmNotARepo')}</span>
				</div>
			</div>
		);
	}

	return (
		<div className={`ref-scm-ref-group${alwaysShowActions ? ' ref-scm-show-actions' : ''}`} ref={view.containerRef}>
			<ScmChangesView
				model={view.model}
				repoCollapsed={!groupOpen}
				onToggleRepo={() => setGroupOpen(!groupOpen)}
				onMoreRepo={(event) => setMoreMenu({ x: event.clientX, y: event.clientY })}
				onCheckoutBranch={branchState.toggle}
				onSync={() => void actions.sync(folder.rootKey)}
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
				onOpenChange={(resource) =>
					prefs.openDiffOnClick ? onOpenChange(resource.rel, folder.rootKey) : onOpenFile(resource.rel, folder.rootKey)
				}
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
				loading={branchState.loading}
				branches={branchState.branches}
				remoteBranches={remoteBranchState.remoteBranches}
				current={branchState.current}
				loadingLabel={t('common.loading')}
				onSelect={branchState.select}
				onSelectRemote={(name) => {
					branchState.toggle();
					void actions.checkoutRemoteBranch(folder.rootKey, name);
				}}
				onClose={branchState.toggle}
			/>
			{stash.open ? (
				<ScmStashList
					items={stash.items}
					viewingIndex={stashView.loading ? stashView.target?.index ?? null : null}
					onView={(index, message) => stashView.openStash({ index, message })}
					onPop={(index) => void actions.stashPop(folder.rootKey, index)}
					onDrop={(index, message) => actions.stashDrop(folder.rootKey, index, message)}
				/>
			) : null}
			{moreMenu ? <ScmContextMenu x={moreMenu.x} y={moreMenu.y} items={moreItems} onClose={() => setMoreMenu(null)} /> : null}
			{view.rowMenu ? (
				<ScmContextMenu x={view.rowMenu.x} y={view.rowMenu.y} items={view.rowMenuItems} onClose={view.closeRowMenu} />
			) : null}
			<ScmGroupModals
				confirm={confirm.modal}
				danger={{
					open: localDanger != null || actions.pendingDanger?.rootKey === folder.rootKey,
					title: localDanger?.title ?? actions.pendingDanger?.title ?? '',
					body: localDanger?.body ?? actions.pendingDanger?.body ?? '',
					okText: localDanger?.okText,
					hint: localDanger?.hint,
					busy: busy || localBusy,
					onOk: () => {
						if (localDanger) {
							const run = localDanger.run;
							setLocalDanger(null);
							void run();
							return;
						}
						void actions.confirmDanger();
					},
					onCancel: () => {
						if (localDanger) {
							setLocalDanger(null);
							return;
						}
						actions.cancelDanger();
					},
				}}
			/>
			<ScmStashMessageModal open={stashOpen} busy={busy || localBusy} onSubmit={submitStash} onCancel={cancelStash} />
			<ScmDiffTextModal {...compare.modal} />
			<ScmDiffTextModal {...stashView.modal} />
		</div>
	);
});
