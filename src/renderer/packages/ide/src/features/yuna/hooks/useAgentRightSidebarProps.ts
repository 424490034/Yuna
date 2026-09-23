import { useCallback, useMemo, type Dispatch, type SetStateAction } from 'react';
import type { AgentRightSidebarProps } from '../components/sidebar/AgentRightSidebar';
import type { EditorGitPaneProps } from '../components/sidebar/EditorLeftSidebar';

export type UseAgentRightSidebarPropsParams = Omit<AgentRightSidebarProps, 'closeSidebar' | 'openView'> & {
	openAgentRightSidebarView: AgentRightSidebarProps['openView'];
	setAgentRightSidebarOpen: Dispatch<SetStateAction<boolean>>;
	onExplorerOpenFile: (
		rel: string,
		revealLine?: number,
		revealEndLine?: number,
		options?: { diff?: string | null; allowReviewActions?: boolean }
	) => void | Promise<void>;
	/** Git 面板桥接 props（agent 右栏源代码管理复用 editor 的 GitPane） */
	scmPaneBridge: EditorGitPaneProps;
};

export function useAgentRightSidebarProps(p: UseAgentRightSidebarPropsParams): AgentRightSidebarProps {
	const { setAgentRightSidebarOpen, openAgentRightSidebarView, scmPaneBridge, ...rest } = p;

	const closeSidebar = useCallback(() => {
		setAgentRightSidebarOpen(false);
	}, [setAgentRightSidebarOpen]);

	return useMemo(
		() => ({
			open: rest.open,
			view: rest.view,
			hasAgentPlanSidebarContent: rest.hasAgentPlanSidebarContent,
			onOpenBrowserSettings: rest.onOpenBrowserSettings,
			planPreviewTitle: rest.planPreviewTitle,
			planPreviewMarkdown: rest.planPreviewMarkdown,
			planDocumentMarkdown: rest.planDocumentMarkdown,
			planFileRelPath: rest.planFileRelPath,
			planFilePath: rest.planFilePath,
			agentPlanBuildModelId: rest.agentPlanBuildModelId,
			setAgentPlanBuildModelId: rest.setAgentPlanBuildModelId,
			awaitingReply: rest.awaitingReply,
			agentPlanEffectivePlan: rest.agentPlanEffectivePlan,
			onPlanBuild: rest.onPlanBuild,
			planReviewIsBuilt: rest.planReviewIsBuilt,
			agentPlanTodoDoneCount: rest.agentPlanTodoDoneCount,
			agentPlanTodos: rest.agentPlanTodos,
			onPlanAddTodo: rest.onPlanAddTodo,
			planTodoDraftOpen: rest.planTodoDraftOpen,
			planTodoDraftInputRef: rest.planTodoDraftInputRef,
			planTodoDraftText: rest.planTodoDraftText,
			setPlanTodoDraftText: rest.setPlanTodoDraftText,
			onPlanAddTodoSubmit: rest.onPlanAddTodoSubmit,
			onPlanAddTodoCancel: rest.onPlanAddTodoCancel,
			onPlanTodoToggle: rest.onPlanTodoToggle,
			agentFilePreview: rest.agentFilePreview,
			openFileInTab: rest.openFileInTab,
			onAcceptAgentFilePreviewHunk: rest.onAcceptAgentFilePreviewHunk,
			onRevertAgentFilePreviewHunk: rest.onRevertAgentFilePreviewHunk,
			agentFilePreviewBusyPatch: rest.agentFilePreviewBusyPatch,
			teamSession: rest.teamSession,
			onSelectTeamExpert: rest.onSelectTeamExpert,
			workspaceRoot: rest.workspaceRoot,
			onOpenTeamAgentFile: rest.onOpenTeamAgentFile,
			revertedPaths: rest.revertedPaths,
			revertedChangeKeys: rest.revertedChangeKeys,
			agentSession: rest.agentSession,
			currentThreadId: rest.currentThreadId,
			onSelectAgentSession: rest.onSelectAgentSession,
			onSelectAgent: rest.onSelectAgent,
			onSendAgentInput: rest.onSendAgentInput,
			onSubmitAgentUserInput: rest.onSubmitAgentUserInput,
			onWaitAgent: rest.onWaitAgent,
			onResumeAgent: rest.onResumeAgent,
			onCloseAgent: rest.onCloseAgent,
			onOpenAgentTranscript: rest.onOpenAgentTranscript,
			onRefreshAgentSession: rest.onRefreshAgentSession,
			openView: openAgentRightSidebarView,
			closeSidebar,
			scmPaneBridge,
		}),
		[
			closeSidebar,
			openAgentRightSidebarView,
			scmPaneBridge,
			rest.open,
			rest.view,
			rest.hasAgentPlanSidebarContent,
			rest.onOpenBrowserSettings,
			rest.planPreviewTitle,
			rest.planPreviewMarkdown,
			rest.planDocumentMarkdown,
			rest.planFileRelPath,
			rest.planFilePath,
			rest.agentPlanBuildModelId,
			rest.setAgentPlanBuildModelId,
			rest.awaitingReply,
			rest.agentPlanEffectivePlan,
			rest.onPlanBuild,
			rest.planReviewIsBuilt,
			rest.agentPlanTodoDoneCount,
			rest.agentPlanTodos,
			rest.onPlanAddTodo,
			rest.planTodoDraftOpen,
			rest.planTodoDraftInputRef,
			rest.planTodoDraftText,
			rest.setPlanTodoDraftText,
			rest.onPlanAddTodoSubmit,
			rest.onPlanAddTodoCancel,
			rest.onPlanTodoToggle,
			rest.agentFilePreview,
			rest.openFileInTab,
			rest.onAcceptAgentFilePreviewHunk,
			rest.onRevertAgentFilePreviewHunk,
			rest.agentFilePreviewBusyPatch,
			rest.teamSession,
			rest.onSelectTeamExpert,
			rest.workspaceRoot,
			rest.onOpenTeamAgentFile,
			rest.revertedPaths,
			rest.revertedChangeKeys,
			rest.agentSession,
			rest.currentThreadId,
			rest.onSelectAgentSession,
			rest.onSelectAgent,
			rest.onSendAgentInput,
			rest.onSubmitAgentUserInput,
			rest.onWaitAgent,
			rest.onResumeAgent,
			rest.onCloseAgent,
			rest.onOpenAgentTranscript,
			rest.onRefreshAgentSession,
		]
	);
}
