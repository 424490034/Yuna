import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { useGitOperationRunning } from '../../hooks/useGitCommandLog';
import { useScmViewPrefs } from '../../hooks/useScmViewPrefs';
import { ScmContextMenu, type ScmMenuItem } from './ScmContextMenu';
import { ScmChangesView } from './scm/ScmChangesView';
import type { ReferenceScmGroupProps, ScmRepoGroupHandlers, ScmRepoRowHandlers } from './scm/scmGroupTypes';
import { buildSections } from './scm/scmGroupUtils';
import { ScmGroupModals } from './scm/ScmGroupModals';
import { useScmRepoViewModel } from './scm/useScmRepoViewModel';
import { useScmReferenceCommit } from './scm/useScmReferenceCommit';
import { useScmReferenceBranchList } from './scm/useScmReferenceBranchList';
import { useScmStashList } from './scm/useScmStashList';
import { useScmRevealToken } from './scm/useScmTreeSelection';
import { useScmGroupConfirm } from './scm/useScmGroupConfirm';
import { normalizeScmRel } from './scm/scmGroupActions';
import { ScmRefBranchList } from './scm/ScmRefBranchList';
import { ScmStashList } from './scm/ScmStashList';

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
	viewMode,
	sortKey,
	onOpenMultiDiff,
	revealRel,
	sync,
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

	// 四分区列表（与主项目 parseGitStatusZ 规则同源推导）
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

	/** 拉取分支列表 */
	const listBranches = useCallback(() => actions.listBranches(folder.rootKey), [actions, folder.rootKey]);
	/** 检出分支 */
	const checkoutBranch = useCallback((name: string) => void actions.checkoutBranch(folder.rootKey, name), [actions, folder.rootKey]);
	// 分支列表状态
	const branchState = useScmReferenceBranchList({ list: listBranches, checkout: checkoutBranch });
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
			onReveal: (rel) => reveal(rel, folder.rootKey),
			onStage: (rel) => void actions.stageFile(folder.rootKey, rel),
			onUnstage: (rel) => void actions.unstage(folder.rootKey, rel),
			onDiscard: (rel) => {
				const untracked = sections.untrackedRels.some((item) => normalizeScmRel(item) === normalizeScmRel(rel));
				if (!confirmDiscard) {
					void actions.discardFile(folder.rootKey, rel);
					return;
				}
				confirm.requestDiscard(rel, untracked);
			},
		}),
		[onOpenFile, onOpenChange, onOpenMergeEditor, copyPath, reveal, actions, folder.rootKey, sections, confirmDiscard, confirm]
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
	});

	/** 更多菜单项 */
	const moreItems = useMemo(
		(): ScmMenuItem[] => [
			{ key: 'stageAll', label: t('scm.stageAll'), disabled: busy, onClick: () => void actions.stageAll(folder.rootKey) },
			{ key: 'unstageAll', label: t('scm.unstageAll'), disabled: busy, onClick: () => void actions.unstageAll(folder.rootKey) },
			{ key: 'pull', label: t('scm.pull'), disabled: busy, onClick: () => void actions.pull(folder.rootKey) },
			{ key: 'push', label: t('scm.push'), disabled: busy, onClick: () => void actions.push(folder.rootKey) },
			{ key: 'fetch', label: t('scm.fetch'), disabled: busy, onClick: () => void actions.fetch(folder.rootKey) },
			{ key: 'stash', label: t('scm.stash'), disabled: busy, onClick: () => void actions.stash(folder.rootKey) },
			{ key: 'stashList', label: `${t('scm.stashList')}${stash.open ? ' ✓' : ''}`, onClick: stash.toggle },
			{ key: 'undoCommit', label: t('scm.undoCommit'), danger: true, disabled: busy, onClick: () => actions.undoCommit(folder.rootKey, (msg) => commit.setDraft(msg)) },
		],
		[t, busy, actions, folder.rootKey, stash.open, stash.toggle, commit]
	);

	/** 主提交动作区状态（参考根缺少发布与修补探测，省略对应动作） */
	const primary = useMemo(
		() => ({
			action: commit.commitAction,
			label: commit.commitActionLabel,
			title: commit.commitActionLabel,
			disabled: commit.commitDisabled,
			running: isCommitting,
			canAmend: false,
			canSignoff: true,
			canNoVerify: prefs.allowNoVerifyCommit,
			canPublish: false,
			onPrimary: () => void commit.runAction(commit.commitAction),
			onCancel: () => void actions.abort(folder.rootKey),
			onSelect: commit.handleSelectAction,
			onPublish: () => void actions.push(folder.rootKey),
			onSync: () => void actions.sync(folder.rootKey),
		}),
		[commit, isCommitting, actions, folder.rootKey, prefs.allowNoVerifyCommit]
	);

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
				onRefresh={branchState.reload}
				onMoreRepo={(event) => setMoreMenu({ x: event.clientX, y: event.clientY })}
				onCheckoutBranch={branchState.toggle}
				onSync={() => void actions.sync(folder.rootKey)}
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
				onOpenChange={(resource) =>
					prefs.openDiffOnClick ? onOpenChange(resource.rel, folder.rootKey) : onOpenFile(resource.rel, folder.rootKey)
				}
				onMiddleClick={view.onMiddleClick}
				emptyLabel={t('app.gitNoChanges')}
				onSelectOnce={(action) => void commit.submitOnce(action)}
				revealRel={revealRel}
				revealToken={revealToken}
				showActionButton={prefs.showActionButton}
				compactFolders={prefs.compactFolders}
			/>
			{branchState.open ? (
				<ScmRefBranchList
					loading={branchState.loading}
					branches={branchState.branches}
					current={branchState.current}
					loadingLabel={t('common.loading')}
					onSelect={branchState.select}
				/>
			) : null}
			{stash.open ? (
				<ScmStashList
					items={stash.items}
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
					open: actions.pendingDanger?.rootKey === folder.rootKey,
					title: actions.pendingDanger?.title ?? '',
					body: actions.pendingDanger?.body ?? '',
					busy,
					onOk: () => void actions.confirmDanger(),
					onCancel: actions.cancelDanger,
				}}
			/>
		</div>
	);
});
