// info AgentManager 嵌入会话：Agent 页复用 yuna threads/chat:send 流式链路（app 域信封）
import { useMemo, useRef } from 'react';
import {
  installPlatformYunaShell,
  useStreamingChat,
} from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { useYunaEmbeddedSession } from '../../../yunaPanel/useYunaEmbeddedSession';
import type {
  YunaPanelChatSource,
  YunaPanelNativeRuntime,
  YunaPanelProps,
} from '../../../yunaPanel/types';
import { createAppEnvelopeShell } from '../utils/appFeatureEnvelope';
import type { AppFeatureContextInput } from '../utils/appFeatureEnvelope';
import { useAgentThreadBinding } from './useAgentThreadBinding';
import type { AgentThreadPhase } from './useAgentThreadBinding';

// info 平台 yuna 壳类型
type YunaShell = NonNullable<Window['yunaShell']>;

// info hook 输入
export interface UseAgentYunaChatParams {
  // info 当前聊天 Agent id（每 Agent 一个线程）
  agentId: string;
  // info Agent 运行时类型（透传给主进程作为身份标识）
  agentType?: string;
  // info 面板翻译函数（发送失败/交互门提示使用真实翻译）
  t: YunaPanelProps['t'];
  // info Agent 绑定工作区根（新建线程作为工作区根；缺省不传）
  workspacePath?: string;
}

// info hook 输出
export interface AgentYunaChatResult {
  // info 面板数据源（发送/中止/流式态）
  source: YunaPanelChatSource;
  // info 原生运行态（消息/用量/审批/重试）
  native: YunaPanelNativeRuntime;
  // info 线程绑定阶段（加载 / 就绪 / 失败）
  phase: AgentThreadPhase;
  // info 重新解析 Agent 线程
  retry: () => void;
}

// info 组装 Agent 页嵌入会话（threads + 流式事件 + 审批 + app 信封）
export function useAgentYunaChat(params: UseAgentYunaChatParams): AgentYunaChatResult {
  const { agentId, agentType = 'claudeCode', t, workspacePath } = params;

  // info 平台壳：主窗口首次使用即安装（幂等），提供 threads/chat 真实通道
  const shell = useMemo<YunaShell | undefined>(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    installPlatformYunaShell();
    return window.yunaShell;
  }, []);

  // info 智能体身份使用 ref：切换 Agent 不重建壳、不重订阅，发送时读取最新值
  const contextRef = useRef<AppFeatureContextInput>({ agentId, agentType });
  contextRef.current = { agentId, agentType };
  // info 信封壳：仅 chat/queue 通道注入 featureType app 与智能体身份
  const envelopeShell = useMemo(
    () => (shell ? createAppEnvelopeShell(shell, () => contextRef.current) : undefined),
    [shell],
  );

  // info 流式运行态（in-flight 路由、nonce、等待态）
  const streaming = useStreamingChat();
  // info Agent 与线程的确定性绑定（每 Agent 一个线程）
  const binding = useAgentThreadBinding({
    shell,
    agentId,
    resetStreamingSession: streaming.resetStreamingSession,
    workspacePath,
  });
  // info 发送/订阅/审批运行态（无会话时自动建会）
  const session = useYunaEmbeddedSession({
    shell: envelopeShell,
    streaming,
    threads: binding.threads,
    ensureThread: binding.ensureThread,
    t,
    panelLabel: '智能体面板',
    workspaceRoot: workspacePath,
  });

  // info 面板数据源：Agent 页固定单会话，不暴露新建/切换入口
  const source = useMemo<YunaPanelChatSource>(
    () => ({
      messages: [],
      isStreaming: streaming.awaitingReply,
      sendMessage: session.handleSend,
      editResend: session.handleEditResend,
      stopGeneration: session.stopGeneration,
      activeSessionId: binding.threads.currentId,
      // info 输入模式与切换回写（原生会话持有状态）
      composerMode: session.composerMode,
      setComposerMode: session.setComposerMode,
    }),
    [
      binding.threads.currentId,
      session.composerMode,
      session.handleEditResend,
      session.handleSend,
      session.setComposerMode,
      session.stopGeneration,
      streaming.awaitingReply,
    ],
  );

  // info 原生运行态（面板直接消费 thread 消息与审批）
  const native = useMemo<YunaPanelNativeRuntime>(
    () => ({
      persistedMessages: binding.threads.messages,
      messagesThreadId: binding.threads.messagesThreadId,
      currentId: binding.threads.currentId,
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
      currentThreadModelId: binding.currentThreadModelId,
      setCurrentThreadModelId: binding.setCurrentThreadModelId,
      composerMode: session.composerMode,
    }),
    [
      binding.currentThreadModelId,
      binding.setCurrentThreadModelId,
      binding.threads.currentId,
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
      binding.threads.messages,
      binding.threads.messagesThreadId,
      streaming.awaitingReply,
      streaming.firstTokenAtRef,
      streaming.streamStartedAtRef,
      streaming.thoughtSecondsByThread,
    ],
  );

  return { source, native, phase: binding.phase, retry: binding.retry };
}
