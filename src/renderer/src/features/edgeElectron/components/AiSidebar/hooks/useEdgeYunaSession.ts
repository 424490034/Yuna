// info Edge 侧栏嵌入会话运行态：复用 yuna chat:send 流式订阅、审批回写与发送控制
import { useCallback, useMemo, useRef, useState } from 'react';
import type { SetStateAction } from 'react';
import {
  streamingStore,
  useStreamingChat,
  useStreamingChatControls,
  useStreamingChatSubscription,
  useThreads,
} from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { ChatMessage } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { readSelectedModelId } from '../../../../ai/yunaPanel/modelBridge';
import { buildYunaEmbeddedRuntime } from '../../../../ai/yunaPanel/yunaEmbeddedRuntime';
import { useYunaInteractionGates } from '../../../../ai/yunaPanel/useYunaInteractionGates';
import { buildYunaSendRequest } from '../../../../ai/yunaPanel/yunaSendAdapter';
import { resolveCurrentThreadModelId } from '../../../../ai/yunaPanel/threadModel';
import type { YunaPanelProps, YunaPanelSendSegments } from '../../../../ai/yunaPanel/types';
import type { EdgeYunaSessionApi } from '../types';
import {
  isAutoApprovePermissionMode,
  useEdgeYunaApproval,
} from './useEdgeYunaApproval';

// info 平台 yuna 壳类型
type YunaShell = NonNullable<Window['yunaShell']>;
// info yuna 流式运行态
type StreamingState = ReturnType<typeof useStreamingChat>;
// info yuna 线程状态
type ThreadsState = ReturnType<typeof useThreads>;

// info hook 输入
export interface UseEdgeYunaSessionParams {
  // info 注入 feature 信封的平台壳
  shell: YunaShell | undefined;
  // info 流式运行态
  streaming: StreamingState;
  // info 线程状态
  threads: ThreadsState;
  // info 确保存在可发送线程（无则自动建会）
  ensureThread: () => Promise<string | null>;
  // info yuna 翻译函数（失败/无模型/会话占用等提示使用本地化文案）
  t: YunaPanelProps['t'];
  // info 当前项目根（随轮次透传给内核；缺省为空）
  workspaceRoot?: string;
  // info 本轮联网搜索开关（缺省维持既有工具面）
  webSearch?: boolean;
}

