// info 嵌入会话运行态：复用 yuna chat:send 流式订阅、审批回写与发送控制
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SetStateAction } from 'react';
import {
  streamingStore,
  useStreamingChat,
  useStreamingChatControls,
  useStreamingChatSubscription,
  useThreads,
} from '../../../../packages/ide/src/features/yuna/panelEntry';
import type { ChatMessage } from '../../../../packages/ide/src/features/yuna/panelEntry';
import { readSelectedModelId } from './modelBridge';
import { buildYunaEmbeddedRuntime } from './yunaEmbeddedRuntime';
import { useYunaInteractionGates, type YunaInteractionGatePanelProps } from './useYunaInteractionGates';
import { buildYunaSendRequest } from './yunaSendAdapter';
import { resolveCurrentThreadModelId } from './threadModel';
import type { YunaPanelProps, YunaPanelSendSegments } from './types';
// info 平台 yuna 壳类型
type YunaShell = NonNullable<Window['yunaShell']>;
// info yuna 流式运行态
type StreamingState = ReturnType<typeof useStreamingChat>;
// info yuna 线程状态
type ThreadsState = ReturnType<typeof useThreads>;
// info hook 输入
export interface UseYunaEmbeddedSessionParams {
  // info 注入 feature 信封的平台壳
  shell: YunaShell | undefined;
  // info 流式运行态
  streaming: StreamingState;
  // info 线程状态
  threads: ThreadsState;
  // info 确保存在可发送线程（无则自动建会）
  ensureThread: () => Promise<string | null>;
  // info 翻译函数
  t: YunaPanelProps['t'];
  // info 当前工作区根
  workspaceRoot?: string;
  // info 宿主常驻的知识库选择（发送时与内联 chip 合并去重）
  selectedKnowledgeBaseIds?: number[];
  // info 按轮联网开关（缺省维持既有工具面；显式 false 本轮禁用联网）
  webSearch?: boolean;
  // info 终端 ACP 模式：跳过 yuna 模型门（claude/opencode 由主进程路由）
  skipModelCheck?: boolean;
  // info 交互门降级文案中的面板名称（缺省终端面板）
  panelLabel?: string;
}

// info hook 输出
export interface YunaEmbeddedSessionApi extends YunaInteractionGatePanelProps {
  // info 审批卡数据源
  toolApprovalRequest: YunaPanelProps['toolApprovalRequest'];
  // info 审批回写
  respondToolApproval: YunaPanelProps['respondToolApproval'];
  // info 最后一轮 Token 用量
  lastTurnUsage: YunaPanelProps['lastTurnUsage'];
  // info 发送（带所选模型与结构化片段，无会话自动建会）
  handleSend: (text: string, modelId?: string, segments?: YunaPanelSendSegments) => void;
  // info 编辑重发（从可见用户消息锚点替换后重发）
  handleEditResend: (
    visibleIndex: number,
    text: string,
    modelId?: string,
    segments?: YunaPanelSendSegments,
  ) => Promise<void>;
  // info 中止生成
  stopGeneration: () => void;
  // info 失败轮重试
  onRetryFailedAssistant: (assistantIndex: number) => void;
  // info 当前输入模式
  composerMode: YunaPanelProps['composerMode'];
  // info 切换输入模式
  setComposerMode: (mode: YunaPanelProps['composerMode']) => void;
}
// info 原生用户消息的可重发文案：纯附件消息用附件名占位，避免重试静默 no-op
function resolveNativeRetryText(message: ChatMessage): string | null {
  // info 原始正文
  const content = message.content.trim();
  if (content) {
    return content;
  }
  // info 附件路径集合（文件/图片片段）
  const paths = (message.parts ?? [])
    .map((part) =>
      part.kind === 'file_ref' || part.kind === 'image_ref'
        ? part.relPath.trim()
        : '',
    )
    .filter((path) => path.length > 0);
  return paths.length > 0 ? `请重新处理附件：${paths.join('、')}` : null;
}

