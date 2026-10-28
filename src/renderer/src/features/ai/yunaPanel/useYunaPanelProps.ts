// info useYunaPanelProps — 四入口共用的 AgentChatPanel 必填 props 组装
// info 数据只来自宿主真实对话源与 yuna I18n；终端暂不承载的计划/团队/审批能力以空值表达
import { useCallback, useMemo, useRef } from 'react';
import { useI18n, useMessagesScroll } from '../../../../packages/ide/src/features/yuna/panelEntry';
import { useYunaComposerProps } from './useYunaComposerProps';
import { useYunaLegacyBridge } from './useYunaLegacyBridge';
import { useYunaPanelModelSend } from './useYunaPanelModelSend';
import { projectNativeMessages } from './nativeMessages';
import { EMPTY_STRING_SET, NOOP, NOOP_ASYNC, workspaceBasenameOf } from './panelPropsDefaults';
import type { UseYunaPanelPropsParams, YunaPanelProps } from './types';

// info 组装 AgentChatPanel 除四个公共插槽外的全部必填 props
export function useYunaPanelProps(
  params: UseYunaPanelPropsParams,
): YunaPanelProps {
  const { chat, native, workspacePath, onOpenWorkspaceFile, composerLocked = false } = params;
  const { t } = useI18n();
  // info 真实模型目录与发送桥（无模型时省略 modelId，由旧内核取默认账户）
  const { model, bridgedChat } = useYunaPanelModelSend({ chat, t });
  const {
    modelPickerItems,
    defaultModel,
    selectedModelLabel,
    hasUsableModel,
    error: modelError,
    onModelChange,
  } = model;
  // info 文件引用打开回调使用 ref 固定，避免父级重渲染导致面板 props 失效
  const openFileRef = useRef(onOpenWorkspaceFile);
  openFileRef.current = onOpenWorkspaceFile;
  const handleOpenFile = useCallback((rel: string) => {
    openFileRef.current?.(rel);
  }, []);

  // info 消息区引用
  const inlineResendRootRef = useRef<HTMLDivElement | null>(null);

  // info 当前会话标识：原生会话优先，其次旧内核会话（消息滚动 hook 需要 ref 与其同步）
  const currentId = native?.currentId ?? chat.activeSessionId ?? null;
  const currentIdRef = useRef<string | null>(currentId);
  currentIdRef.current = currentId;
  const messagesThreadId = native?.messagesThreadId ?? currentId;
  const messagesThreadIdRef = useRef<string | null>(messagesThreadId);
  messagesThreadIdRef.current = messagesThreadId;
  // info 原生消息：过滤尾部空白 assistant，避免空白气泡
  const nativeMessages = useMemo(() => (native ? projectNativeMessages(native.persistedMessages) : null), [native]);

  // info 是否存在对话：原生消息/等待态优先
  const hasConversation = native
    ? (nativeMessages?.length ?? 0) > 0 || native.awaitingReply
    : chat.messages.length > 0 || chat.isStreaming;
  // info 是否等待模型输出：原生会话由 chat 事件驱动
  const awaitingReply = native ? native.awaitingReply : false;

  // info 旧内核运行态桥接：消息投影、Token 用量、耗时、审批与重试
  const {
    persistedMessages: legacyPersistedMessages,
    lastTurnUsage: legacyLastTurnUsage,
    thoughtSecondsByThread: legacyThoughtSecondsByThread,
    streamStartedAtRef: legacyStreamStartedAtRef,
    firstTokenAtRef: legacyFirstTokenAtRef,
    toolApprovalRequest: legacyToolApprovalRequest,
    respondToolApproval: legacyRespondToolApproval,
    onAllowAlwaysToolApproval,
    onRetryFailedAssistant: legacyRetryFailedAssistant,
  } = useYunaLegacyBridge({ chat: bridgedChat });

  // info 面板数据源：原生 yuna 会话优先，回落旧内核投影
  const persistedMessages = nativeMessages ?? legacyPersistedMessages;
  const lastTurnUsage = native ? native.lastTurnUsage : legacyLastTurnUsage;
  const thoughtSecondsByThread = native ? native.thoughtSecondsByThread : legacyThoughtSecondsByThread;
  const streamStartedAtRef = native ? native.streamStartedAtRef : legacyStreamStartedAtRef;
  const firstTokenAtRef = native ? native.firstTokenAtRef : legacyFirstTokenAtRef;
  const toolApprovalRequest = native ? native.toolApprovalRequest : legacyToolApprovalRequest;
  const respondToolApproval = native ? native.respondToolApproval : legacyRespondToolApproval;
  const onRetryFailedAssistant = native ? native.onRetryFailedAssistant : legacyRetryFailedAssistant;
  const composerMode = native?.composerMode ?? 'ask';

  // info 真实消息滚动：贴底跟随、用户上滚后暂停、布局变化重算
  const {
    messagesViewportRef,
    messagesTrackRef,
    showScrollToBottomButton,
    onMessagesScroll,
    scrollMessagesToBottom,
    scheduleMessagesScrollToBottom,
  } = useMessagesScroll({
    hasConversation,
    currentId,
    currentIdRef,
    messages: persistedMessages,
    messagesThreadId,
    messagesThreadIdRef,
    awaitingReply,
  });

  // info 输入区状态与共享属性（发送/中止/新建会话均接真实回调）
  const {
    composerSegments,
    setComposerSegments,
    inlineResendSegments,
    setInlineResendSegments,
    resendFromUserIndex,
    canSendComposer,
    sharedComposerProps,
  } = useYunaComposerProps({
    t,
    isStreaming: native ? native.awaitingReply : chat.isStreaming,
    hasConversation,
    sendMessage: bridgedChat.sendMessage,
    stopGeneration: chat.stopGeneration,
    createSession: chat.createSession,
    openFile: handleOpenFile,
    hasUsableModel,
    hasModelOptions: modelPickerItems.length > 0,
    modelPillLabel: selectedModelLabel,
    modelError,
    composerLocked,
  });

  // info 组装面板必填 props；终端不承载的能力保持 yuna 约定的空值
  return useMemo<YunaPanelProps>(() => ({
    t,
    hasConversation,
    persistedMessages,
    messagesThreadId,
    currentId,
    messagesViewportRef,
    messagesTrackRef,
    inlineResendRootRef,
    onMessagesScroll,
    // info 原生会话由 streamingStore + awaitingReply 驱动；旧内核路径保持 false（不追加空 assistant）
    awaitingReply,
    streamStartedAtRef,
    firstTokenAtRef,
    thoughtSecondsByThread,
    lastTurnUsage,
    composerMode,
    workspace: workspacePath ?? null,
    workspaceBasename: workspaceBasenameOf(workspacePath),
    knownSlashCommands: [],
    revertedFiles: EMPTY_STRING_SET,
    revertedChangeKeys: EMPTY_STRING_SET,
    resendFromUserIndex,
    inlineResendSegments,
    setInlineResendSegments,
    composerSegments,
    setComposerSegments,
    canSendComposer,
    canSendInlineResend: false,
    sharedComposerProps,
    onStartInlineResend: NOOP,
    onRetryFailedAssistant,
    onOpenWorkspaceFile: handleOpenFile,
    onOpenAgentConversationFile: handleOpenFile,
    onRunCommand: NOOP,
    pendingAgentPatches: [],
    agentReviewBusy: false,
    onApplyAgentPatchOne: NOOP,
    onApplyAgentPatchesAll: NOOP,
    onDiscardAgentReview: NOOP,
    planQuestion: null,
    onPlanQuestionSubmit: NOOP,
    onPlanQuestionSkip: NOOP,
    userInputRequest: null,
    onUserInputSubmit: NOOP_ASYNC,
    wizardPending: null,
    setWizardPending: NOOP,
    executeSkillCreatorSend: NOOP,
    executeRuleWizardSend: NOOP,
    executeSubagentWizardSend: NOOP,
    mistakeLimitRequest: null,
    respondMistakeLimit: NOOP,
    firstChunkGateRequest: null,
    respondFirstChunkGate: NOOP,
    agentPlanEffectivePlan: null,
    editorPlanReviewDismissed: false,
    planFileRelPath: null,
    planFilePath: null,
    defaultModel,
    modelPickerItems,
    onModelChange,
    planReviewIsBuilt: false,
    onPlanBuild: NOOP,
    onPlanReviewClose: NOOP,
    onPlanTodoToggle: NOOP,
    toolApprovalRequest,
    respondToolApproval,
    onAllowAlwaysToolApproval,
    cfgApprovalRequest: null,
    respondCfgApproval: NOOP,
    cfgApprovalSubmitting: false,
    dismissedFiles: EMPTY_STRING_SET,
    snapshotPaths: EMPTY_STRING_SET,
    revertableSnapshotPaths: EMPTY_STRING_SET,
    revertNotice: null,
    onDismissRevertNotice: NOOP,
    onKeepTurnEdits: async () => 0,
    onRevertTurnEdits: async () => 0,
    turnReviewBusy: false,
    onOpenAiChangesTurn: NOOP,
    onKeepFileEdit: NOOP,
    onRevertFileEdit: NOOP,
    showScrollToBottomButton,
    scrollMessagesToBottom,
    scheduleMessagesScrollToBottom,
    agentPlanSummaryCard: null,
    teamSession: null,
    onSelectTeamExpert: NOOP,
    agentSession: null,
    onSelectAgentSession: NOOP,
    onTeamPlanApprove: NOOP,
    onTeamPlanReject: NOOP,
    onChatPanelDropFiles: NOOP_ASYNC,
  }), [
    awaitingReply,
    canSendComposer,
    composerMode,
    composerSegments,
    currentId,
    defaultModel,
    firstTokenAtRef,
    handleOpenFile,
    hasConversation,
    inlineResendSegments,
    lastTurnUsage,
    messagesThreadId,
    messagesViewportRef,
    messagesTrackRef,
    modelPickerItems,
    onAllowAlwaysToolApproval,
    onMessagesScroll,
    onModelChange,
    onRetryFailedAssistant,
    persistedMessages,
    resendFromUserIndex,
    respondToolApproval,
    scheduleMessagesScrollToBottom,
    scrollMessagesToBottom,
    setComposerSegments,
    setInlineResendSegments,
    sharedComposerProps,
    showScrollToBottomButton,
    streamStartedAtRef,
    t,
    thoughtSecondsByThread,
    toolApprovalRequest,
    workspacePath,
  ]);
}
