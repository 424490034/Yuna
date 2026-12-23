// info 旧内核运行态桥接：消息投影、Token 用量、思考耗时、审批与失败重试
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import {
  buildToolApprovalBinding,
  deriveLastTurnUsage,
  findRetryUserMessage,
  projectLegacyMessages,
  resolveRetryText,
  toPanelChatMessages,
} from './messageMapping';
import type {
  YunaPanelChatMessage,
  YunaPanelChatSource,
  YunaPanelProps,
} from './types';

// info 桥接结果：直接供 AgentChatPanel 消费
export interface YunaLegacyBridgeResult {
  // info 面板持久化消息（已过滤空 assistant / 映射思考与工具）
  persistedMessages: YunaPanelProps['persistedMessages'];
  // info 最后一轮 Token 用量
  lastTurnUsage: YunaPanelProps['lastTurnUsage'];
  // info 各会话已结束回合的思考耗时（秒）
  thoughtSecondsByThread: Record<string, number>;
  // info 流式开始时间引用（面板计时用）
  streamStartedAtRef: RefObject<number | null>;
  // info 首 token 时间引用（面板计时用）
  firstTokenAtRef: RefObject<number | null>;
  // info 面板审批卡数据源
  toolApprovalRequest: YunaPanelProps['toolApprovalRequest'];
  // info 面板审批决策回调
  respondToolApproval: YunaPanelProps['respondToolApproval'];
  // info 面板「始终允许」回调
  onAllowAlwaysToolApproval: YunaPanelProps['onAllowAlwaysToolApproval'];
  // info 失败轮重试入口
  onRetryFailedAssistant: NonNullable<YunaPanelProps['onRetryFailedAssistant']>;
}

// info 判断回合是否产生过程内容（思考/工具/用量），用于展示耗时
function hasTurnProcess(message: YunaPanelChatMessage | undefined): boolean {
  if (!message || message.role !== 'assistant') {
    return false;
  }
  return Boolean(
    message.thinking?.trim() ||
      message.tokenUsage ||
      (message.toolParts?.length ?? 0) > 0,
  );
}

// info 组装旧内核到面板运行态的桥接
export function useYunaLegacyBridge(params: {
  chat: YunaPanelChatSource;
}): YunaLegacyBridgeResult {
  const { chat } = params;

  // info 当前会话标识（思考耗时按会话隔离）
  const currentId = chat.activeSessionId ?? null;
  // info 流式开始时间引用
  const streamStartedAtRef = useRef<number | null>(null);
  // info 首 token 时间引用（当前内核不提供，保持空值）
  const firstTokenAtRef = useRef<number | null>(null);
  // info 最新对话源引用（重试回调避免闭包陈旧）
  const chatRef = useRef(chat);
  chatRef.current = chat;
  // info 上一轮流式耗时（含会话归属），用于 Token 用量事件晚到时补齐展示锚点
  const lastStreamSecondsRef = useRef<{ sessionId: string | null; seconds: number } | null>(null);
  // info 各会话思考耗时表
  const [thoughtSecondsByThread, setThoughtSecondsByThread] = useState<Record<string, number>>({});

  // info 旧内核消息 → 面板持久化消息（含错误失败态）
  const projection = useMemo(
    () =>
      toPanelChatMessages({
        messages: chat.messages,
        errorMessage: chat.errorMessage,
      }),
    [chat.messages, chat.errorMessage],
  );

  // info 最后一轮 Token 用量
  const lastTurnUsage = useMemo(() => deriveLastTurnUsage(chat.messages), [chat.messages]);

  // info 待审批项与旧内核审批回调的绑定
  const approval = useMemo(
    () =>
      buildToolApprovalBinding({
        pending: chat.pendingApprovals,
        approve: chat.approveApproval,
        deny: chat.denyApproval,
        alwaysAllow: chat.alwaysAllowApproval,
      }),
    [
      chat.pendingApprovals,
      chat.approveApproval,
      chat.denyApproval,
      chat.alwaysAllowApproval,
    ],
  );

  // info 记录真实生成耗时：流结束且有过程内容时写入会话耗时表
  useEffect(() => {
    if (chat.isStreaming) {
      if (streamStartedAtRef.current === null) {
        streamStartedAtRef.current = Date.now();
      }
      return;
    }
    // info 本轮流开始时间
    const startedAt = streamStartedAtRef.current;
    streamStartedAtRef.current = null;
    // info 实际耗时（秒）：用量事件晚到时复用本会话上一轮流耗时
    let seconds: number | null = null;
    if (startedAt !== null) {
      seconds = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
      lastStreamSecondsRef.current = { sessionId: currentId, seconds };
    } else if (lastStreamSecondsRef.current?.sessionId === currentId) {
      seconds = lastStreamSecondsRef.current.seconds;
    }
    if (seconds === null || !currentId) {
      return;
    }
    // info 本轮尾部消息（无过程内容时不展示耗时）
    const last = chat.messages[chat.messages.length - 1];
    if (!hasTurnProcess(last)) {
      return;
    }
    setThoughtSecondsByThread((prev) =>
      prev[currentId] === seconds ? prev : { ...prev, [currentId]: seconds },
    );
  }, [chat.isStreaming, chat.messages, currentId]);

  // info 失败轮重试：定位失败 assistant 前的用户消息并原样重发
  const handleRetryFailedAssistant = useCallback((assistantIndex: number) => {
    // info 最新对话源
    const current = chatRef.current;
    if (current.isStreaming) {
      return;
    }
    // info 重试锚点用户消息
    const anchor = findRetryUserMessage(
      projectLegacyMessages(current.messages),
      assistantIndex,
    );
    if (!anchor) {
      return;
    }
    // info 锚点是否有可重生成正文（内核空正文锚点会静默 no-op）
    const hasText = anchor.content.trim().length > 0;
    // info 锚点是否在当前内核可用（历史-only 锚点不可重生成）
    const canRegenerate =
      hasText &&
      anchor.id !== undefined &&
      current.regenerateFrom !== undefined &&
      (current.canRegenerateFrom?.(anchor.id) ?? true);
    // info 优先走内核锚点重生成（原位替换，不重复追加用户消息）
    if (canRegenerate && anchor.id) {
      current.regenerateFrom?.(anchor.id);
      return;
    }
    // info 锚点不可用时降级为真实重发（纯附件用附件占位文案）
    const retryText = resolveRetryText(anchor);
    if (retryText) {
      void current.sendMessage(retryText);
    }
  }, []);

  return {
    persistedMessages: projection.persistedMessages,
    lastTurnUsage,
    thoughtSecondsByThread,
    streamStartedAtRef,
    firstTokenAtRef,
    toolApprovalRequest: approval.request,
    respondToolApproval: approval.respond,
    onAllowAlwaysToolApproval: approval.allowAlways,
    onRetryFailedAssistant: handleRetryFailedAssistant,
  };
}
