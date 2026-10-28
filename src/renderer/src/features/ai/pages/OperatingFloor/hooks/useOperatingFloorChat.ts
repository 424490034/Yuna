// info OperatingFloor 嵌入会话数据层：安装平台壳 + app 信封，复用 yunaPanel 线程/流式链路
import { useMemo } from 'react';
import {
  installPlatformYunaShell,
  useStreamingChat,
} from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { createAppEnvelopeShell } from '../../AgentManager/utils/appFeatureEnvelope';
import { useYunaEmbeddedSession } from '../../../yunaPanel/useYunaEmbeddedSession';
import { useYunaEmbeddedThreads } from '../../../yunaPanel/useYunaEmbeddedThreads';
import type {
  YunaPanelChatSource,
  YunaPanelNativeRuntime,
} from '../../../yunaPanel/types';
import type {
  OperatingFloorChatParams,
  OperatingFloorChatResult,
  OperatingFloorYunaShell,
} from '../types';

// info 缺省翻译函数：仅回显 key，避免数据层强依赖 I18nProvider
const fallbackTranslate: NonNullable<OperatingFloorChatParams['t']> = (key) => key;

// info 组装 OperatingFloor 嵌入会话（线程 + 流式事件 + 审批 + app 信封）
export function useOperatingFloorChat(
  params: OperatingFloorChatParams = {},
): OperatingFloorChatResult {
  const {
    t = fallbackTranslate,
    workspaceRoot,
    shell: providedShell,
    selectedKnowledgeBaseIds,
    webSearch,
    panelLabel,
  } = params;

  // info 平台壳：宿主已注入时直接复用，否则安装主窗口壳（幂等）
  const shell = useMemo<OperatingFloorYunaShell | undefined>(() => {
    if (providedShell) {
      return providedShell;
    }
    if (typeof window === 'undefined') {
      return undefined;
    }
    installPlatformYunaShell();
    return window.yunaShell;
  }, [providedShell]);

  // info app 信封壳：仅 chat/queue 通道注入 featureType=app，其余通道原样透传
  const envelopeShell = useMemo(
    () => (shell ? createAppEnvelopeShell(shell, () => ({})) : undefined),
    [shell],
  );

  // info 流式运行态（in-flight 路由、nonce、等待态）
  const streaming = useStreamingChat();
  // info 线程与消息历史（与 IDE 共享同一 thread 存储）
  const threadsApi = useYunaEmbeddedThreads({
    shell,
    resetStreamingSession: streaming.resetStreamingSession,
    cwd: workspaceRoot,
  });
  // info 发送/订阅/审批运行态（无会话时自动建会）
  const session = useYunaEmbeddedSession({
    shell: envelopeShell,
    streaming,
    threads: threadsApi.threads,
    ensureThread: threadsApi.ensureThread,
    t,
    workspaceRoot,
    selectedKnowledgeBaseIds,
    webSearch,
    panelLabel,
  });

  // info 会话列表项（线程即会话）
  const sessions = useMemo(
    () => threadsApi.threads.threads.map((thread) => ({ id: thread.id, title: thread.title })),
    [threadsApi.threads.threads],
  );

  // info 面板数据源
  const source = useMemo<YunaPanelChatSource>(
    () => ({
      messages: [],
      isStreaming: streaming.awaitingReply,
      sendMessage: session.handleSend,
      editResend: session.handleEditResend,
      stopGeneration: session.stopGeneration,
      activeSessionId: threadsApi.threads.currentId,
      createSession: threadsApi.createThread,
      sessions,
      selectSession: threadsApi.selectThread,
      sessionsLoading: threadsApi.loading,
      // info 输入模式与切换回写（原生会话持有状态）
      composerMode: session.composerMode,
      setComposerMode: session.setComposerMode,
    }),
    [
      session.composerMode,
      session.handleEditResend,
      session.handleSend,
      session.setComposerMode,
      session.stopGeneration,
      sessions,
      streaming.awaitingReply,
      threadsApi.createThread,
      threadsApi.loading,
      threadsApi.selectThread,
      threadsApi.threads.currentId,
    ],
  );

  // info 原生运行态（面板直接消费 thread 消息与审批）
  const native = useMemo<YunaPanelNativeRuntime>(
    () => ({
      persistedMessages: threadsApi.threads.messages,
      messagesThreadId: threadsApi.threads.messagesThreadId,
      currentId: threadsApi.threads.currentId,
      awaitingReply: streaming.awaitingReply,
      lastTurnUsage: session.lastTurnUsage,
      thoughtSecondsByThread: streaming.thoughtSecondsByThread,
      streamStartedAtRef: streaming.streamStartedAtRef,
      firstTokenAtRef: streaming.firstTokenAtRef,
      toolApprovalRequest: session.toolApprovalRequest,
      respondToolApproval: session.respondToolApproval,
      onRetryFailedAssistant: session.onRetryFailedAssistant,
      currentThreadModelId: threadsApi.currentThreadModelId,
      setCurrentThreadModelId: threadsApi.setCurrentThreadModelId,
      composerMode: session.composerMode,
      selectedKnowledgeBaseIds,
    }),
    [
      selectedKnowledgeBaseIds,
      session.composerMode,
      session.lastTurnUsage,
      session.onRetryFailedAssistant,
      session.respondToolApproval,
      session.toolApprovalRequest,
      streaming.awaitingReply,
      streaming.firstTokenAtRef,
      streaming.streamStartedAtRef,
      streaming.thoughtSecondsByThread,
      threadsApi.currentThreadModelId,
      threadsApi.setCurrentThreadModelId,
      threadsApi.threads.currentId,
      threadsApi.threads.messages,
      threadsApi.threads.messagesThreadId,
    ],
  );

  return { shell, threadsApi, source, native };
}
