// info 嵌入 yuna 会话：终端/壁纸入口复用 yuna threads/chat:send 流式链路，不再经旧内核 useAiChat
import { useMemo, useRef } from 'react';
import {
  installPlatformYunaShell,
  useStreamingChat,
} from '../panelEntry';
import { useYunaEmbeddedSession } from './useYunaEmbeddedSession';
import { useYunaEmbeddedThreads } from './useYunaEmbeddedThreads';
import type { YunaEmbeddedThreadsApi } from './useYunaEmbeddedThreads';
import { createTerminalEnvelopeShell } from './terminalFeatureEnvelope';
import type { TerminalAiMode, TerminalFeatureContextInput } from './terminalFeatureEnvelope';
import type { YunaPanelChatSource, YunaPanelNativeRuntime, YunaPanelProps } from './types';

// info 平台 yuna 壳类型
type YunaShell = NonNullable<Window['yunaShell']>;

// info hook 输入
export interface UseYunaEmbeddedChatParams {
  // info 终端工作模式（ACP 分流依据）；非终端入口省略
  mode?: TerminalAiMode;
  // info 终端工作目录
  cwd?: string;
  // info 线程固定工作区根（抽屉固定工作区；缺省回落 cwd）
  threadWorkspaceRoot?: string;
  // info 读取终端快照（发送时惰性取，取不到时省略）
  getTerminalSnapshot?: () => string | undefined;
  // info 终端会话标识
  sessionKey?: string;
  // info 终端标签标题（随 featureContext 透传）
  terminalTitle?: string;
  // info 面板翻译函数
  t: YunaPanelProps['t'];
  // info 交互门降级文案中的面板名称（缺省终端面板）
  panelLabel?: string;
  // info 宿主常驻的知识库选择（发送时与内联 chip 合并去重）
  selectedKnowledgeBaseIds?: number[];
  // info 按轮联网开关（缺省维持既有工具面；显式 false 本轮禁用联网）
  webSearch?: boolean;
  // info 自定义平台壳信封装饰（壁纸等非终端入口注入自己的 feature 信封）；缺省注入终端信封
  createEnvelopeShell?: (baseShell: YunaShell) => YunaShell;
}

// info hook 输出
export interface YunaEmbeddedChatResult {
  // info 面板数据源（会话列表/发送/中止/流式态）
  source: YunaPanelChatSource;
  // info 原生运行态（消息/用量/审批/重试）
  native: YunaPanelNativeRuntime;
  // info 线程 API（宿主渲染对话 Tab 栏时读取列表/切换/新建/刷新）
  threadsApi: YunaEmbeddedThreadsApi;
  // info 平台壳（宿主渲染对话 Tab 栏时执行重命名/删除/全文检索）
  shell: YunaShell | undefined;
  // info 自动审批是否生效（诊断用）
  autoApproveActive: boolean;
  // info 当前发送未支持的 capabilities 字段
  unsupportedCapabilities: readonly string[];
}

// info 组装嵌入会话（threads + 流式事件 + 审批 + feature 信封）
export function useYunaEmbeddedChat(params: UseYunaEmbeddedChatParams): YunaEmbeddedChatResult {
  const { mode = 'resident', cwd, threadWorkspaceRoot, getTerminalSnapshot, sessionKey, terminalTitle, t, panelLabel, selectedKnowledgeBaseIds, webSearch, createEnvelopeShell } = params;

  // info 平台壳：主窗口/终端窗口首次使用即安装（幂等），提供 threads/chat 真实通道
  const shell = useMemo<YunaShell | undefined>(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    installPlatformYunaShell();
    return window.yunaShell;
  }, []);

  // info 信封上下文使用 ref：模式/目录变化不重建壳、不重订阅
  const contextRef = useRef<{
    mode: TerminalAiMode;
    cwd?: string;
    sessionKey?: string;
    terminalTitle?: string;
  }>({
    mode,
    cwd,
    sessionKey,
    terminalTitle,
  });
  contextRef.current = { mode, cwd, sessionKey, terminalTitle };
  // info 快照读取器单独用 ref 固定，发送时才真正读取终端输出
  const snapshotReaderRef = useRef(getTerminalSnapshot);
  snapshotReaderRef.current = getTerminalSnapshot;
  // info 信封壳：拦截 chat:send/queue:enqueue/editResend 注入 featureType/featureContext
  const envelopeShell = useMemo(
    () => {
      if (!shell) {
        return undefined;
      }
      // info 调用方自带信封装饰时优先使用（壁纸等非终端入口）
      if (createEnvelopeShell) {
        return createEnvelopeShell(shell);
      }
      return createTerminalEnvelopeShell(shell, (): TerminalFeatureContextInput => ({
        ...contextRef.current,
        terminalSnapshot: snapshotReaderRef.current?.(),
      }));
    },
    [createEnvelopeShell, shell],
  );

  // info 流式运行态（in-flight 路由、nonce、等待态）
  const streaming = useStreamingChat();
  // info 线程与消息历史（与 IDE 共享同一 thread 存储；工作区固定为抽屉目录）
  const threadsApi = useYunaEmbeddedThreads({
    shell,
    resetStreamingSession: streaming.resetStreamingSession,
    cwd,
    threadWorkspaceRoot,
  });
  // info 发送/订阅/审批运行态（无会话时自动建会）
  const session = useYunaEmbeddedSession({
    shell: envelopeShell,
    streaming,
    threads: threadsApi.threads,
    ensureThread: threadsApi.ensureThread,
    t,
    workspaceRoot: threadWorkspaceRoot ?? cwd,
    selectedKnowledgeBaseIds,
    webSearch,
    // info 终端 ACP（claude/opencode）由主进程路由模型，跳过 yuna 模型门
    skipModelCheck: mode !== 'resident',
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
      // info 四个交互门：面板真实承载可变审批/提问/恢复决策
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
      selectedKnowledgeBaseIds,
    }),
    [
      selectedKnowledgeBaseIds,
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
    autoApproveActive: session.autoApproveActive,
    unsupportedCapabilities: session.unsupportedCapabilities,
  };
}
