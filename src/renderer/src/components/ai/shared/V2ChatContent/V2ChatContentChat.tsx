// info V2ChatContentChat — V2ChatContent 的 chat 状态管理包装
// info 支持两种模式：
// info   1. 独立模式（chatId）：内部使用 useChatWithHistory（@ai-sdk/react + IpcChatTransport）
// info   2. 桥接模式（chat）：接收外部 UseAiChatResult，映射为 V2ChatContent 的 props
// info 适合需要独立 chat 状态管理的场景，或已有 useAiChat 结果但希望使用 V2ChatContent 渲染的场景

import { useMemo, useCallback, useEffect, type JSX } from 'react';
import { V2ChatContent } from './index';
import { useChatWithHistory } from '../hooks/useChatWithHistory';
import type { V2ChatContentProps } from './index';
import type { ChatHistoryMessage } from '../hooks/useChatWithHistory';
import type { AiChatMessage, UseAiChatResult, PendingApproval } from '../hooks/useAiChat';
import { useToolApprovalComposerOverrides } from '../Messages/Inputbar/composer/useToolApprovalComposerOverrides';
import type { ComposerContextValue } from '../Messages/Inputbar/composer/ComposerContext';
import {
  registerUnifiedStreamSender,
  unregisterUnifiedStreamSender,
} from '../transport/unifiedStreamSender';

// info V2ChatContentChat Props
export interface V2ChatContentChatProps extends Omit<
  V2ChatContentProps,
  'messages' | 'isStreaming' | 'error' | 'onSendMessage' | 'onStopGeneration'
> {
  // info 独立模式：对话 ID（用于 useChatWithHistory 的 Chat 实例隔离）
  chatId?: string;
  // info 桥接模式：外部 UseAiChatResult（来自 useAiChat 的现有状态）
  chat?: UseAiChatResult;
  // info 初始消息列表（可选，独立模式时使用）
  initialMessages?: ChatHistoryMessage[];
  // info 对话错误回调（可选，独立模式时使用）
  onChatError?: (error: Error) => void;
  // info 发送消息时透传的请求体扩展字段（如 agentSessionParams，IpcChatTransport 据此走 Agent Session 路径）
  sendExtraBody?: Record<string, unknown>;
}

/**
 * V2ChatContentChat — V2ChatContent 的 chat 状态管理包装。
 *
 * 支持两种模式：
 * - **独立模式** (`chatId`)：内部使用 `@ai-sdk/react` 的 Chat + useChat 管理流式对话状态，
 *   通过 IpcChatTransport 与后端通信。适合不需要自定义 API 的简单场景。
 * - **桥接模式** (`chat`)：接收外部 `UseAiChatResult`（来自 `useAiChat`），
 *   将其 messages/isStreaming/sendMessage/stopGeneration 映射为 V2ChatContent 的 props。
 *   适合已有 useAiChat 状态但希望使用 V2ChatContent 渲染的场景。
 *
 * 使用方式：
 * ```tsx
 * // 独立模式
 * <V2ChatContentChat
 *   chatId="terminal-ai-001"
 *   config={config}
 * />
 *
 * // 桥接模式
 * <V2ChatContentChat
 *   chat={terminalChat}
 *   config={config}
 * />
 * ```
 */
