// info useChatWithHistory — 使用 ai SDK Chat + useChat 实现流式对话
// info 基于 IpcChatTransport (nodeServer + IPC 事件)，替换旧的 useStreamChat (POST + 模拟流式)
// info  的 useChatWithHistory 架构
// info F73: per-chatId 状态隔离 — 每个标签页/终端独立 Chat 实例，切换不丢消息、后台流不中断

import { useEffect, useMemo, useCallback, useRef, useState } from 'react';
import { Chat, useChat } from '@ai-sdk/react';
import axios from 'axios';
import { IpcChatTransport } from '../transport/IpcChatTransport';
import { useUnifiedStreamSendingStore } from '../stores/unifiedStreamSending';
import type { UIMessage, DynamicToolUIPart } from 'ai';
import { ipcRendererInvoke } from '../../../../utils/ipcRenderer/ipcBasics';
import { IpcMainKey } from '../../../../consts/ipcRenderer';
import { NodeIPCServerUrl } from '../../../../consts/request';
import { getServePort } from '../../../../../setupAxios';
import type { YuanMessagePart } from '../types/parts';

// info 消息类型（与 AiChatMessage 一致）
export interface ChatHistoryMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  // info 工具调用/结果 part（流式消息映射时保留，历史消息回填时还原）
  toolParts?: YuanMessagePart[];
  timestamp?: number;
}

// info AI SDK UI tool part 的统一读取结构（ToolUIPart 与 DynamicToolUIPart 共享字段）
// info ToolUIPart 工具名编码在 type 前缀 tool-${NAME}，无独立 toolName 字段
// info DynamicToolUIPart 则携带独立 toolName 字段
interface SdkToolPartLike {
  type: string;
  toolCallId?: string;
  toolName?: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
  state?: string;
}

// info 将 AI SDK tool part（ToolUIPart / DynamicToolUIPart）转为 YuanMessagePart（data-tool-call/data-tool-result）
function toYuanToolParts(parts: UIMessage['parts'] | undefined): YuanMessagePart[] {
  if (!parts) return [];
  const result: YuanMessagePart[] = [];
  for (const part of parts) {
    // info v6 联合类型按具体 type 字面量收窄，统一经 unknown 过渡为通用结构读取
    const toolPart = part as unknown as SdkToolPartLike;
    // info 仅处理工具类 part：type 为 tool-${NAME}（ToolUIPart）或 dynamic-tool（DynamicToolUIPart）
    if (!toolPart.type.startsWith('tool-') && toolPart.type !== 'dynamic-tool') {
      continue;
    }
    // info 提取工具名：ToolUIPart 从 type 前缀解析，DynamicToolUIPart 直接读取 toolName
    const toolName =
      toolPart.type === 'dynamic-tool'
        ? (toolPart.toolName ?? '')
        : toolPart.type.slice('tool-'.length);
    const toolCallId = toolPart.toolCallId ?? '';
    // info 有输出/报错/拒绝状态视为工具结果，否则视为工具调用
    const isResult =
      toolPart.state === 'output-available' ||
      toolPart.state === 'output-error' ||
      toolPart.state === 'output-denied';
    if (isResult) {
      const isError = toolPart.state === 'output-error';
      const rawResult = isError ? toolPart.errorText : toolPart.output;
      const resultText =
        typeof rawResult === 'string'
          ? rawResult
          : rawResult == null
            ? ''
            : safeStringify(rawResult);
      result.push({
        id: `${toolCallId}-tr`,
        type: 'data-tool-result',
        timestamp: Date.now(),
        data: {
          toolCallId,
          toolName,
          result: resultText,
          isError,
          timestamp: Date.now(),
        },
      });
    } else {
      result.push({
        id: `${toolCallId}-tc`,
        type: 'data-tool-call',
        timestamp: Date.now(),
        data: {
          toolCallId,
          toolName,
          args: (toolPart.input as Record<string, unknown> | undefined) ?? {},
          timestamp: Date.now(),
        },
      });
    }
  }
  return result;
}