// info 终端嵌入会话运行态
export function useYunaEmbeddedSession(
  params: UseYunaEmbeddedSessionParams,
): YunaEmbeddedSessionApi {
  const { shell, streaming, threads, ensureThread, t, workspaceRoot, selectedKnowledgeBaseIds, webSearch, skipModelCheck = false } = params;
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
  // info 审批卡（tool_approval_request 事件驱动）
  const [toolApprovalRequest, setToolApprovalRequest] =
    useState<YunaPanelProps['toolApprovalRequest']>(null);
  // info 最后一轮 Token 用量
  const [lastTurnUsage, setLastTurnUsage] = useState<YunaPanelProps['lastTurnUsage']>(null);
  // info 输入模式（默认智能体；切换后随发送作为 modeOverride 透传）
  const [composerMode, setComposerMode] = useState<YunaPanelProps['composerMode']>('agent');
  // info 发送回调经 ref 读取最新模式，避免闭包旧值
  const composerModeRef = useRef(composerMode);
  composerModeRef.current = composerMode;
  // info 按轮联网开关经 ref 读取最新值（缺省保持 undefined，不改变既有工具面）
  const webSearchRef = useRef(webSearch);
  webSearchRef.current = webSearch;
  // info 编辑重发锚点（发送前写入，流式 hook 读取后复位）
  const editResendIndexRef = useRef<number | null>(null);
  // info 工具参数预览清理计时器（订阅契约要求）
  const streamingToolPreviewClearTimerRef = useRef<number | null>(null);
  // info 计划执行标记（终端不承载，保持空值）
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
      { role: 'assistant', content: message, status: 'failed', error: { detail: message, retryable: true } },
    ]);
    current.setMessagesThreadId(current.currentIdRef.current);
  }, []);

  // info 审批回写：主进程受理后按 approvalId 精确清卡
  const approvalRef = useRef(toolApprovalRequest);
  approvalRef.current = toolApprovalRequest;
  const respondToolApproval = useCallback(
    async (approved: boolean, scope?: 'session'): Promise<void> => {
      const request = approvalRef.current;
      if (!shell || !request) {
        return;
      }
      // info 回写失败保留审批卡并写入可见错误，用户可直接重试
      const markFailed = (): void => {
        setToolApprovalRequest((prev) =>
          prev && prev.approvalId === request.approvalId
            ? { ...prev, submitError: t('agent.toolApproval.respondFailed') }
            : prev,
        );
      };
      try {
        const result = (await shell.invoke('agent:toolApprovalRespond', {
          approvalId: request.approvalId,
          approved,
          ...(scope ? { scope } : {}),
        })) as { ok?: boolean } | null | undefined;
        if (result?.ok === false) {
          markFailed();
          return;
        }
        setToolApprovalRequest((prev) =>
          prev && prev.approvalId === request.approvalId ? null : prev,
        );
      } catch {
        markFailed();
      }
    },
    [shell, t],
  );

  // info 交互门真实接线：cfg 审批/用户输入/错误上限/首包预警由面板承载
  const gates = useYunaInteractionGates({ shell });
  // info 交互门重置（切换会话时清理）
  const resetInteractionGates = gates.resetInteractionGates;
  // info 重置引用：供会话切换 effect 使用，避免 effect 依赖回调
  const resetInteractionGatesRef = useRef(resetInteractionGates);
  resetInteractionGatesRef.current = resetInteractionGates;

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
    setToolApprovalRequest,
    setLastTurnUsage,
    recordThoughtSeconds: streaming.recordThoughtSeconds,
    currentIdRef: threads.currentIdRef,
    workspaceRoot: workspaceRoot ?? null,
    selectedKnowledgeBaseIds,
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

  // info 发送：无会话先自动建会，失败给出可见错误，片段随行透传
  const handleSend = useCallback(
    async (text: string, modelId?: string, segments?: YunaPanelSendSegments): Promise<void> => {
      const request = buildYunaSendRequest(text, segments);
      if (!request) {
        return;
      }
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
      resetInteractionGates();
      await sendMessage(request.text, {
        threadId,
        // info 当前模式随发送传给内核（不拼进文本）
        modeOverride: composerModeRef.current,
        ...(modelId ? { modelIdOverride: modelId } : {}),
        ...(request.segments ? { segments: request.segments } : {}),
        ...(webSearchRef.current !== undefined ? { webSearch: webSearchRef.current } : {}),
        ...(skipModelCheck ? { skipModelCheck: true } : {}),
      });
    },
    [ensureThread, flashComposerAttachErr, resetInteractionGates, sendMessage, skipModelCheck, t],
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
          ...(skipModelCheck ? { skipModelCheck: true } : {}),
        });
      } finally {
        // info 成功/失败后都清空锚点，避免影响下一次普通发送
        editResendIndexRef.current = null;
      }
    },
    [flashComposerAttachErr, resetInteractionGates, sendMessage, skipModelCheck, t],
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
        // info 纯附件消息用附件名占位重发，避免点击重试后静默无动作
        const text = resolveNativeRetryText(message);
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

  // info 会话切换：清理上一会话的临时失败/审批态，避免错误卡跨会话残留
  useEffect(() => {
    setToolApprovalRequest(null);
    setLastTurnUsage(null);
    resetInteractionGatesRef.current();
  }, [threads.currentId]);

  return {
    toolApprovalRequest,
    respondToolApproval,
    lastTurnUsage,
    handleSend,
    handleEditResend,
    stopGeneration,
    onRetryFailedAssistant,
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
