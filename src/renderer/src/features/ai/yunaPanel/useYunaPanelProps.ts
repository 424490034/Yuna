// info useYunaPanelProps — 四入口共用的 AgentChatPanel 必填 props 组装
// info 数据只来自宿主真实对话源与 yuna I18n；终端暂不承载的计划/团队/审批能力以空值表达
import { useCallback, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import {
  composerSegmentsStore,
  partsToSegments,
  segmentsToWireText,
  useI18n,
  useMessagesScroll,
  useChatAutoScrollEnabled,
  buildConversationRenderKey,
  userMessageToSegments,
} from '../../../../packages/ide/src/features/yuna/panelEntry';
import { useYunaComposerProps } from './useYunaComposerProps';
import { useYunaModelOptions } from './modelBridge';
import { useYunaPanelModelSend } from './useYunaPanelModelSend';
import { useYunaPanelRuntimeState } from './useYunaPanelRuntimeState';
import { buildYunaSendRequest, dispatchYunaEditResend } from './yunaSendAdapter';
import { EMBEDDED_DISABLED_MODES, EMPTY_STRING_SET, NOOP, NOOP_ASYNC, workspaceBasenameOf } from './panelPropsDefaults';
import type { UseYunaPanelPropsParams, YunaPanelProps } from './types';

// info 组装 AgentChatPanel 除四个公共插槽外的全部必填 props
export function useYunaPanelProps(
  params: UseYunaPanelPropsParams,
): YunaPanelProps {
  const {
    chat,
    native,
    workspacePath,
    onOpenWorkspaceFile,
    composerLocked = false,
    imageUploadSupported = false,
    webSearch,
    onWebSearchChange,
  } = params;
  const { t } = useI18n();
  // info 当前线程模型覆盖优先用于面板显示与发送（空=回落全局默认）
  const currentThreadModelId = native?.currentThreadModelId ?? '';
  // info 真实模型目录与发送桥（无模型时省略 modelId，由旧内核取默认账户）
  const { model, bridgedChat } = useYunaPanelModelSend({ chat, t, currentThreadModelId });
  const {
    modelPickerItems,
    defaultModel,
    selectedModelLabel,
    hasUsableModel,
    error: modelError,
    saving: globalModelSaving,
    onModelChange: onGlobalModelChange,
  } = model;
  // info 模型编辑能力：思考档位/更大上下文/多模态直接读写设置快照
  const modelOptions = useYunaModelOptions(t);
  // info 线程模型保存中：写入期间禁用胶囊并展示 loading
  const [threadModelSaving, setThreadModelSaving] = useState(false);
  // info 同步门闩：覆盖同一事件循环内的连续选择
  const threadModelSavingRef = useRef(false);
  // info 模型保存中（线程或全局任一在写入）
  const modelSaving = globalModelSaving || threadModelSaving;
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

  // info 选择模型：有当前线程写线程覆盖并刷新列表，无当前线程才回退写全局设置
  const handleModelChange = useCallback(
    async (modelId: string): Promise<void> => {
      if (currentId && native?.setCurrentThreadModelId) {
        // info 写入中忽略重复选择，避免并发写同一线程
        if (threadModelSavingRef.current) {
          return;
        }
        threadModelSavingRef.current = true;
        setThreadModelSaving(true);
        try {
          await native.setCurrentThreadModelId(modelId);
        } catch {
          // info 失败提示；线程 setter 已刷新列表回到真实状态
          message.error(t('modelPicker.saveFailed'));
        } finally {
          threadModelSavingRef.current = false;
          setThreadModelSaving(false);
        }
        return;
      }
      try {
        await onGlobalModelChange(modelId);
      } catch {
        // info 全局设置写入失败已在桥内回滚，这里只负责可见提示
        message.error(t('modelPicker.saveFailed'));
      }
    },
    [currentId, native, onGlobalModelChange, t],
  );

  // info 面板运行态：原生会话优先，回落旧内核投影
  const {
    hasConversation,
    awaitingReply,
    persistedMessages,
    lastTurnUsage,
    thoughtSecondsByThread,
    streamStartedAtRef,
    firstTokenAtRef,
    toolApprovalRequest,
    respondToolApproval,
    onRetryFailedAssistant,
    onAllowAlwaysToolApproval,
  } = useYunaPanelRuntimeState({ chat, native, bridgedChat });

  // info 输入模式：原生运行态优先，其次对话源；宿主未承载时由本地状态驱动 UI 一致性
  const [fallbackComposerMode, setFallbackComposerMode] =
    useState<YunaPanelProps['composerMode']>('ask');
  const composerMode = native?.composerMode ?? chat.composerMode ?? fallbackComposerMode;
  const setComposerMode = chat.setComposerMode ?? setFallbackComposerMode;

  // info 真实消息滚动：贴底跟随、用户上滚后暂停、布局变化重算
  const chatAutoScrollEnabled = useChatAutoScrollEnabled();
  const {
    messagesViewportRef,
    messagesTrackRef,
    showScrollToBottomButton,
    onMessagesScroll,
    scrollMessagesToBottom,
    scheduleMessagesScrollToBottom,
    registerProgrammaticBottomScrollWrite,
  } = useMessagesScroll({
    hasConversation, currentId, currentIdRef, messages: persistedMessages,
    messagesThreadId, messagesThreadIdRef, awaitingReply,
    autoScrollEnabled: chatAutoScrollEnabled,
    trackKey: buildConversationRenderKey(messagesThreadId, composerMode),
  });

  // info 输入区状态与共享属性（发送/中止/新建会话均接真实回调）
  const {
    composerScope,
    composerSendReady,
    resendFromUserIndex,
    sharedComposerProps,
    onChatPanelDropFiles,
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
    modelSaving,
    composerLocked,
    workspacePath,
    composerMode,
    imageUploadSupported,
  });

  /** 当前嵌入面板作用域的片段动作集（与输入区共用同一份数据） */
  const scopedComposer = useMemo(
    () => composerSegmentsStore.forScope(composerScope),
    [composerScope],
  );

  // info 进入内联编辑：锚点与内容写入共享片段 store，不另造编辑态
  const onStartInlineResend = useCallback<YunaPanelProps['onStartInlineResend']>(
    (userMessageIndex, content, parts) => {
      sharedComposerProps.setResendFromUserIndex(userMessageIndex);
      // info v2 消息优先还原 parts（保留文件/知识库/图片 chip），旧消息回退文本解析
      scopedComposer.setInline(
        parts && parts.length > 0
          ? partsToSegments(parts)
          : userMessageToSegments(content, undefined, []),
      );
    },
    [scopedComposer, sharedComposerProps],
  );

  // info 内联发送：编辑态改走 chat:editResend，普通态保持原发送路径
  const onPanelSend = useCallback((): void => {
    if (resendFromUserIndex === null) {
      sharedComposerProps.onSend?.();
      return;
    }
    if (composerLocked) {
      return;
    }
    const inlineSegments = scopedComposer.getInline();
    const request = buildYunaSendRequest(segmentsToWireText(inlineSegments), inlineSegments);
    if (!request) {
      return;
    }
    // info 提交后立即收起编辑器，防重复提交；失败提示由会话层负责
    sharedComposerProps.setResendFromUserIndex(null);
    scopedComposer.setInline([]);
    const editResend = bridgedChat.editResend;
    if (!editResend) {
      // info 宿主未提供编辑重发时用同一份内容普通发送，避免编辑内容丢失
      void bridgedChat.sendMessage(request.text, undefined, request.segments);
      return;
    }
    void dispatchYunaEditResend(editResend, resendFromUserIndex, request);
  }, [
    bridgedChat,
    composerLocked,
    resendFromUserIndex,
    scopedComposer,
    sharedComposerProps,
  ]);

  // info 面板输入区属性：onSend 换成编辑重发感知版本，其余原样透传
  const panelSharedComposerProps = useMemo<YunaPanelProps['sharedComposerProps']>(
    () => ({ ...sharedComposerProps, onSend: onPanelSend }),
    [onPanelSend, sharedComposerProps],
  );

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
    // info 面板内 Composer 浮层：模式切换回写宿主；plan/team 需要 IDE 专属 UI，嵌入面板禁用
    composerOverlays: {
      enabled: true,
      onSelectMode: setComposerMode,
      disabledModes: EMBEDDED_DISABLED_MODES,
      ...(onWebSearchChange
        ? { webSearch: webSearch === true, onToggleWebSearch: onWebSearchChange }
        : {}),
    },
    workspace: workspacePath ?? null,
    workspaceBasename: workspaceBasenameOf(workspacePath),
    knownSlashCommands: [],
    revertedFiles: EMPTY_STRING_SET,
    revertedChangeKeys: EMPTY_STRING_SET,
    resendFromUserIndex,
    composerScope,
    composerSendReady,
    sharedComposerProps: panelSharedComposerProps,
    onStartInlineResend,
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
    userInputRequest: native?.userInputRequest ?? null,
    onUserInputSubmit: native?.onUserInputSubmit ?? NOOP_ASYNC,
    wizardPending: null,
    setWizardPending: NOOP,
    executeSkillCreatorSend: NOOP,
    executeRuleWizardSend: NOOP,
    executeSubagentWizardSend: NOOP,
    mistakeLimitRequest: native?.mistakeLimitRequest ?? null,
    respondMistakeLimit: native?.respondMistakeLimit ?? NOOP,
    firstChunkGateRequest: native?.firstChunkGateRequest ?? null,
    respondFirstChunkGate: native?.respondFirstChunkGate ?? NOOP,
    agentPlanEffectivePlan: null,
    editorPlanReviewDismissed: false,
    planFileRelPath: null,
    planFilePath: null,
    defaultModel,
    modelPickerItems,
    onModelChange: handleModelChange,
    modelOptions,
    planReviewIsBuilt: false,
    onPlanBuild: NOOP,
    onPlanReviewClose: NOOP,
    onPlanTodoToggle: NOOP,
    toolApprovalRequest,
    respondToolApproval,
    onAllowAlwaysToolApproval,
    cfgApprovalRequest: native?.cfgApprovalRequest ?? null,
    respondCfgApproval: native?.respondCfgApproval ?? NOOP,
    cfgApprovalSubmitting: native?.cfgApprovalSubmitting ?? false,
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
    registerProgrammaticBottomScrollWrite,
    autoScrollEnabled: chatAutoScrollEnabled,
    agentPlanSummaryCard: null,
    teamSession: null,
    onSelectTeamExpert: NOOP,
    agentSession: null,
    onSelectAgentSession: NOOP,
    onTeamPlanApprove: NOOP,
    onTeamPlanReject: NOOP,
    onChatPanelDropFiles,
  }), [
    awaitingReply,
    composerScope,
    composerSendReady,
    composerMode,
    currentId,
    defaultModel,
    native?.cfgApprovalRequest,
    native?.cfgApprovalSubmitting,
    native?.firstChunkGateRequest,
    native?.mistakeLimitRequest,
    native?.onUserInputSubmit,
    native?.respondCfgApproval,
    native?.respondFirstChunkGate,
    native?.respondMistakeLimit,
    native?.userInputRequest,
    firstTokenAtRef,
    handleOpenFile,
    hasConversation,
    handleModelChange,
    lastTurnUsage,
    messagesThreadId,
    messagesViewportRef,
    messagesTrackRef,
    chatAutoScrollEnabled,
    registerProgrammaticBottomScrollWrite,
    modelPickerItems,
    modelOptions,
    onWebSearchChange,
    webSearch,
    onAllowAlwaysToolApproval,
    onChatPanelDropFiles,
    onMessagesScroll,
    onRetryFailedAssistant,
    onStartInlineResend,
    panelSharedComposerProps,
    persistedMessages,
    resendFromUserIndex,
    respondToolApproval,
    scheduleMessagesScrollToBottom,
    scrollMessagesToBottom,
    setComposerMode,
    showScrollToBottomButton,
    streamStartedAtRef,
    t,
    thoughtSecondsByThread,
    toolApprovalRequest,
    workspacePath,
  ]);
}