// info Edge 嵌入会话运行态（浏览器域，capabilities 走审批策略）
export function useEdgeYunaSession(
  params: UseEdgeYunaSessionParams,
): EdgeYunaSessionApi {
  const { shell, streaming, threads, ensureThread, t, workspaceRoot, webSearch } = params;
  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  // info 当前线程模型覆盖（空=回落全局默认）
  const currentThreadModelId = useMemo(
    () =>
      resolveCurrentThreadModelId({
        threads: threads.threads,
        currentId: threads.currentId,
      }),
    [threads.currentId, threads.threads],
  );
  // info 重试回调经 ref 读取最新线程模型，避免闭包旧值
  const currentThreadModelIdRef = useRef(currentThreadModelId);
  currentThreadModelIdRef.current = currentThreadModelId;
  // info 读取当前线程 id（审批策略与交互门共用）
  const readCurrentThreadId = useCallback(() => threadsRef.current.currentId, []);
  // info 审批策略（tool_approval_request + capabilities 自动放行）
  const approval = useEdgeYunaApproval({ shell, readCurrentThreadId, t });
  // info 稳定引用：capabilities 归一化与自动审批绑定
  const { applyCapabilities, activateAutoApprove } = approval;
  // info 最后一轮 Token 用量
  const [lastTurnUsage, setLastTurnUsage] = useState<YunaPanelProps['lastTurnUsage']>(null);
  // info 输入模式（默认智能体；切换后随发送作为 modeOverride 透传）
  const [composerMode, setComposerMode] = useState<YunaPanelProps['composerMode']>('agent');
  // info 发送回调经 ref 读取最新模式，避免闭包旧值
  const composerModeRef = useRef(composerMode);
  // info 编辑重发锚点（发送前写入，流式 hook 读取后复位）
  const editResendIndexRef = useRef<number | null>(null);
  composerModeRef.current = composerMode; // info 保持 ref 与状态同步
  // info 联网开关经 ref 读取最新值（缺省 undefined 不改变既有工具面）
  const webSearchRef = useRef(webSearch);
  webSearchRef.current = webSearch;
  // info 工具参数预览清理计时器（订阅契约要求）
  const streamingToolPreviewClearTimerRef = useRef<number | null>(null);
  // info 计划执行标记（侧栏不承载，保持空值）
  const planBuildPendingMarkerRef = useRef<{ threadId: string; pathKey: string } | null>(null);
  // info 流式思考文本写入
  const setStreamingThinking = useCallback(
    (updater: SetStateAction<string>) => streamingStore.setStreamingThinking(updater),
    [],
  );
  // info 立即清理工具参数预览
  const clearStreamingToolPreviewNow = useCallback(() => {
    streamingStore.setStreamingToolPreview(null);
  }, []);
  // info 清空实时工具块
  const resetLiveAgentBlocks = useCallback(() => {
    streamingStore.resetLiveBlocks();
  }, []);

  // info 发送失败可见化：追加失败气泡（与 yuna 错误行同形）
  const flashComposerAttachErr = useCallback((message: string) => {
    const current = threadsRef.current;
    current.setMessages((prev: ChatMessage[]) => [
      ...prev,
      {
        role: 'assistant',
        content: message,
        status: 'failed',
        error: { detail: message, retryable: true },
      },
    ]);
    current.setMessagesThreadId(current.currentIdRef.current);
  }, []);

  // info 交互门真实接线：cfg 审批/用户输入/错误上限/首包预警由面板承载
  const gates = useYunaInteractionGates({ shell });
  // info 单取复位入口，保证发送回调稳定
  const resetInteractionGates = gates.resetInteractionGates;
  // info 流式/发送运行时（模式随面板选择同步到事件处理）
  const runtime = buildYunaEmbeddedRuntime({
    shell,
    resendFromUserIndexRef: editResendIndexRef,
    composerMode,
    currentId: threads.currentId,
    setCurrentId: threads.setCurrentId,
    loadMessages: threads.loadMessages,
    refreshThreads: threads.refreshThreads,
    setMessages: threads.setMessages,
    setMessagesThreadId: threads.setMessagesThreadId,
    setStreamingThinking,
    clearStreamingToolPreviewNow,
    resetLiveAgentBlocks,
    beginStream: streaming.beginStream,
    resetStreamingSession: streaming.resetStreamingSession,
    clearInFlightIpcRouting: streaming.clearInFlightIpcRouting,
    ipcInFlightChatThreadIdRef: streaming.ipcInFlightChatThreadIdRef,
    ipcStreamNonceRef: streaming.ipcStreamNonceRef,
    offThreadStreamDraftsRef: streaming.offThreadStreamDraftsRef,
    flashComposerAttachErr,
    t,
    planBuildPendingMarkerRef,
    setAwaitingReply: streaming.setAwaitingReply,
    setStreamingThreadId: streaming.setStreamingThreadId,
    streamingThreadId: streaming.streamingThreadId,
    streamStartedAtRef: streaming.streamStartedAtRef,
    markAwaitingAsyncWork: streaming.markAwaitingAsyncWork,
    markFirstToken: streaming.markFirstToken,
    setStreaming: streaming.setStreaming,
    streamingToolPreviewClearTimerRef,
    streamThreadRef: streaming.streamThreadRef,
    setToolApprovalRequest: approval.setToolApprovalRequest,
    setLastTurnUsage,
    recordThoughtSeconds: streaming.recordThoughtSeconds,
    currentIdRef: threads.currentIdRef,
    workspaceRoot: workspaceRoot ?? null,
    currentThreadModelId,
    setCfgApprovalRequest: gates.setCfgApprovalRequest,
    setRootUserInputRequest: gates.setRootUserInputRequest,
    setMistakeLimitRequest: gates.setMistakeLimitRequest,
    setFirstChunkGateRequest: gates.setFirstChunkGateRequest,
  });

  // info 发送/中止控制器
  const { sendMessage, abortActiveStream } = useStreamingChatControls(runtime);
  // info 流式事件订阅（delta/tool/done/error/审批/交互门）
  useStreamingChatSubscription(runtime);

  // info 发送：无会话先自动建会，失败给出可见错误，片段与 capabilities 随行处理
  const handleSend = useCallback(
    async (
      text: string,
      modelId?: string,
      segments?: YunaPanelSendSegments,
      capabilities?: Record<string, unknown>,
    ): Promise<void> => {
      const request = buildYunaSendRequest(text, segments);
      if (!request) {
        return;
      }
      // info capabilities 归一化（未支持字段显式上报）
      const policy = applyCapabilities(capabilities);
      let threadId = threadsRef.current.currentId;
      if (!threadId) {
        try {
          threadId = await ensureThread();
        } catch {
          threadId = null;
        }
        if (!threadId) {
          flashComposerAttachErr(t('app.chatSendFailed'));
          return;
        }
      }
      // info 仅对显式 permissionMode=auto 的线程启用自动审批
      activateAutoApprove(threadId, isAutoApprovePermissionMode(policy.permissionMode));
      resetInteractionGates();
      await sendMessage(request.text, {
        threadId,
        // info 当前模式随发送传给内核（不拼进文本）
        modeOverride: composerModeRef.current,
        ...(modelId ? { modelIdOverride: modelId } : {}),
        ...(request.segments ? { segments: request.segments } : {}),
        ...(webSearchRef.current !== undefined ? { webSearch: webSearchRef.current } : {}),
      });
    },
    [
      activateAutoApprove,
      applyCapabilities,
      ensureThread,
      flashComposerAttachErr,
      resetInteractionGates,
      sendMessage,
      t,
    ],
  );

  // info 编辑重发：写入锚点后复用发送控制器的 chat:editResend 分支
  const handleEditResend = useCallback(
    async (
      visibleIndex: number,
      text: string,
      modelId?: string,
      segments?: YunaPanelSendSegments,
    ): Promise<void> => {
      const request = buildYunaSendRequest(text, segments);
      if (!request) {
        return;
      }
      const threadId = threadsRef.current.currentId;
      if (!threadId) {
        flashComposerAttachErr(t('app.chatSendFailed'));
        return;
      }
      resetInteractionGates();
      // info 发送前写入锚点，保证控制器走 chat:editResend 而非追加消息
      editResendIndexRef.current = visibleIndex;
      try {
        await sendMessage(request.text, {
          threadId,
          modeOverride: composerModeRef.current,
          ...(modelId ? { modelIdOverride: modelId } : {}),
          ...(request.segments ? { segments: request.segments } : {}),
          ...(webSearchRef.current !== undefined ? { webSearch: webSearchRef.current } : {}),
        });
      } finally {
        // info 成功/失败后都清空锚点，避免影响下一次普通发送
        editResendIndexRef.current = null;
      }
    },
    [flashComposerAttachErr, resetInteractionGates, sendMessage, t],
  );

  // info 中止当前生成：返回 Promise 供输入区在请求期间展示 loading
  const stopGeneration = useCallback((): Promise<void> => abortActiveStream(), [abortActiveStream]);

  // info 失败轮重试：定位失败 assistant 前最近的用户消息并真实重发
  const onRetryFailedAssistant = useCallback(
    (assistantIndex: number): void => {
      const messages = threadsRef.current.messagesRef.current;
      for (let i = Math.min(assistantIndex, messages.length) - 1; i >= 0; i -= 1) {
        const message = messages[i];
        if (!message || message.role !== 'user') {
          continue;
        }
        const text = message.content.trim();
        if (text) {
          // info 线程模型优先，无线程覆盖时回落全局默认
          const modelId = currentThreadModelIdRef.current || readSelectedModelId() || undefined;
          void handleSend(text, modelId);
          return;
        }
      }
    },
    [handleSend],
  );

  return {
    toolApprovalRequest: approval.toolApprovalRequest,
    respondToolApproval: approval.respondToolApproval,
    lastTurnUsage,
    handleSend,
    handleEditResend,
    stopGeneration,
    onRetryFailedAssistant,
    autoApproveActive: approval.autoApproveActive,
    unsupportedCapabilities: approval.unsupportedCapabilities,
    composerMode,
    setComposerMode,
    // info 四个交互门：载荷与回写由面板真实承载
    cfgApprovalRequest: gates.cfgApprovalRequest,
    respondCfgApproval: gates.respondCfgApproval,
    cfgApprovalSubmitting: gates.cfgApprovalSubmitting,
    userInputRequest: gates.userInputRequest,
    onUserInputSubmit: gates.onUserInputSubmit,
    mistakeLimitRequest: gates.mistakeLimitRequest,
    respondMistakeLimit: gates.respondMistakeLimit,
    firstChunkGateRequest: gates.firstChunkGateRequest,
    respondFirstChunkGate: gates.respondFirstChunkGate,
  };
}