// info 将 YuanMessagePart（data-tool-call/data-tool-result）还原为 AI SDK dynamic-tool part
// info 用于历史消息回填（setMessages / 初始化 messages）
// info 统一使用 DynamicToolUIPart（含独立 toolName 字段），历史回填不绑定具体工具类型
function toSdkToolParts(toolParts: YuanMessagePart[] | undefined): UIMessage['parts'] {
  if (!toolParts?.length) return [];
  const sdkParts: UIMessage['parts'] = [];
  for (const part of toolParts) {
    if (part.type === 'data-tool-call') {
      const callPart: DynamicToolUIPart = {
        type: 'dynamic-tool',
        toolName: part.data.toolName,
        toolCallId: part.data.toolCallId,
        state: 'input-available',
        input: part.data.args ?? {},
      };
      sdkParts.push(callPart);
    } else if (part.type === 'data-tool-result') {
      // info 错误结果映射为 output-error，正常结果映射为 output-available
      const resultPart: DynamicToolUIPart = part.data.isError
        ? {
            type: 'dynamic-tool',
            toolName: part.data.toolName,
            toolCallId: part.data.toolCallId,
            state: 'output-error',
            input: {},
            errorText: part.data.result,
          }
        : {
            type: 'dynamic-tool',
            toolName: part.data.toolName,
            toolCallId: part.data.toolCallId,
            state: 'output-available',
            input: {},
            output: part.data.result,
          };
      sdkParts.push(resultPart);
    }
  }
  return sdkParts;
}

// info 将 ChatHistoryMessage[] 转为 AI SDK UIMessage[]（保留工具 part）
function historyToUiMessages(messages: ChatHistoryMessage[]): UIMessage[] {
  return messages.map(
    (m) =>
      ({
        id: m.id,
        role: m.role,
        parts: [
          ...([{ type: 'text' as const, text: m.content }] as UIMessage['parts']),
          ...toSdkToolParts(m.toolParts),
        ],
      }) as UIMessage,
  );
}

// info 值安全序列化（循环引用/undefined 保护）
function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return String(value);
  }
}

