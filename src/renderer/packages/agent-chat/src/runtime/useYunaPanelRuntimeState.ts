// info 面板运行态解析：原生 yuna 会话优先，回落旧内核投影
import { useMemo } from 'react';
import { useYunaLegacyBridge } from './useYunaLegacyBridge';
import { projectNativeMessages } from './nativeMessages';
import type { YunaPanelChatSource, YunaPanelNativeRuntime, YunaPanelProps } from './types';

// info 运行态解析入参
export interface UseYunaPanelRuntimeStateParams {
  // info 宿主真实对话源
  chat: YunaPanelChatSource;
  // info 原生 yuna 运行态（提供时跳过旧内核投影）
  native?: YunaPanelNativeRuntime;
  // info 已注入模型 id 的对话源（旧内核桥接使用）
  bridgedChat: YunaPanelChatSource;
}

// info 运行态解析结果
export interface YunaPanelRuntimeState {
  // info 是否存在对话
  hasConversation: boolean;
  // info 是否等待模型输出
  awaitingReply: boolean;
  // info 面板消息
  persistedMessages: YunaPanelProps['persistedMessages'];
  // info 最后一轮 Token 用量
  lastTurnUsage: YunaPanelProps['lastTurnUsage'];
  // info 各线程思考耗时
  thoughtSecondsByThread: YunaPanelProps['thoughtSecondsByThread'];
  // info 流式开始时间引用
  streamStartedAtRef: YunaPanelProps['streamStartedAtRef'];
  // info 首 token 时间引用
  firstTokenAtRef: YunaPanelProps['firstTokenAtRef'];
  // info 审批卡数据源
  toolApprovalRequest: YunaPanelProps['toolApprovalRequest'];
  // info 审批回写
  respondToolApproval: YunaPanelProps['respondToolApproval'];
  // info 失败轮重试
  onRetryFailedAssistant: YunaPanelProps['onRetryFailedAssistant'];
  // info 始终允许工具回调
  onAllowAlwaysToolApproval: YunaPanelProps['onAllowAlwaysToolApproval'];
}

// info 解析面板运行态（原生优先，旧内核兜底）
export function useYunaPanelRuntimeState(
  params: UseYunaPanelRuntimeStateParams,
): YunaPanelRuntimeState {
  const { chat, native, bridgedChat } = params;

  // info 原生消息：过滤尾部空白 assistant，避免空白气泡
  const nativeMessages = useMemo(
    () => (native ? projectNativeMessages(native.persistedMessages) : null),
    [native],
  );
  // info 是否存在对话：原生消息/等待态优先
  const hasConversation = native
    ? (nativeMessages?.length ?? 0) > 0 || native.awaitingReply
    : chat.messages.length > 0 || chat.isStreaming;
  // info 是否等待模型输出：原生会话由 chat 事件驱动
  const awaitingReply = native ? native.awaitingReply : false;

  // info 旧内核运行态桥接：消息投影、Token 用量、耗时、审批与重试
  const legacy = useYunaLegacyBridge({ chat: bridgedChat });

  return {
    hasConversation,
    awaitingReply,
    persistedMessages: nativeMessages ?? legacy.persistedMessages,
    lastTurnUsage: native ? native.lastTurnUsage : legacy.lastTurnUsage,
    thoughtSecondsByThread: native ? native.thoughtSecondsByThread : legacy.thoughtSecondsByThread,
    streamStartedAtRef: native ? native.streamStartedAtRef : legacy.streamStartedAtRef,
    firstTokenAtRef: native ? native.firstTokenAtRef : legacy.firstTokenAtRef,
    toolApprovalRequest: native ? native.toolApprovalRequest : legacy.toolApprovalRequest,
    respondToolApproval: native ? native.respondToolApproval : legacy.respondToolApproval,
    onRetryFailedAssistant: native ? native.onRetryFailedAssistant : legacy.onRetryFailedAssistant,
    onAllowAlwaysToolApproval: legacy.onAllowAlwaysToolApproval,
  };
}
