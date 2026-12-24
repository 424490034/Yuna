/** useExplorerActionsWiring — 资源管理器动作集接线（主树动作集 + 参考树工厂依赖 + 按 tab 取动作集） */

import { useCallback, useMemo } from 'react';
import type { EditorTab } from '../../../../../agent-chat/src/components/editor/EditorTabBar';
import type { WorkspaceExplorerActions } from '../../../../../agent-chat/src/explorer/types';
import { MAIN_ROOT_KEY } from '../../../../../agent-chat/src/utils/workspaceFolders';
import {
	buildWorkspaceExplorerActions,
	useWorkspaceExplorerActions,
	type UseWorkspaceExplorerActionsParams,
	type WorkspaceExplorerActionDeps,
} from '../../../../../agent-chat/src/hooks/useWorkspaceExplorerActions';

/** 资源管理器动作集接线返回值 */
export type ExplorerActionsWiringResult = {
	/** 主树动作集 */
	workspaceExplorerActions: WorkspaceExplorerActions | null;
	/** 参考树动作集工厂依赖 */
	referenceActionDeps: WorkspaceExplorerActionDeps;
	/** 按活动标签归属根取动作集 */
	actionsForActiveTab: (tab: EditorTab | undefined) => WorkspaceExplorerActions | null;
};

/** 资源管理器动作集接线 */
export function useExplorerActionsWiring(
	params: UseWorkspaceExplorerActionsParams,
): ExplorerActionsWiringResult {
	/** 主树动作集 */
	const workspaceExplorerActions = useWorkspaceExplorerActions(params);

	/** 参考树动作集工厂依赖包 */
	const referenceActionDeps = useMemo<WorkspaceExplorerActionDeps>(
		() =>
			({
				shell: params.shell as NonNullable<Window['yunaShell']>,
				workspace: params.workspace,
				t: params.t,
				flashComposerAttachErr: params.flashComposerAttachErr,
				flashComposerInfo: params.flashComposerInfo,
				folders: params.folders,
				openFileInTab: params.openFileInTab,
				setOpenTabs: params.setOpenTabs,
				activeTabId: params.activeTabId,
				setActiveTabId: params.setActiveTabId,
				filePath: params.filePath,
				setFilePath: params.setFilePath,
				setEditorValue: params.setEditorValue,
				setEditorInlineDiffByPath: params.setEditorInlineDiffByPath,
				appendEditorTerminal: params.appendEditorTerminal,
				setEditorTerminalVisible: params.setEditorTerminalVisible,
				setLayoutMode: params.setLayoutMode,
				setComposerSegments: params.setComposerSegments,
				composerRichBottomRef: params.composerRichBottomRef,
				composerRichHeroRef: params.composerRichHeroRef,
				refreshThreads: params.refreshThreads,
				loadMessages: params.loadMessages,
				setCurrentId: params.setCurrentId,
				setLastTurnUsage: params.setLastTurnUsage,
				setAwaitingReply: params.setAwaitingReply,
				setStreamingThreadId: params.setStreamingThreadId,
				setStreaming: params.setStreaming,
				setStreamingThinking: params.setStreamingThinking,
				clearStreamingToolPreviewNow: params.clearStreamingToolPreviewNow,
				resetLiveAgentBlocks: params.resetLiveAgentBlocks,
				streamStartedAtRef: params.streamStartedAtRef,
				firstTokenAtRef: params.firstTokenAtRef,
				setParsedPlan: params.setParsedPlan,
				setPlanFilePath: params.setPlanFilePath,
				setPlanFileRelPath: params.setPlanFileRelPath,
				setInlineResendSegments: params.setInlineResendSegments,
				setResendFromUserIndex: params.setResendFromUserIndex,
				refreshGit: params.refreshGit,
				incrementalNaming: params.incrementalNaming,
				copyPathSeparator: params.copyPathSeparator,
				copyRelativePathSeparator: params.copyRelativePathSeparator,
				readonlyInclude: params.readonlyInclude,
				readonlyExclude: params.readonlyExclude,
			}) as WorkspaceExplorerActionDeps,
		[
			params.shell,
			params.workspace,
			params.t,
			params.flashComposerAttachErr,
			params.flashComposerInfo,
			params.folders,
			params.openFileInTab,
			params.setOpenTabs,
			params.activeTabId,
			params.setActiveTabId,
			params.filePath,
			params.setFilePath,
			params.setEditorValue,
			params.setEditorInlineDiffByPath,
			params.appendEditorTerminal,
			params.setEditorTerminalVisible,
			params.setLayoutMode,
			params.setComposerSegments,
			params.composerRichBottomRef,
			params.composerRichHeroRef,
			params.refreshThreads,
			params.loadMessages,
			params.setCurrentId,
			params.setLastTurnUsage,
			params.setAwaitingReply,
			params.setStreamingThreadId,
			params.setStreaming,
			params.setStreamingThinking,
			params.clearStreamingToolPreviewNow,
			params.resetLiveAgentBlocks,
			params.streamStartedAtRef,
			params.firstTokenAtRef,
			params.setParsedPlan,
			params.setPlanFilePath,
			params.setPlanFileRelPath,
			params.setInlineResendSegments,
			params.setResendFromUserIndex,
			params.refreshGit,
			params.incrementalNaming,
			params.copyPathSeparator,
			params.copyRelativePathSeparator,
			params.readonlyInclude,
			params.readonlyExclude,
		],
	);

	/** 按活动标签归属根取动作集（参考根现场构造；主根共用已建动作集） */
	const actionsForActiveTab = useCallback(
		(tab: EditorTab | undefined) => {
			if (!tab) {
				return null;
			}
			return tab.rootKey && tab.rootKey !== MAIN_ROOT_KEY
				? buildWorkspaceExplorerActions({ ...referenceActionDeps, rootKey: tab.rootKey })
				: workspaceExplorerActions;
		},
		[referenceActionDeps, workspaceExplorerActions],
	);

	return useMemo(
		() => ({ workspaceExplorerActions, referenceActionDeps, actionsForActiveTab }),
		[workspaceExplorerActions, referenceActionDeps, actionsForActiveTab],
	);
}
