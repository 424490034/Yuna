import { memo } from 'react';
import { ScmSidebarSectionBar } from './ScmSidebarSectionBar';
import { ScmChangeListPane } from './ScmChangeListPane';
import { ScmGraphDock } from './ScmGraphDock';
import { ScmProgressBar } from './ScmProgressBar';
import { ScmContextMenu } from './ScmContextMenu';
import { useScmSidebarSectionState } from './useScmSidebarSectionState';
import type { EditorGitPaneProps } from './editorLeftSidebarTypes';

export type { EditorGitPaneProps };

/** Git 面板：编辑器左栏保活挂载（active 门控参考状态刷新与画布重拉）；agent 右栏按需挂载（默认 active） */
export const EditorLeftSidebarGitPane = memo(function EditorLeftSidebarGitPane({
	active = true,
	shell,
	folders,
	hasShellAndWorkspace,
	onExplorerOpenFile,
	onExplorerReferenceOpenFile,
	setWorkspacePickerOpen,
	onGitActionError,
	onGitActionInfo,
	onOpenScmDiff,
	onOpenScmReferenceDiff,
	onOpenScmMergeEditor,
	onOpenCommitFile,
	onOpenScmMultiDiff,
	activeRel,
	activeRootKey,
}: EditorGitPaneProps & { active?: boolean }) {
	const state = useScmSidebarSectionState({
		active,
		shell,
		folders,
		hasShellAndWorkspace,
		onExplorerOpenFile,
		onExplorerReferenceOpenFile,
		setWorkspacePickerOpen,
		onGitActionError,
		onGitActionInfo,
		onOpenScmDiff,
		onOpenScmReferenceDiff,
		onOpenScmMergeEditor,
		onOpenCommitFile,
		onOpenScmMultiDiff,
		activeRel,
		activeRootKey,
	});
	const { graph, scmViewPrefs } = state;

	return (
		<>
			<ScmSidebarSectionBar
				t={state.t}
				hasShellAndWorkspace={hasShellAndWorkspace}
				viewMode={scmViewPrefs.viewMode}
				sortKey={scmViewPrefs.sortKey}
				onSetViewMode={scmViewPrefs.setViewMode}
				onSetSortKey={scmViewPrefs.setSortKey}
				onRefresh={state.handleRefreshAll}
			/>
			{/* Git 视图顶部进度条：任一需显示进度的写操作进行中即展示（结束 300ms 防抖收起） */}
			{hasShellAndWorkspace ? <ScmProgressBar /> : null}
			<ScmChangeListPane
				t={state.t}
				hasShellAndWorkspace={hasShellAndWorkspace}
				workspace={state.workspace ?? undefined}
				shell={shell}
				mainRepoHidden={state.mainRepoHidden}
				gitUnavailableReason={state.gitUnavailableReason}
				gitLines={state.gitLines}
				gitChangedPaths={state.gitChangedPaths}
				hasRefChanges={state.hasRefChanges}
				main={{
					repoName: state.mainRepoName,
					branch: state.gitBranch,
					staged: state.gitStagedRels,
					unstaged: state.gitUnstagedRels,
					untracked: state.gitUntrackedRels,
					conflicts: state.gitConflictRels,
					pathStatus: state.gitPathStatus,
					branchList: state.gitBranchList,
					branchListCurrent: state.gitBranchListCurrent,
					sync: graph.graphSync,
				}}
				actions={state.scmActions}
				viewMode={scmViewPrefs.viewMode}
				sortKey={scmViewPrefs.sortKey}
				onCheckoutBranch={(name) => void state.scmActions.checkoutBranch(name)}
				onRefresh={state.handleRefreshAll}
				onOpenFile={onExplorerOpenFile}
				onOpenChange={onOpenScmDiff}
				onOpenMergeEditor={(rel) => onOpenScmMergeEditor(rel, 'main')}
				onOpenMultiDiff={(rels) => onOpenScmMultiDiff(rels, 'main')}
				revealRel={scmViewPrefs.autoReveal && activeRootKey === 'main' ? activeRel : undefined}
				reference={state.referenceGroupsProps}
				setWorkspacePickerOpen={setWorkspacePickerOpen}
				onContextMenu={state.onPaneContextMenu}
			/>
			{/* 提交画布固定底部（独立面板分割区域，不随变更列表滚动；折叠头可收起，多仓库点击选择器切换） */}
			{hasShellAndWorkspace ? (
				<ScmGraphDock
					t={state.t}
					active={active}
					shell={shell}
					graphOpen={graph.graphOpen}
					onToggleGraph={graph.handleToggleGraph}
					historyViewMode={scmViewPrefs.historyViewMode}
					onSetHistoryViewMode={scmViewPrefs.setHistoryViewMode}
					graphRepoPickerVisible={graph.graphRepoPickerVisible}
					graphRepos={graph.graphRepos}
					activeGraphRoot={graph.activeGraphRoot}
					onSelectGraphRoot={graph.setGraphRootKey}
					graphRefFilter={scmViewPrefs.graphRefFilter}
					onSetGraphRefFilter={scmViewPrefs.setGraphRefFilter}
					graphRefs={graph.graphRefs}
					onRefsChange={graph.setGraphRefs}
					graphShowIncoming={scmViewPrefs.graphShowIncoming}
					onSetGraphShowIncoming={scmViewPrefs.setGraphShowIncoming}
					graphShowOutgoing={scmViewPrefs.graphShowOutgoing}
					onSetGraphShowOutgoing={scmViewPrefs.setGraphShowOutgoing}
					onRefreshGraph={graph.handleRefreshGraph}
					onActionError={onGitActionError}
					onActionInfo={onGitActionInfo}
					onRefreshGit={state.handleRefreshGit}
					onOpenCommitFile={onOpenCommitFile}
					graphSync={graph.graphSync}
					graphRefreshToken={graph.graphRefreshToken}
					gitLogExpanded={graph.gitLogExpanded}
					onToggleGitLog={graph.handleToggleGitLog}
				/>
			) : null}
			{/* 空白区域右键菜单（存储库可见性 / 树列表切换 / 排序键） */}
			{state.viewMenu ? (
				<ScmContextMenu
					x={state.viewMenu.x}
					y={state.viewMenu.y}
					items={state.viewMenuItems}
					onClose={() => state.setViewMenu(null)}
				/>
			) : null}
		</>
	);
});
