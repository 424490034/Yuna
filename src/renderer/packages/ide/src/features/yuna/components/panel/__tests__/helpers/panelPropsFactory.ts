// info AgentChatPanel 必填 props 工厂：面板单测共享（不含 jest mock）
import { createRef } from 'react';
import { createTranslate } from '../../../../i18n';
import type { AgentChatPanelProps } from '../../AgentChatPanel';

/** 构造面板必填 props：业务回调统一空实现 */
export function buildPanelProps(): AgentChatPanelProps {
	const noop = () => undefined;
	const divRef = () => createRef<HTMLDivElement>();
	return {
		t: createTranslate('zh-CN'), hasConversation: true, persistedMessages: [],
		messagesThreadId: 'thread-1', currentId: 'thread-1',
		messagesViewportRef: divRef(), messagesTrackRef: divRef(), inlineResendRootRef: divRef(),
		onMessagesScroll: noop, awaitingReply: false,
		streamStartedAtRef: createRef<number>(), firstTokenAtRef: createRef<number>(),
		thoughtSecondsByThread: {}, lastTurnUsage: null,
		composerMode: 'ask', workspace: null, workspaceBasename: '', knownSlashCommands: [],
		revertedFiles: new Set<string>(), revertedChangeKeys: new Set<string>(),
		resendFromUserIndex: null, inlineResendSegments: [], setInlineResendSegments: noop,
		composerSegments: [], setComposerSegments: noop, canSendComposer: false, canSendInlineResend: false,
		sharedComposerProps: {
			composerRichHeroRef: divRef(), composerRichBottomRef: divRef(), composerRichInlineRef: divRef(),
			plusAnchorHeroRef: divRef(), plusAnchorBottomRef: divRef(), plusAnchorInlineRef: divRef(),
			modelPillHeroRef: divRef(), modelPillBottomRef: divRef(), modelPillInlineRef: divRef(),
			composerMode: 'ask', hasConversation: true,
			composerPlaceholder: 'placeholder', followUpComposerPlaceholder: 'placeholder',
			plusMenuOpen: false, modelPickerOpen: false, modelPillLabel: 'model',
			awaitingReply: false, resendFromUserIndex: null,
			composerGitBranchAnchorRef: createRef<HTMLButtonElement>(),
			setPlusMenuAnchorSlot: noop, setModelPickerOpen: noop, setPlusMenuOpen: noop,
			setModelPickerAnchorSlot: noop, onAbort: noop, onSend: noop, onNewThread: noop,
			onExplorerOpenFile: noop, onPickImages: noop, imageUploadSupported: false, pickingImages: false,
			persistComposerAttachments: async () => [], syncComposerOverlays: noop,
			setResendFromUserIndex: noop, setInlineResendSegments: noop,
			slashCommandKeyDown: () => false, atMentionKeyDown: () => false, urlCompletionKeyDown: () => false,
		},
		onStartInlineResend: noop, onOpenWorkspaceFile: noop, onOpenAgentConversationFile: noop, onRunCommand: noop,
		pendingAgentPatches: [], agentReviewBusy: false,
		onApplyAgentPatchOne: noop, onApplyAgentPatchesAll: noop, onDiscardAgentReview: noop,
		planQuestion: null, onPlanQuestionSubmit: noop, onPlanQuestionSkip: noop,
		userInputRequest: null, onUserInputSubmit: async () => undefined,
		wizardPending: null, setWizardPending: noop,
		executeSkillCreatorSend: noop, executeRuleWizardSend: noop, executeSubagentWizardSend: noop,
		mistakeLimitRequest: null, respondMistakeLimit: noop,
		firstChunkGateRequest: null, respondFirstChunkGate: noop,
		agentPlanEffectivePlan: null, editorPlanReviewDismissed: false,
		planFileRelPath: null, planFilePath: null, defaultModel: '',
		modelPickerItems: [], planReviewIsBuilt: false,
		onPlanBuild: noop, onPlanReviewClose: noop, onPlanTodoToggle: noop,
		toolApprovalRequest: null, respondToolApproval: noop,
		cfgApprovalRequest: null, respondCfgApproval: noop, cfgApprovalSubmitting: false,
		dismissedFiles: new Set<string>(), snapshotPaths: new Set<string>(), revertableSnapshotPaths: new Set<string>(),
		revertNotice: null, onDismissRevertNotice: noop,
		onKeepTurnEdits: async () => 0, onRevertTurnEdits: async () => 0, turnReviewBusy: false,
		onOpenAiChangesTurn: noop, onKeepFileEdit: noop, onRevertFileEdit: noop,
		showScrollToBottomButton: false, scrollMessagesToBottom: noop, scheduleMessagesScrollToBottom: noop,
		agentPlanSummaryCard: null, teamSession: null, onSelectTeamExpert: noop,
		agentSession: null, onSelectAgentSession: noop,
		onTeamPlanApprove: noop, onTeamPlanReject: noop, onChatPanelDropFiles: async () => undefined,
	};
}
