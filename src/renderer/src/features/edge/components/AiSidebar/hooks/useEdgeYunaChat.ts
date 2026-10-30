// info Edge 侧栏嵌入会话：复用 yuna threads/chat:send 流式链路，携带 browser 信封
import { useCallback, useMemo, useRef } from 'react';
import {
  installPlatformYunaShell,
  useStreamingChat,
} from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { useYunaEmbeddedThreads } from '../../../../ai/yunaPanel/useYunaEmbeddedThreads';
import type {
  YunaPanelChatSource,
  YunaPanelNativeRuntime,
  YunaPanelProps,
} from '../../../../ai/yunaPanel/types';
import { createBrowserEnvelopeShell } from '../utils/browserFeatureEnvelope';
import type { EdgeTabInfo, EdgeYunaChatResult } from '../types';
import { useEdgeYunaSession } from './useEdgeYunaSession';

// info 平台 yuna 壳类型
type YunaShell = NonNullable<Window['yunaShell']>;

// info hook 输入
export interface UseEdgeYunaChatParams {
  // info 当前激活标签页（无标签时省略 browserTab）
  tabInfo: EdgeTabInfo | null;
  // info 当前项目根（新建线程作为工作区根；缺省不传）
  cwd?: string;
  // info 本轮联网搜索开关（宿主 Composer 切换）
  webSearch?: boolean;
  // info yuna 翻译函数（失败/无模型/会话占用等提示使用本地化文案）
  t: YunaPanelProps['t'];
}

// info 组装 Edge 侧栏嵌入会话（threads + 流式事件 + 审批 + browser 信封 + capabilities）
export function useEdgeYunaChat(params: UseEdgeYunaChatParams): EdgeYunaChatResult {
  const { tabInfo, cwd, webSearch, t } = params;

  // info 平台壳：主窗口首次使用即安装（幂等），提供 threads/chat 真实通道
  const shell = useMemo<YunaShell | undefined>(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    installPlatformYunaShell();
    return window.yunaShell;
  }, []);

  // info 标签页上下文使用 ref：切换标签不重建壳、不重订阅，发送时读取最新值
  const tabRef = useRef<{ url: string; title: string } | null>(null);
  tabRef.current = tabInfo ? { url: tabInfo.url, title: tabInfo.title } : null;
  // info 发送时实时读取当前标签页上下文
  const readContext = useCallback(() => ({ browserTab: tabRef.current }), []);
  // info 信封壳：拦截 chat:send/queue:enqueue/editResend 注入 featureType/featureContext
  const envelopeShell = useMemo(
    () => (shell ? createBrowserEnvelopeShell(shell, readContext) : undefined),
    [readContext, shell],
  );

  // info 流式运行态（in-flight 路由、nonce、等待态）
  const streaming = useStreamingChat();
  // info 线程与消息历史（与 IDE 共享同一 thread 存储）
  const threadsApi = useYunaEmbeddedThreads({
    shell,
    resetStreamingSession: streaming.resetStreamingSession,
    cwd,
  });
  // info 发送/订阅/审批运行态（无会话时自动建会）
  const session = useEdgeYunaSession({
    shell: envelopeShell,
    streaming,
    threads: threadsApi.threads,
    ensureThread: threadsApi.ensureThread,
    t,
    workspaceRoot: cwd,
    webSearch,
  });

  // info 嵌入会话发送入口（稳定引用）
  const sessionHandleSend = session.handleSend;

  // info capabilities 发送入口（第三参为 capabilities，片段不参与 E2E 引导）
  const sendWithCapabilities = useCallback(
    (text: string, modelId?: string, capabilities?: Record<string, unknown>) =>
      sessionHandleSend(text, modelId, undefined, capabilities),
    [sessionHandleSend],
  );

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
      sendMessage: sessionHandleSend,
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
      session.setComposerMode,
      session.stopGeneration,
      sessionHandleSend,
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
      // info 四个交互门由面板真实承载
      cfgApprovalRequest: session.cfgApprovalRequest,
      respondCfgApproval: session.respondCfgApproval,
      cfgApprovalSubmitting: session.cfgApprovalSubmitting,
      userInputRequest: session.userInputRequest,
      onUserInputSubmit: session.onUserInputSubmit,
      mistakeLimitRequest: session.mistakeLimitRequest,
      respondMistakeLimit: session.respondMistakeLimit,
      firstChunkGateRequest: session.firstChunkGateRequest,
      respondFirstChunkGate: session.respondFirstChunkGate,
      onRetryFailedAssistant: session.onRetryFailedAssistant,
      currentThreadModelId: threadsApi.currentThreadModelId,
      setCurrentThreadModelId: threadsApi.setCurrentThreadModelId,
      composerMode: session.composerMode,
    }),
    [
      session.cfgApprovalRequest,
      session.cfgApprovalSubmitting,
      session.composerMode,
      session.firstChunkGateRequest,
      session.lastTurnUsage,
      session.mistakeLimitRequest,
      session.onRetryFailedAssistant,
      session.onUserInputSubmit,
      session.respondCfgApproval,
      session.respondFirstChunkGate,
      session.respondMistakeLimit,
      session.respondToolApproval,
      session.toolApprovalRequest,
      session.userInputRequest,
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

  return {
    source,
    native,
    threadsApi,
    shell,
    sendWithCapabilities,
    autoApproveActive: session.autoApproveActive,
    unsupportedCapabilities: session.unsupportedCapabilities,
  };
}