export function V2ChatContentChat({
  chatId,
  chat,
  initialMessages = [],
  onChatError,
  sendExtraBody,
  config,
  ...rest
}: V2ChatContentChatProps): JSX.Element {
  // ─── 独立模式：useChatWithHistory ──────────────────────────────────────
  const chatWithHistory = useChatWithHistory(chatId ?? '', initialMessages, {
    onError: onChatError,
  });

  // ─── 选择消息源 ─────────────────────────────────────────────────────────
  const hasChat = !!chat;

  // info 消息列表：桥接模式用 chat.messages，独立模式用 useChatWithHistory 的结果
  const messages = useMemo<AiChatMessage[]>(() => {
    if (hasChat) {
      return chat?.messages ?? [];
    }
    return chatWithHistory.messages.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      ...(m.thinking ? { thinking: m.thinking } : {}),
      ...(m.toolParts?.length ? { toolParts: m.toolParts } : {}),
      timestamp: m.timestamp ?? Date.now(),
    }));
  }, [hasChat, chat, chatWithHistory.messages]);

  // info 流式状态
  const isStreaming = useMemo<boolean>(() => {
    if (hasChat) {
      return chat?.isStreaming ?? false;
    }
    const status = chatWithHistory.status;
    return status === 'submitted' || status === 'streaming';
  }, [hasChat, chat, chatWithHistory.status]);

  // info 错误信息
  const errorMessage = useMemo<string | null>(() => {
    if (hasChat) {
      return chat?.chatError ?? null;
    }
    const err = chatWithHistory.error;
    return err ? err.message : null;
  }, [hasChat, chat, chatWithHistory.error]);

  // info 发送消息
  // info 独立模式：capabilities（files/knowledgeBaseIds/references/webSearch/plan 等）
  // info 合并进请求体 — reasoningEffort/parentAnchorId 进顶层，其余并入 edgeParams
  // info （与 IpcChatTransport 的 transportBody 结构保持一致：顶层键 + edgeParams 子对象）
  const handleSendMessage = useCallback(
    (
      message: string,
      modelId?: string,
      capabilities?: Record<string, unknown>,
    ) => {
      if (hasChat) {
        chat?.sendMessage?.(message, modelId, capabilities as never);
      } else {
        // info 空 chatId 守卫：独立模式下会话未就绪（如 mount-ensure 竞态首帧）时拒绝发送，
        // info 避免消息进入无效 topic（主进程对空 conversationId 会回退 'default' 造成错挂）
        if (!chatId) return;
        const {
          reasoningEffort,
          parentAnchorId,
          ...edgeCapabilities
        } = capabilities ?? {};
        const staticEdgeParams = (sendExtraBody?.edgeParams ?? {}) as Record<
          string,
          unknown
        >;
        chatWithHistory.sendMessage(message, {
          modelId,
          extraBody: {
            ...(sendExtraBody ?? {}),
            ...(reasoningEffort !== undefined ? { reasoningEffort } : {}),
            ...(parentAnchorId !== undefined ? { parentAnchorId } : {}),
            edgeParams: {
              ...staticEdgeParams,
              ...edgeCapabilities,
            },
          },
        });
      }
    },
    [hasChat, chat, chatId, chatWithHistory, sendExtraBody],
  );

  // info 停止生成
  const handleStopGeneration = useCallback(() => {
    if (hasChat) {
      chat?.stopGeneration?.();
    } else {
      chatWithHistory.stop();
    }
  }, [hasChat, chat, chatWithHistory]);

  // info 独立模式：向共享层注册当前会话的发送能力（E2E 引导发送器等外部调用方经此通道发送）
  // info 每次渲染覆盖为最新闭包（capabilities → edgeParams 合并语义与组件内发送完全一致）
  useEffect(() => {
    if (hasChat) return;
    const sender = (
      text: string,
      modelId?: string,
      capabilities?: Record<string, unknown>,
    ) => handleSendMessage(text, modelId, capabilities);
    registerUnifiedStreamSender(sender);
    return () => unregisterUnifiedStreamSender(sender);
  }, [hasChat, handleSendMessage]);

  // info 待审批工具列表（桥接/独立模式统一转换为 PendingApproval[]）
  const chatPendingApprovals = useMemo<PendingApproval[]>(() => {
    if (hasChat) {
      return chat?.pendingApprovals ?? [];
    }
    return chatWithHistory.pendingApprovals.map((a) => ({
      approvalId: a.approvalId,
      toolCallId: a.toolCallId,
      toolName: a.toolName,
      toolArgs: a.toolArgs ?? {},
    }));
  }, [hasChat, chat, chatWithHistory.pendingApprovals]);

  // info 批准审批（桥接/独立模式分发）
  const handleApproveApproval = useCallback(
    (approvalId: string, updatedInput?: Record<string, unknown>) => {
      if (hasChat) {
        chat?.approveApproval?.(approvalId, updatedInput);
      } else {
        chatWithHistory.approveApproval(approvalId, updatedInput);
      }
    },
    [hasChat, chat, chatWithHistory],
  );

  // info 拒绝审批（桥接/独立模式分发）
  const handleDenyApproval = useCallback(
    (approvalId: string) => {
      if (hasChat) {
        chat?.denyApproval?.(approvalId);
      } else {
        chatWithHistory.denyApproval(approvalId);
      }
    },
    [hasChat, chat, chatWithHistory],
  );

  // info 会话级自动审批开关状态（桥接/独立模式取值）
  const sessionAutoApprove = hasChat
    ? (chat?.sessionAutoApprove ?? false)
    : chatWithHistory.sessionAutoApprove;

  // info 切换会话级自动审批开关（桥接/独立模式分发）
  const handleToggleSessionAutoApprove = useCallback(
    (checked: boolean) => {
      if (hasChat) {
        chat?.setSessionAutoApprove?.(checked);
      } else {
        chatWithHistory.setSessionAutoApprove(checked);
      }
    },
    [hasChat, chat, chatWithHistory],
  );

  // info 生成审批 Composer 覆盖层并注入 composerContext
  const overrides = useToolApprovalComposerOverrides({
    pendingApprovals: chatPendingApprovals,
    approveApproval: handleApproveApproval,
    denyApproval: handleDenyApproval,
    sessionAutoApprove,
    onToggleSessionAutoApprove: handleToggleSessionAutoApprove,
  });

  const composerContext = useMemo<ComposerContextValue>(
    () => ({ overrides }),
    [overrides],
  );

  // info 独立模式默认重生成通道：映射 chatWithHistory.regenerateFrom（锚点语义，统一流）
  // info 外部显式传入 onRegenerateFrom/regenerateMode 时（rest 展开）以外部的为准
  const handleRegenerateFrom = useCallback(
    (anchorMessageId: string) => {
      if (hasChat) return;
      chatWithHistory.regenerateFrom(anchorMessageId);
    },
    [hasChat, chatWithHistory],
  );

  // info 独立模式默认删除通道：映射 chatWithHistory.deleteMessage（DB 单行删除 + 本地同步）
  const handleDeleteMessage = useCallback(
    (messageId: string) => {
      if (hasChat) return;
      void chatWithHistory.deleteMessage(messageId);
    },
    [hasChat, chatWithHistory],
  );

  return (
    <V2ChatContent
      config={config}
      // info 独立模式默认重生成（锚点语义）；置于 rest 前保证外部显式值可覆盖
      regenerateMode="anchor"
      onRegenerateFrom={handleRegenerateFrom}
      messages={messages}
      isStreaming={isStreaming}
      error={errorMessage}
      onSendMessage={handleSendMessage}
      onStopGeneration={handleStopGeneration}
      // info 独立模式默认删除通道；外部显式 onDeleteMessage（rest 展开）可覆盖
      onDeleteMessage={handleDeleteMessage}
      composerContext={composerContext}
      {...rest}
    />
  );
}
