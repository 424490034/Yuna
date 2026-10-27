// info useYunaPanelProps — 四入口共用的 AgentChatPanel 必填 props 组装
// info 数据只来自宿主真实对话源与 yuna I18n；终端暂不承载的计划/团队/审批能力以空值表达
import { useCallback, useMemo, useRef } from 'react';
import {
  useI18n,
  useMessagesScroll,
} from '../../../../packages/ide/src/features/yuna/panelEntry';
import { useYunaComposerProps } from './useYunaComposerProps';
import { useYunaLegacyBridge } from './useYunaLegacyBridge';
import { useYunaPanelModelSend } from './useYunaPanelModelSend';
import type {
  UseYunaPanelPropsParams,
  YunaPanelProps,
} from './types';

// info 空实现：宿主未承载的交互回调
const NOOP = (): void => undefined;

// info 异步空实现：审批/输入类回调需要 Promise
const NOOP_ASYNC = async (): Promise<void> => undefined;

// info 共享只读空集合，避免每次渲染创建新引用
const EMPTY_STRING_SET: ReadonlySet<string> = new Set<string>();

// info 派生工作区目录名（兼容 Windows 与 POSIX 分隔符）
function workspaceBasenameOf(pathValue: string | undefined): string {
  const normalized = (pathValue ?? '').trim().replace(/[\\/]+$/, '');
  if (!normalized) {
    return '';
  }
  const parts = normalized.split(/[\\/]/);
  return parts[parts.length - 1] ?? '';
}

// info 组装 AgentChatPanel 除四个公共插槽外的全部必填 props
export function useYunaPanelProps(
  params: UseYunaPanelPropsParams,
): YunaPanelProps {
  const { chat, workspacePath, onOpenWorkspaceFile } = params;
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

  // info 当前会话标识：消息滚动 hook 需要 ref 与其保持同步
  const currentId = chat.activeSessionId ?? null;
  const currentIdRef = useRef<string | null>(currentId);
  currentIdRef.current = currentId;
  const messagesThreadIdRef = useRef<string | null>(currentId);
  messagesThreadIdRef.current = currentId;

  // info 旧内核运行态桥接：消息投影、Token 用量、耗时、审批与重试
  const {
    persistedMessages,
    lastTurnUsage,
    thoughtSecondsByThread,
    streamStartedAtRef,
    firstTokenAtRef,
    toolApprovalRequest,
    respondToolApproval,
    onAllowAlwaysToolApproval,
    onRetryFailedAssistant,
  } = useYunaLegacyBridge({ chat: bridgedChat });

  // info 真实消息滚动：贴底跟随、用户上滚后暂停、布局变化重算
  const {
    messagesViewportRef,
    messagesTrackRef,
    showScrollToBottomButton,
    onMessagesScroll,
    scrollMessagesToBottom,
    scheduleMessagesScrollToBottom,
  } = useMessagesScroll({
    hasConversation: chat.messages.length > 0 || chat.isStreaming,
    currentId,
    currentIdRef,
    messages: persistedMessages,
    messagesThreadId: currentId,
    messagesThreadIdRef,
    awaitingReply: false,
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
    isStreaming: chat.isStreaming,
    hasConversation: chat.messages.length > 0 || chat.isStreaming,
    sendMessage: bridgedChat.sendMessage,
    stopGeneration: chat.stopGeneration,
    createSession: chat.createSession,
    openFile: handleOpenFile,
    hasUsableModel,
    hasModelOptions: modelPickerItems.length > 0,
    modelPillLabel: selectedModelLabel,
    modelError,
  });

  // info 组装面板必填 props；终端不承载的能力保持 yuna 约定的空值
  return useMemo<YunaPanelProps>(() => ({
    t,
    hasConversation: chat.messages.length > 0 || chat.isStreaming,
    persistedMessages,
    messagesThreadId: currentId,
    currentId,
    messagesViewportRef,
    messagesTrackRef,
    inlineResendRootRef,
    onMessagesScroll,
    // info 旧内核不写 yuna streamingStore：置 false 避免面板追加空 assistant 气泡；
    // info 生成进度由 headerExtra 状态文案与 Composer 停止按钮保留
    awaitingReply: false,
    streamStartedAtRef,
    firstTokenAtRef,
    thoughtSecondsByThread,
    lastTurnUsage,
    composerMode: 'ask',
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
    canSendComposer,
    chat.isStreaming,
    chat.messages,
    composerSegments,
    currentId,
    defaultModel,
    firstTokenAtRef,
    handleOpenFile,
    inlineResendSegments,
    lastTurnUsage,
    modelPickerItems,
    onModelChange,
    messagesViewportRef,
    messagesTrackRef,
    onAllowAlwaysToolApproval,
    onMessagesScroll,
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
