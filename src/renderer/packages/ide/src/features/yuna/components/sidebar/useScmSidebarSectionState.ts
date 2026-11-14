import { useCallback, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import {
	useAppShellChromeCore,
	useAppShellGitActions,
	useAppShellGitFiles,
	useAppShellGitMeta,
	useAppShellWorkspace,
} from '../shell/appShellContexts';
import { classifyGitUnavailableReason, type GitUnavailableReason } from '../../utils/gitAvailability';
import { useReferenceGitActions } from '../../hooks/useReferenceGitActions';
import { useScmWriteActions } from '../../hooks/useScmWriteActions';
import { useScmViewPrefs } from '../../hooks/useScmViewPrefs';
import type { ScmMenuItem } from './ScmContextMenu';
import type { ScmReferenceGroupsProps } from './ScmReferenceGroups';
import { buildScmViewMenuItems } from './scmSidebarUtils';
import { useScmGraphState } from './useScmGraphState';
import { useScmStatusRefresh } from './useScmStatusRefresh';
import type { EditorGitPaneProps } from './editorLeftSidebarTypes';

/** 源代码管理分节状态入参（侧栏公共桥接 props + 激活态） */
export type UseScmSidebarSectionStateParams = EditorGitPaneProps & { active: boolean };

/** 源代码管理分节状态与动作（状态刷新、视图偏好、右键菜单、参考组、提交画布） */
export function useScmSidebarSectionState({
	active,
	shell,
	folders,
	hasShellAndWorkspace,
	onExplorerReferenceOpenFile,
	onOpenScmReferenceDiff,
	onOpenScmMergeEditor,
	onOpenScmMultiDiff,
	activeRel,
	activeRootKey,
}: UseScmSidebarSectionStateParams) {
	const { t } = useAppShellChromeCore();
	const { workspace } = useAppShellWorkspace();
	const { refreshGit, refreshReferenceStatus } = useAppShellGitActions();
	const { gitLines, gitStatusOk, diffLoading, gitBranch, gitBranchList, gitBranchListCurrent } = useAppShellGitMeta();
	const {
		gitChangedPaths,
		gitPathStatus,
		diffPreviews,
		loadGitDiffPreviews,
		referenceChangedPaths,
		referenceIsRepo,
		referencePathStatus,
		referenceSyncStatus,
		gitStagedRels,
		gitUnstagedRels,
		gitUntrackedRels,
		gitConflictRels,
		gitSync,
	} = useAppShellGitFiles();
	// info SCM 写操作（暂存/取消/丢弃/pull/fetch/提交/撤销/stash/分支管理）：rootKey 缺省主项目
	const scmActions = useScmWriteActions({ shell, t, refreshGit });
	// info 参考组 SCM 写操作（暂存/提交/推送/切分支）：按 rootKey 透传 gitRpc 多根通道
	const referenceGit = useReferenceGitActions({ shell, t, refreshStatus: refreshReferenceStatus });
	// info SCM 视图偏好（树/列表、排序键、仓库可见性；模块级 store + 持久化，多实例共享）
	const scmViewPrefs = useScmViewPrefs();
	// 空白区域右键菜单锚点（null = 收起）
	const [viewMenu, setViewMenu] = useState<{ x: number; y: number } | null>(null);

	// 参考项目列表（SCM 分组：主项目组 + 逐参考组，多根 SCM 语义）；失联 folder 跳过
	const referenceFolders = useMemo(
		() => folders.filter((f) => f.kind === 'reference' && f.exists !== false),
		[folders]
	);
	// 参考项目可见列表（过滤被视图偏好隐藏的仓库）
	const visibleReferenceFolders = useMemo(
		() => referenceFolders.filter((ref) => !scmViewPrefs.hiddenRepos.includes(ref.rootKey)),
		[referenceFolders, scmViewPrefs.hiddenRepos]
	);
	// 主项目仓库是否被隐藏
	const mainRepoHidden = scmViewPrefs.hiddenRepos.includes('main');
	// 主项目显示名（主项目仓库行折叠头展示，与参考仓库行同级同构）
	const mainRepoName = workspace ? (workspace.split(/[\\/]/).filter(Boolean).pop() ?? 'main') : 'main';

	useScmStatusRefresh({
		active,
		hasShellAndWorkspace,
		referenceFolders,
		workspace,
		gitStatusOk,
		gitChangedPaths,
		diffPreviews,
		diffLoading,
		loadGitDiffPreviews,
		refreshGit,
		refreshReferenceStatus,
	});

	const graph = useScmGraphState({
		mainRepoName,
		referenceFolders,
		referenceIsRepo,
		gitSync,
		referenceSyncStatus,
	});

	const gitUnavailableReason: GitUnavailableReason = gitStatusOk ? 'none' : classifyGitUnavailableReason(gitLines[0]);
	const hasRefChanges = visibleReferenceFolders.some((ref) => (referenceChangedPaths[ref.rootKey] ?? []).length > 0);

	/** 主项目 + 全部参考根状态刷新（顶栏与组头同语义） */
	const handleRefreshAll = useCallback(() => {
		void refreshGit();
		for (const ref of referenceFolders) {
			void refreshReferenceStatus(ref.rootKey);
		}
	}, [refreshGit, refreshReferenceStatus, referenceFolders]);

	/** 画布操作完成后刷新 git 状态 */
	const handleRefreshGit = useCallback(() => {
		void refreshGit();
	}, [refreshGit]);

	/** 空白区域右键：目标落在可交互元素/行/组头上时交由各自的菜单处理，仅空白处弹视图与排序菜单 */
	const onPaneContextMenu = useCallback((e: ReactMouseEvent) => {
		const target = e.target as HTMLElement;
		if (
			target.closest(
				'button, input, textarea, .ref-scm-row, .ref-scm-tree-dir-row, .ref-scm-head, .ref-scm-repo-row, .ref-scm-group-head, .ref-scm-section-head, .ref-scm-branch-item-row, .ref-scm-branch-item',
			)
		) {
			return;
		}
		e.preventDefault();
		setViewMenu({ x: e.clientX, y: e.clientY });
	}, []);

	/** 空白区域右键菜单项：存储库子菜单 + 视图模式 + 排序键 */
	const viewMenuItems = useMemo((): ScmMenuItem[] => {
		return buildScmViewMenuItems({
			t,
			graphRepos: graph.graphRepos,
			hiddenRepos: scmViewPrefs.hiddenRepos,
			viewMode: scmViewPrefs.viewMode,
			sortKey: scmViewPrefs.sortKey,
			alwaysShowActions: scmViewPrefs.alwaysShowActions,
			autoReveal: scmViewPrefs.autoReveal,
			toggleRepoVisibility: scmViewPrefs.toggleRepoVisibility,
			setViewMode: scmViewPrefs.setViewMode,
			setSortKey: scmViewPrefs.setSortKey,
			setAlwaysShowActions: scmViewPrefs.setAlwaysShowActions,
			setAutoReveal: scmViewPrefs.setAutoReveal,
		});
	}, [t, graph.graphRepos, scmViewPrefs]);

	/** 参考仓库分组数据（多根 SCM：逐参考组） */
	const referenceGroupsProps = useMemo<ScmReferenceGroupsProps>(
		() => ({
			shell,
			folders,
			referenceFolders: visibleReferenceFolders,
			changedPaths: referenceChangedPaths,
			pathStatus: referencePathStatus,
			isRepo: referenceIsRepo,
			syncStatus: referenceSyncStatus,
			actions: referenceGit,
			viewMode: scmViewPrefs.viewMode,
			sortKey: scmViewPrefs.sortKey,
			autoReveal: scmViewPrefs.autoReveal,
			activeRel,
			activeRootKey,
			onOpenFile: onExplorerReferenceOpenFile,
			onOpenChange: onOpenScmReferenceDiff,
			onOpenMergeEditor: onOpenScmMergeEditor,
			onOpenMultiDiff: onOpenScmMultiDiff,
		}),
		[
			shell,
			folders,
			visibleReferenceFolders,
			referenceChangedPaths,
			referencePathStatus,
			referenceIsRepo,
			referenceSyncStatus,
			referenceGit,
			scmViewPrefs.viewMode,
			scmViewPrefs.sortKey,
			scmViewPrefs.autoReveal,
			activeRel,
			activeRootKey,
			onExplorerReferenceOpenFile,
			onOpenScmReferenceDiff,
			onOpenScmMergeEditor,
			onOpenScmMultiDiff,
		]
	);

	return {
		t,
		workspace,
		scmViewPrefs,
		scmActions,
		viewMenu,
		setViewMenu,
		viewMenuItems,
		onPaneContextMenu,
		handleRefreshAll,
		handleRefreshGit,
		referenceGroupsProps,
		graph,
		mainRepoHidden,
		mainRepoName,
		gitUnavailableReason,
		gitLines,
		gitChangedPaths,
		hasRefChanges,
		gitBranch,
		gitStagedRels,
		gitUnstagedRels,
		gitUntrackedRels,
		gitConflictRels,
		gitPathStatus,
		gitBranchList,
		gitBranchListCurrent,
	};
}
