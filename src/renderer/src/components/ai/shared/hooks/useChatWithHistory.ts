// info useChatWithHistory — 使用 ai SDK Chat + useChat 实现流式对话
// info 基于 IpcChatTransport (nodeServer + IPC 事件)，替换旧的 useStreamChat (POST + 模拟流式)
// info  的 useChatWithHistory 架构
// info F73: per-chatId 状态隔离 — 每个标签页/终端独立 Chat 实例，切换不丢消息、后台流不中断

import { useEffect, useMemo, useCallback, useState } from 'react';
import { Chat, useChat } from '@ai-sdk/react';
import { IpcChatTransport } from '../transport/IpcChatTransport';
import type { UIMessage } from 'ai';
import { ipcRendererInvoke } from '../../../../utils/ipcRenderer/ipcBasics';
import { IpcMainKey } from '../../../../consts/ipcRenderer';

// info 消息类型（与 AiChatMessage 对齐）
export interface ChatHistoryMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  timestamp?: number;
}

// info 待审批工具信息（与 useAiChat 的 PendingApproval 对齐）
export interface ChatPendingApproval {
  approvalId: string;
  toolCallId: string;
  toolName: string;
  toolArgs?: Record<string, unknown>;
}

// info 发送消息选项
interface SendMessageOptions {
  modelId?: string;
  extraBody?: Record<string, unknown>;
}

// info useChatWithHistory 返回值
export interface UseChatWithHistoryReturn {
  messages: ChatHistoryMessage[];
  status: 'submitted' | 'streaming' | 'ready' | 'error';
  error: Error | undefined;
  sendMessage: (text: string, options?: SendMessageOptions) => void;
  stop: () => void;
  setMessages: (messages: ChatHistoryMessage[]) => void;
  // info 待审批工具列表（AI SDK 无法解析自定义审批 chunk，由 hook 维护）
  pendingApprovals: ChatPendingApproval[];
  // info 批准审批
  approveApproval: (approvalId: string, updatedInput?: Record<string, unknown>) => void;
  // info 拒绝审批
  denyApproval: (approvalId: string) => void;
}

// info 传输实例（单例 — IPC 传输本身无状态，多 Chat 实例共享同一个传输层）
let transportInstance: IpcChatTransport | null = null;

function getTransport(): IpcChatTransport {
  if (!transportInstance) {
    transportInstance = new IpcChatTransport();
  }
  return transportInstance;
}

// ─── per-chatId Chat 实例存储 ───

// info 每个 chatId 对应独立的 Chat 实例 + AI SDK useChat 状态
// info 切换标签页时保持各 Chat 的消息和流式状态
interface ChatEntry {
  chat: Chat<UIMessage>;
  // info 用于触发重渲染的 tick 计数器
  tick: number;
}

const chatStore = new Map<string, ChatEntry>();

// info 获取或创建指定 chatId 的 Chat 实例
function getOrCreateChat(
  chatId: string,
  transport: IpcChatTransport,
  initialUiMessages: UIMessage[],
  onError?: (error: Error) => void,
): Chat<UIMessage> {
  let entry = chatStore.get(chatId);
  if (!entry) {
    const chat = new Chat<UIMessage>({
      id: chatId,
      transport: transport as Chat<UIMessage>['transport'],
      messages: initialUiMessages,
      onError: (streamError: unknown) => {
        if (onError) {
          onError(
            streamError instanceof Error
              ? streamError
              : new Error(String(streamError)),
          );
        }
      },
    });
    entry = { chat, tick: 0 };
    chatStore.set(chatId, entry);
  }
  return entry.chat;
}

