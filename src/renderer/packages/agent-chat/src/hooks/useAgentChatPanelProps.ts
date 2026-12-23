import { useCallback, useMemo, useRef } from 'react';
import type { AgentChatPanelProps } from '../components/panel/AgentChatPanel';
import type { ComposerLineRange } from '../utils/composerSegments';
import { debugLog } from '../utils/debugLog';

type OpenAgentConversationFile = AgentChatPanelProps['onOpenAgentConversationFile'];

export type UseAgentChatPanelPropsParams = Omit<
	AgentChatPanelProps,
	'layout' | 'onOpenWorkspaceFile' | 'onRunCommand' | 'onOpenAgentConversationFile'
> & {
	shell: Window['yunaShell'] | undefined;
	onExplorerOpenFile: (rel: string, lineRange?: ComposerLineRange) => void | Promise<void>;
	onAgentConversationOpenFile: AgentChatPanelProps['onOpenAgentConversationFile'];
};

export function useAgentChatPanelProps({
	shell,
	onExplorerOpenFile,
	onAgentConversationOpenFile,
	...rest
}: UseAgentChatPanelPropsParams): Omit<AgentChatPanelProps, 'layout'> {
	const onExplorerOpenFileRef = useRef(onExplorerOpenFile);
	onExplorerOpenFileRef.current = onExplorerOpenFile;
	const onAgentConversationOpenFileRef = useRef(onAgentConversationOpenFile);
	onAgentConversationOpenFileRef.current = onAgentConversationOpenFile;
	const shellRef = useRef(shell);
	shellRef.current = shell;

	const onOpenWorkspaceFile = useCallback((rel: string, lineRange?: ComposerLineRange) => {
		void onExplorerOpenFileRef.current(rel, lineRange);
	}, []);

	const onRunCommand = useCallback((cmd: string) => {
		shellRef.current?.invoke('terminal:execLine', cmd).catch(console.error);
	}, []);

	const stableOnOpenAgentConversationFile = useCallback(
		async (...args: Parameters<OpenAgentConversationFile>) => {
			await onAgentConversationOpenFileRef.current(...args);
		},
		[]
	);

	// Group 1: Message/Thread state (changes on thread switch or new messages)
	// streaming / streamingThinking / streamingToolPreview / liveAssistantBlocks 均已迁至
	// streamingStore，AgentChatPanel 内部订阅并合成 displayMessages，不再从 props 走，
	// 避免每个 token / tool 事件触发 App 级重渲染。
	const messageGroup = useMemo(() => ({
		persistedMessages: rest.persistedMessages,
		messagesThreadId: rest.messagesThreadId,
		currentId: rest.currentId,
		hasConversation: rest.hasConversation,
		awaitingReply: rest.awaitingReply,
		awaitingAsyncWork: rest.awaitingAsyncWork,
		continuationNotice: rest.continuationNotice,
		lastTurnUsage: rest.lastTurnUsage,
		agentPlanSummaryCard: rest.agentPlanSummaryCard,
		agentSession: rest.agentSession,
		onSelectAgentSession: rest.onSelectAgentSession,
		showScrollToBottomButton: rest.showScrollToBottomButton,
		scrollMessagesToBottom: rest.scrollMessagesToBottom,
		scheduleMessagesScrollToBottom: rest.scheduleMessagesScrollToBottom,
		registerProgrammaticBottomScrollWrite: rest.registerProgrammaticBottomScrollWrite,
		autoScrollEnabled: rest.autoScrollEnabled,
	}), [
		rest.persistedMessages, rest.messagesThreadId,
		rest.currentId,
		rest.hasConversation, rest.awaitingReply, rest.awaitingAsyncWork,
		rest.continuationNotice,
		rest.lastTurnUsage,
		rest.agentPlanSummaryCard, rest.agentSession, rest.onSelectAgentSession,
		rest.showScrollToBottomButton,
		rest.scrollMessagesToBottom, rest.scheduleMessagesScrollToBottom,
		rest.registerProgrammaticBottomScrollWrite,
		rest.autoScrollEnabled,
	]);

	// Group 2: Composer state (输入片段已迁至外部 store，本组仅在模式/重发态变化时刷新)
	const composerGroup = useMemo(() => ({
		composerMode: rest.composerMode,
		composerSendReady: rest.composerSendReady,
		sharedComposerProps: rest.sharedComposerProps,
		resendFromUserIndex: rest.resendFromUserIndex,
		onStartInlineResend: rest.onStartInlineResend,
		inlineResendRootRef: rest.inlineResendRootRef,
		onChatPanelDropFiles: rest.onChatPanelDropFiles,
	}), [
		rest.composerMode, rest.composerSendReady, rest.sharedComposerProps,
		rest.resendFromUserIndex,
		rest.onStartInlineResend, rest.inlineResendRootRef, rest.onChatPanelDropFiles,
	]);

	// Group 3: Agent action/review state (changes on agent actions)
	const actionGroup = useMemo(() => ({
		pendingAgentPatches: rest.pendingAgentPatches,
		agentReviewBusy: rest.agentReviewBusy,
		onApplyAgentPatchOne: rest.onApplyAgentPatchOne,
		onApplyAgentPatchesAll: rest.onApplyAgentPatchesAll,
		onDiscardAgentReview: rest.onDiscardAgentReview,
		planQuestion: rest.planQuestion,
		onPlanQuestionSubmit: rest.onPlanQuestionSubmit,
		onPlanQuestionSkip: rest.onPlanQuestionSkip,
		userInputRequest: rest.userInputRequest,
		onUserInputSubmit: rest.onUserInputSubmit,
		wizardPending: rest.wizardPending,
		setWizardPending: rest.setWizardPending,
		executeSkillCreatorSend: rest.executeSkillCreatorSend,
		executeRuleWizardSend: rest.executeRuleWizardSend,
		executeSubagentWizardSend: rest.executeSubagentWizardSend,
		mistakeLimitRequest: rest.mistakeLimitRequest,
		respondMistakeLimit: rest.respondMistakeLimit,
		firstChunkGateRequest: rest.firstChunkGateRequest,
		respondFirstChunkGate: rest.respondFirstChunkGate,
		agentPlanEffectivePlan: rest.agentPlanEffectivePlan,
		editorPlanReviewDismissed: rest.editorPlanReviewDismissed,
		planFileRelPath: rest.planFileRelPath,
		planFilePath: rest.planFilePath,
		defaultModel: rest.defaultModel,
		modelPickerItems: rest.modelPickerItems,
		planReviewIsBuilt: rest.planReviewIsBuilt,
		onPlanBuild: rest.onPlanBuild,
		onPlanReviewClose: rest.onPlanReviewClose,
		onPlanTodoToggle: rest.onPlanTodoToggle,
		toolApprovalRequest: rest.toolApprovalRequest,
		respondToolApproval: rest.respondToolApproval,
		cfgApprovalRequest: rest.cfgApprovalRequest,
		respondCfgApproval: rest.respondCfgApproval,
		cfgApprovalSubmitting: rest.cfgApprovalSubmitting,
		onAllowAlwaysToolApproval: rest.onAllowAlwaysToolApproval,
		snapshotPaths: rest.snapshotPaths,
		revertableSnapshotPaths: rest.revertableSnapshotPaths,
		revertNotice: rest.revertNotice,
		onDismissRevertNotice: rest.onDismissRevertNotice,
		onKeepTurnEdits: rest.onKeepTurnEdits,
		onRevertTurnEdits: rest.onRevertTurnEdits,
		turnReviewBusy: rest.turnReviewBusy,
		onOpenAiChangesTurn: rest.onOpenAiChangesTurn,
		onKeepFileEdit: rest.onKeepFileEdit,
		onRevertFileEdit: rest.onRevertFileEdit,
		onQueueActionFeedback: rest.onQueueActionFeedback,
		onStopAwaitingAsyncWork: rest.onStopAwaitingAsyncWork,
	}), [
		rest.pendingAgentPatches, rest.agentReviewBusy,
		rest.onApplyAgentPatchOne, rest.onApplyAgentPatchesAll, rest.onDiscardAgentReview,
		rest.planQuestion, rest.onPlanQuestionSubmit, rest.onPlanQuestionSkip,
		rest.userInputRequest, rest.onUserInputSubmit,
		rest.wizardPending, rest.setWizardPending,
		rest.executeSkillCreatorSend, rest.executeRuleWizardSend, rest.executeSubagentWizardSend,
		rest.mistakeLimitRequest, rest.respondMistakeLimit,
		rest.firstChunkGateRequest, rest.respondFirstChunkGate,
		rest.agentPlanEffectivePlan, rest.editorPlanReviewDismissed,
		rest.planFileRelPath, rest.planFilePath,
		rest.defaultModel, rest.modelPickerItems, rest.planReviewIsBuilt,
		rest.onPlanBuild, rest.onPlanReviewClose, rest.onPlanTodoToggle,
		rest.toolApprovalRequest, rest.respondToolApproval, rest.onAllowAlwaysToolApproval, rest.snapshotPaths,
		rest.cfgApprovalRequest, rest.respondCfgApproval, rest.cfgApprovalSubmitting,
		rest.revertableSnapshotPaths, rest.revertNotice, rest.onDismissRevertNotice,
		rest.onKeepTurnEdits, rest.onRevertTurnEdits, rest.turnReviewBusy, rest.onOpenAiChangesTurn,
		rest.onKeepFileEdit, rest.onRevertFileEdit, rest.onQueueActionFeedback,
		rest.onStopAwaitingAsyncWork,
	]);

	// Group 4: Stable/rarely-changing props (refs, t, workspace info)
	const stableGroup = useMemo(() => ({
		t: rest.t,
		workspace: rest.workspace,
		workspaceBasename: rest.workspaceBasename,
		knownSlashCommands: rest.knownSlashCommands,
		dismissedFiles: rest.dismissedFiles,
		revertedFiles: rest.revertedFiles,
		revertedChangeKeys: rest.revertedChangeKeys,
		messagesViewportRef: rest.messagesViewportRef,
		messagesTrackRef: rest.messagesTrackRef,
		onMessagesScroll: rest.onMessagesScroll,
		streamStartedAtRef: rest.streamStartedAtRef,
		firstTokenAtRef: rest.firstTokenAtRef,
		thoughtSecondsByThread: rest.thoughtSecondsByThread,
	}), [
		rest.t, rest.workspace, rest.workspaceBasename, rest.knownSlashCommands,
		rest.dismissedFiles,
		rest.revertedFiles, rest.revertedChangeKeys,
		rest.messagesViewportRef, rest.messagesTrackRef, rest.onMessagesScroll,
		rest.streamStartedAtRef, rest.firstTokenAtRef,
		rest.thoughtSecondsByThread,
	]);

	// Final combined memo — only recomputes when a group-level reference changes
	const prevGroupsRef = useRef<{
		m: typeof messageGroup;
		c: typeof composerGroup;
		a: typeof actionGroup;
		s: typeof stableGroup;
	} | null>(null);
	const result = useMemo(
		() => {
			if (import.meta.env.DEV) {
				const p = prevGroupsRef.current;
				if (p) {
					const reasons: string[] = [];
					if (p.m !== messageGroup) reasons.push('message');
					if (p.c !== composerGroup) reasons.push('composer');
					if (p.a !== actionGroup) reasons.push('action');
					if (p.s !== stableGroup) reasons.push('stable');
					debugLog(
						`[perf] useAgentChatPanelProps memo recomputed: messages=${messageGroup.persistedMessages.length}, thread=${messageGroup.messagesThreadId}` +
							(reasons.length ? ` (groups: ${reasons.join(', ')})` : '')
					);
				} else {
					debugLog(
						`[perf] useAgentChatPanelProps memo recomputed: messages=${messageGroup.persistedMessages.length}, thread=${messageGroup.messagesThreadId}`
					);
				}
				prevGroupsRef.current = { m: messageGroup, c: composerGroup, a: actionGroup, s: stableGroup };
			}
			return {
				...messageGroup,
				...composerGroup,
				...actionGroup,
				...stableGroup,
				teamSession: rest.teamSession,
				teamTurns: rest.teamTurns,
				composerTopSlot: rest.composerTopSlot,
				onSelectTeamExpert: rest.onSelectTeamExpert,
				onTeamPlanApprove: rest.onTeamPlanApprove,
				onTeamPlanReject: rest.onTeamPlanReject,
				onRetryFailedAssistant: rest.onRetryFailedAssistant,
				onRetryTurn: rest.onRetryTurn,
				onContinueTurn: rest.onContinueTurn,
				onReloadThreadMessages: rest.onReloadThreadMessages,
				onOpenThread: rest.onOpenThread,
				onRefreshThreads: rest.onRefreshThreads,
				onOpenWorkspaceFile,
				onOpenAgentConversationFile: stableOnOpenAgentConversationFile,
				onRunCommand,
				onAskInSideConversation: rest.onAskInSideConversation,
				onOpenAsyncJobs: rest.onOpenAsyncJobs,
				onAddSelectionToComposer: rest.onAddSelectionToComposer,
			};
		},
		[
			messageGroup,
			composerGroup,
			actionGroup,
			stableGroup,
			rest.teamSession,
			rest.teamTurns,
			rest.composerTopSlot,
			rest.onSelectTeamExpert,
			rest.onTeamPlanApprove,
			rest.onTeamPlanReject,
			rest.onRetryFailedAssistant,
			rest.onRetryTurn,
			rest.onContinueTurn,
			rest.onReloadThreadMessages,
			rest.onOpenThread,
			rest.onRefreshThreads,
			onOpenWorkspaceFile,
			stableOnOpenAgentConversationFile,
			onRunCommand,
			rest.onAskInSideConversation,
			rest.onOpenAsyncJobs,
			rest.onAddSelectionToComposer,
		]
	);

	return result;
}