// info 待审批工具信息（与 useAiChat 的 PendingApproval 一致）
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
  // info 锚点重生成：修剪到锚点 user 行并经统一流 regenerate-message 重发
  regenerateFrom: (messageId: string) => void;
  // info 删除消息：主进程单行硬删除 + 本地列表同步移除
  deleteMessage: (messageId: string) => Promise<void>;
  // info 待审批工具列表（AI SDK 无法解析自定义审批 chunk，由 hook 维护）
  pendingApprovals: ChatPendingApproval[];
  // info 批准审批（scope 存在时主进程记录会话内同类操作免审批）
  approveApproval: (
    approvalId: string,
    updatedInput?: Record<string, unknown>,
    scope?: 'session',
  ) => void;
  // info 拒绝审批
  denyApproval: (approvalId: string) => void;
  // info 会话级自动审批开关（勾选后本次会话后续审批默认自动通过）
  sessionAutoApprove: boolean;
  setSessionAutoApprove: (enabled: boolean) => void;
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

  // info 映射 ChatHistoryMessage[] → UIMessage[]（保留工具 part）
  const uiMessages = useMemo<UIMessage[]>(
    () => historyToUiMessages(initialMessages),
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

  // info 映射 UIMessage[] → ChatHistoryMessage[]（保留工具 part）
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
          toolParts: toYuanToolParts(m.parts),
          timestamp: Date.now(),
        };
      }),
    [aiMessages],
  );

  // info 统一流发送状态同步：AI SDK status → unifiedStreamSending store（per topicId）
  // info 供 ChatComposer canSteer/dock 消费（ACP compat store 之外的体系状态源）
  useEffect(() => {
    const topicId = transport.getTopicId(chatId);
    if (!topicId) return;
    const sending = aiStatus === 'submitted' || aiStatus === 'streaming';
    useUnifiedStreamSendingStore.getState().setSending(topicId, sending);
  }, [transport, chatId, aiStatus]);

  // info 待审批工具列表（由 transport 拦截回调填充）
  const [pendingApprovals, setPendingApprovals] = useState<
    ChatPendingApproval[]
  >([]);

  // info 会话级自动审批开关（按 chatId 隔离；ref 供 transport 回调闭包读取避免过期，state 供渲染）
  const [autoApproveMap, setAutoApproveMap] = useState<Record<string, boolean>>({});
  const autoApproveMapRef = useRef(autoApproveMap);

  // info 当前会话是否开启自动审批
  const sessionAutoApprove = autoApproveMap[chatId] ?? false;

  // info 注册审批请求回调（chatId 变化时重新绑定）
  useEffect(() => {
    transport.registerApprovalHandler(chatId, (approval) => {
      // info 会话级自动审批开启：直接静默批准，不进入待审批列表
      // info 读 ref 镜像避免 useEffect 闭包过期问题
      if (autoApproveMapRef.current[chatId] ?? false) {
        void ipcRendererInvoke(IpcMainKey.AIToolApprovalRespond, {
          approvalId: approval.approvalId,
          approved: true,
          topicId: chatId,
          ...(approval.toolName ? { toolName: approval.toolName } : {}),
          ...(approval.toolArgs ? { toolArgs: approval.toolArgs } : {}),
        }).catch(() => {});
        return;
      }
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
  // info scope 存在时载荷透传会话范围（主进程记忆后同会话同类操作免审批；拒绝路径不产生记忆）
  const respondApproval = useCallback(
    async (
      approvalId: string,
      approved: boolean,
      updatedInput?: Record<string, unknown>,
      scope?: 'session',
    ) => {
      try {
        // info 从待审批列表查找对应条目，透传 toolName/toolArgs（审批通过后主动执行工具所需）
        const pending = pendingApprovals.find(
          (a) => a.approvalId === approvalId,
        );
        await ipcRendererInvoke(IpcMainKey.AIToolApprovalRespond, {
          approvalId,
          approved,
          topicId: chatId,
          ...(updatedInput ? { updatedInput } : {}),
          ...(pending?.toolName ? { toolName: pending.toolName } : {}),
          ...(pending?.toolArgs ? { toolArgs: pending.toolArgs } : {}),
          ...(scope ? { scope } : {}),
        });
        setPendingApprovals((prev) =>
          prev.filter((a) => a.approvalId !== approvalId),
        );
      } catch (e) {
        console.error('[useChatWithHistory] 审批提交失败:', e);
      }
    },
    [chatId, pendingApprovals],
  );

  // info 批准审批（scope 存在时透传会话范围）
  const approveApproval = useCallback(
    (
      approvalId: string,
      updatedInput?: Record<string, unknown>,
      scope?: 'session',
    ) => {
      void respondApproval(approvalId, true, updatedInput, scope);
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

  // info 切换会话级自动审批开关（同步更新 ref 镜像与渲染态）
  const setSessionAutoApprove = useCallback(
    (enabled: boolean) => {
      autoApproveMapRef.current = {
        ...autoApproveMapRef.current,
        [chatId]: enabled,
      };
      setAutoApproveMap(autoApproveMapRef.current);
    },
    [chatId],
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
      // info 将历史消息映射为 AI SDK UIMessage 格式（保留工具 part）
      const ui = historyToUiMessages(messages);
      aiSetMessages(ui);
    },
    [aiSetMessages],
  );

  // info 锚点重生成：本地消息修剪到锚点 user 行，经统一流 regenerate-message trigger 重发
  // info 主进程 EdgeChatContextProvider 按 parentAnchorId 建 assistant 兄弟分支（与直连 SSE anchor 语义一致）
  const regenerateFrom = useCallback(
    (messageId: string) => {
      // info 在派生消息列表中定位锚点（须为 user 行）
      const idx = chatMessages.findIndex((m) => m.id === messageId);
      if (idx < 0) return;
      if (chatMessages[idx].role !== 'user') return;
      const anchorText = chatMessages[idx].content;
      // info 本地修剪：移除锚点之后的行（assistant 旧回复由主进程分支占位回填）
      aiSetMessages(aiMessages.slice(0, idx + 1));
      // info 统一流重生成：锚点文本重发 + parentAnchorId/trigger 进入请求体
      aiSendMessage(
        { text: anchorText },
        {
          body: {
            parentAnchorId: messageId,
            trigger: 'regenerate-message',
          },
        } as unknown as Parameters<typeof aiSendMessage>[1],
      );
    },
    [chatMessages, aiMessages, aiSetMessages, aiSendMessage],
  );

  // info 删除消息：主进程单行硬删除（子节点重挂父）+ 本地列表同步移除
  // info 删除消息能力与桥接模式 onDeleteMessage 相同（独立模式交付面，review R2）
  const deleteMessage = useCallback(
    async (messageId: string) => {
      const idx = chatMessages.findIndex((m) => m.id === messageId);
      if (idx < 0) return;
      try {
        await axios.post(
          `http://localhost:${getServePort()}${NodeIPCServerUrl.EdgeAIMessagesDelete}`,
          { messageId },
        );
      } catch {
        // info 删除失败时不同步本地（DB 真相未变，下次拉取仍完整）
        return;
      }
      aiSetMessages(aiMessages.filter((m) => m.id !== messageId));
    },
    [chatMessages, aiMessages, aiSetMessages],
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
    regenerateFrom,
    deleteMessage,
    pendingApprovals,
    approveApproval,
    denyApproval,
    sessionAutoApprove,
    setSessionAutoApprove,
  };
}