// info useChatWithHistory — 创建 AI SDK Chat 实例并使用 useChat
// info 每个 chatId 对应独立的 Chat 实例，切换标签页/终端时自动切换状态
export function useChatWithHistory(
  chatId: string,
  initialMessages: ChatHistoryMessage[] = [],
  config?: { onError?: (error: Error) => void },
): UseChatWithHistoryReturn {
  const transport = useMemo(() => getTransport(), []);

  // info 映射 ChatHistoryMessage[] → UIMessage[]
  const uiMessages = useMemo<UIMessage[]>(
    () =>
      initialMessages.map(
        (m) =>
          ({
            id: m.id,
            role: m.role,
            parts: [{ type: 'text' as const, text: m.content }],
          }) as UIMessage,
      ),
    [initialMessages],
  );

  // info 获取或创建当前 chatId 的 Chat 实例
  const chat = getOrCreateChat(chatId, transport, uiMessages, config?.onError);

  // info AI SDK useChat — 绑定到当前 chatId 的 Chat 实例
  const {
    messages: aiMessages,
    status: aiStatus,
    error: aiError,
    sendMessage: aiSendMessage,
    stop: aiStop,
    setMessages: aiSetMessages,
  } = useChat<UIMessage>({
    chat,
    experimental_throttle: 0,
  });

  // info 映射 UIMessage[] → ChatHistoryMessage[]
  const chatMessages = useMemo<ChatHistoryMessage[]>(
    () =>
      aiMessages.map((m: UIMessage) => {
        const messageText =
          m.parts
            ?.filter(
              (p: {
                type: string;
                text?: string;
              }): p is { type: 'text'; text: string } => p.type === 'text',
            )
            .map((p: { type: 'text'; text: string }) => p.text)
            .join('') ?? '';
        return {
          id: m.id,
          role: m.role as 'user' | 'assistant',
          content: messageText,
          timestamp: Date.now(),
        };
      }),
    [aiMessages],
  );

  // info 待审批工具列表（由 transport 拦截回调填充）
  const [pendingApprovals, setPendingApprovals] = useState<
    ChatPendingApproval[]
  >([]);

  // info 注册审批请求回调（chatId 变化时重新绑定）
  useEffect(() => {
    transport.registerApprovalHandler(chatId, (approval) => {
      setPendingApprovals((prev) => {
        // info 去重（同一 approvalId 只保留一条）
        if (prev.some((a) => a.approvalId === approval.approvalId)) return prev;
        return [
          ...prev,
          {
            approvalId: approval.approvalId,
            toolCallId: approval.toolCallId,
            toolName: approval.toolName,
            toolArgs: approval.toolArgs,
          },
        ];
      });
    });
    return () => {
      transport.unregisterApprovalHandler(chatId);
    };
  }, [transport, chatId]);

  // info 提交审批响应（批准/拒绝）并移除对应待审批项
  const respondApproval = useCallback(
    async (approvalId: string, approved: boolean, updatedInput?: Record<string, unknown>) => {
      try {
        await ipcRendererInvoke(IpcMainKey.AIToolApprovalRespond, {
          approvalId,
          approved,
          topicId: chatId,
          ...(updatedInput ? { updatedInput } : {}),
        });
        setPendingApprovals((prev) =>
          prev.filter((a) => a.approvalId !== approvalId),
        );
      } catch (e) {
        console.error('[useChatWithHistory] 审批提交失败:', e);
      }
    },
    [chatId],
  );

  // info 批准审批
  const approveApproval = useCallback(
    (approvalId: string, updatedInput?: Record<string, unknown>) => {
      void respondApproval(approvalId, true, updatedInput);
    },
    [respondApproval],
  );

  // info 拒绝审批
  const denyApproval = useCallback(
    (approvalId: string) => {
      void respondApproval(approvalId, false);
    },
    [respondApproval],
  );

  // info 发送消息包装
  const sendMessage = useCallback(
    (text: string, options?: SendMessageOptions) => {
      aiSendMessage({ text }, {
        body: {
          modelId: options?.modelId,
          ...options?.extraBody,
        },
      } as unknown as Parameters<typeof aiSendMessage>[1]);
    },
    [aiSendMessage],
  );

  // info 停止生成 — 只中止当前 chatId 的流
  const stop = useCallback(() => {
    aiStop();
    transport.abort(chatId);
  }, [aiStop, transport, chatId]);

  // info 设置消息
  const setMessages = useCallback(
    (messages: ChatHistoryMessage[]) => {
      // info 将历史消息映射为 AI SDK UIMessage 格式
      const ui = messages.map((m) => ({
        id: m.id,
        role: m.role,
        parts: [{ type: 'text' as const, text: m.content }],
      })) as UIMessage[];
      aiSetMessages(ui);
    },
    [aiSetMessages],
  );

  // info 清理：不中止流，仅解绑
  useEffect(() => {
    return () => {
      // info 组件卸载时保留 Chat 实例和消息（切换标签页时后台继续运行）
    };
  }, []);

  return {
    messages: chatMessages,
    status: aiStatus,
    error: aiError,
    sendMessage,
    stop,
    setMessages,
    pendingApprovals,
    approveApproval,
    denyApproval,
  };
}
