// info useAiChat — 通用 AI 对话 Hook，所有 Feature（终端/Edge/Desktop/Wallpaper）共用
// info 基于终端 useTerminalAi 提取，支持 SSE 流式 + 多轮工具审批
// info F-会话隔离：模块级 sessionStore/rerenderListeners 按 `${featureType}:${sessionKey}` 命名空间化，
// info 避免不同 Agent（terminal/edge/app）共用 sessionKey='default' 导致会话串台

import { useState, useCallback, useRef, useEffect } from 'react';
import { ipcRendererInvoke } from '../../../../utils/ipcRenderer/ipcBasics';
import { IpcMainKey } from '../../../../consts/ipcRenderer';
import { NodeIPCServerUrl } from '../../../../consts/request';
import { request } from '../../../../utils/request';
import type { YuanMessagePart } from '../types/parts';
import type { FileUIPart } from '../Messages/Inputbar';
import { ocrImagesToText } from '../utils/ocrImageToText';

// ─── 共享类型 ───

// info 单条消息 Token 用量
export interface AiChatTokenUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  reasoningTokens: number;
  totalTokens: number;
}

// info AI 对话消息
export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  thinking?: string;
  // info 结构化工具调用/结果 parts（替代旧的字符串化塞入 thinking，供 ThoughtChain 渲染为独立节点）
  toolParts?: YuanMessagePart[];
  // info 最后一条 assistant 消息的 Token 用量（token-usage 事件更新）
  tokenUsage?: AiChatTokenUsage;
  // info P0: 本条消息的附件（用于历史上下文的多模态重建，仅 user 消息可能有）
  files?: FileUIPart[];
}

// info SSE 事件（对应主进程 TerminalChatSseEvent）
export interface AiChatSseEvent {
  type: string;
  content?: string;
  question?: string;
  conversationId?: string;
  toolName?: string;
  args?: Record<string, unknown>;
  result?: unknown;
  approvalId?: string;
  toolCallId?: string;
  // info 工具所属服务器名称（MCP 工具为服务器名，内置工具可为空）
  serverName?: string;
  providerMetadata?: Record<string, unknown>;
  message?: string;
  code?: string;
  /** HTTP 状态码（如 429/401/503） */
  statusCode?: number;
  /** 是否可重试 */
  retryable?: boolean;
  /** 服务器建议重试等待（ms） */
  retryAfterMs?: number;
  finishReason?: string;
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
  reasoningTokens?: number;
  totalTokens?: number;
  // info compact 事件状态（compact chunk 时）
  compactStatus?: 'start' | 'complete' | 'error';
  // info 摘要的消息数（compact complete 时）
  summarizedMessageCount?: number;
  // info 摘要预览（compact complete 时）
  summaryPreview?: string;
}

// info 待审批工具
export interface PendingApproval {
  approvalId: string;
  toolCallId: string;
  toolName: string;
  toolArgs: Record<string, unknown>;
  // info 工具所属服务器名称（可选，内置工具不传）
  serverName?: string;
}

// info API 调用函数签名（泛型版，TParams 为具体请求参数类型）
export type AiChatApiFn<TParams = Record<string, unknown>> = (
  params: TParams,
  signal: AbortSignal,
  onEvent: (event: AiChatSseEvent) => void,
) => Promise<void>;

// info useAiChat 参数（泛型版，消除调用方 as never 断言）
export interface UseAiChatParams<TParams = Record<string, unknown>> {
  // info 会话唯一标识（终端用 terminalKey，Edge 用 conversationId）
  sessionKey: string;
  // info Feature 类型（terminal/edge/app/desktop/wallpaper）
  // info 用于将模块级会话内存态按 featureType 命名空间化，避免跨 Agent 会话串台；不传则回退到原 sessionKey 维度
  featureType?: string;
  // info SSE API 调用函数
  apiCall: AiChatApiFn<TParams>;
  // info 构建 API 请求参数
  buildParams: (
    message: string,
    modelId?: string,
    files?: FileUIPart[],
    capabilities?: Record<string, unknown>,
  ) => TParams;
  // info 输入解锁回调（流结束后恢复输入框）
  onUnlockInput?: () => void;
  // info 初始消息
  initialMessages?: AiChatMessage[];
}

// info useAiChat 返回值
export interface UseAiChatResult {
  messages: AiChatMessage[];
  isStreaming: boolean;
  chatError: string | null;
  sendMessage: (
    message: string,
    modelId?: string,
    files?: FileUIPart[],
    capabilities?: Record<string, unknown>,
  ) => void;
  stopGeneration: () => void;
  regenerateLast: () => void;
  // info 从指定锚点 user 消息重新生成（原位替换，不新建 user 行；依赖 B1 clientMessageId 的 ID 一致性）
  regenerateFrom: (anchorMessageId: string, modelId?: string, capabilities?: Record<string, unknown>) => void;
  clearMessages: () => void;
  replaceMessages: (messages: AiChatMessage[]) => void;
  // info 按指定 sessionKey 加载历史消息到对应内存槽位（供会话切换时预加载）
  loadMessagesForSession: (
    targetSessionKey: string,
    messages: AiChatMessage[],
  ) => void;
  deleteMessage: (messageId: string) => void;
  // info 首问建会时同步 storeKey（供 useEnsureActiveSessionSend 在 sendMessage 前调用）
  setActiveSessionKey: (key: string) => void;
  pendingApprovals: PendingApproval[];
  approveApproval: (
    approvalId: string,
    updatedInput?: Record<string, unknown>,
    scope?: 'session',
  ) => void;
  denyApproval: (approvalId: string, scope?: 'session') => void;
  alwaysAllowApproval: (approvalId: string, scope?: 'session') => void;
  // info 会话级自动审批开关（勾选后本次会话后续审批默认自动通过）
  sessionAutoApprove: boolean;
  setSessionAutoApprove: (enabled: boolean) => void;
  pendingUserQuestion: string | null;
  pendingUserConversationId: string | null;
}

// ─── 内部会话状态 ───

interface AiChatSession {
  messages: AiChatMessage[];
  isStreaming: boolean;
  chatError: string | null;
  abortController: AbortController | null;
  messageIdCounter: number;
  assistantIdCounter: number;
  streamingAssistantId: string | null;
  thinking: string;
  assistantText: string;
  // info 结构化工具调用/结果 parts（流式累积，flush 时写入消息）
  toolParts: YuanMessagePart[];
  lastUserMessage: string | null;
  pendingApprovals: PendingApproval[];
  alwaysAllowedTools: Set<string>;
  // info 会话级自动审批开关（按会话槽位隔离，新会话默认关闭）
  sessionAutoApprove: boolean;
  lastToolCallArgs: Record<string, unknown> | null;
  pendingUserQuestion: string | null;
  pendingUserConversationId: string | null;
}

// info 模块级会话存储（Map<storeKey, AiChatSession>）
// info storeKey = `${featureType}:${sessionKey}`，按 Agent + 会话 ID 双重隔离
// info sessionKey 改为 conversationId 后，每个会话拥有独立内存槽位，切换不残留
const sessionStore = new Map<string, AiChatSession>();

// info 每个 Feature 最多保留的会话内存槽位数（LRU 淘汰上限）
const MAX_SESSIONS_PER_FEATURE = 10;

// info 按 Feature 淘汰最久未创建的会话槽位，防止无限累积导致内存泄漏
function evictIfNeeded(featureType: string): void {
  const keys = [...sessionStore.keys()].filter((k) =>
    k.startsWith(`${featureType}:`),
  );
  if (keys.length <= MAX_SESSIONS_PER_FEATURE) return;

  // info Map 保持插入顺序，淘汰最早的（最久未创建的）
  const toEvict = keys.slice(0, keys.length - MAX_SESSIONS_PER_FEATURE);
  for (const k of toEvict) {
    sessionStore.delete(k);
    rerenderListeners.delete(k);
  }
}

// info 删除指定 storeKey 的会话内存槽位（供 useConversationSessions.remove 调用）
export function removeSessionStore(storeKey: string): void {
  sessionStore.delete(storeKey);
  rerenderListeners.delete(storeKey);
}

// info 删除指定 featureType 的所有会话内存槽位（供 useConversationSessions.clearAll 调用）
export function removeSessionStoresByFeature(featureType: string): void {
  const keys = [...sessionStore.keys()].filter((k) =>
    k.startsWith(`${featureType}:`),
  );
  for (const k of keys) {
    sessionStore.delete(k);
    rerenderListeners.delete(k);
  }
}

function getOrCreateSession(key: string, featureType?: string): AiChatSession {
  let s = sessionStore.get(key);
  if (!s) {
    // info 新建会话槽位时触发 LRU 淘汰
    if (featureType) {
      evictIfNeeded(featureType);
    }
    s = {
      messages: [],
      isStreaming: false,
      chatError: null,
      abortController: null,
      messageIdCounter: 0,
      assistantIdCounter: 0,
      streamingAssistantId: null,
      thinking: '',
      assistantText: '',
      toolParts: [],
      lastUserMessage: null,
      pendingApprovals: [],
      alwaysAllowedTools: new Set(),
      sessionAutoApprove: false,
      lastToolCallArgs: null,
      pendingUserQuestion: null,
      pendingUserConversationId: null,
    };
    sessionStore.set(key, s);
  }
  return s;
}

// info 重渲染触发器集合：按 storeKey（featureType:sessionKey）分组
// info 仅触发当前 Agent 的监听器，避免一个 Agent 流式时连带重渲染其它 Agent
const rerenderListeners = new Map<string, Set<() => void>>();

// info 获取指定 storeKey 的监听集合（不存在则创建）
function getRerenderListeners(key: string): Set<() => void> {
  let set = rerenderListeners.get(key);
  if (!set) {
    set = new Set();
    rerenderListeners.set(key, set);
  }
  return set;
}

// info 触发指定 storeKey 的重渲染（仅当前 Agent 的监听器）
function triggerRerender(key: string): void {
  getRerenderListeners(key).forEach((fn) => fn());
}

// ─── 工具函数 ───

const safeStringify = (value: unknown): string => {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
};

// ─── Hook ───

export function useAiChat<TParams = Record<string, unknown>>(
  params: UseAiChatParams<TParams>,
): UseAiChatResult {
  const {
    sessionKey,
    featureType,
    apiCall,
    buildParams,
    onUnlockInput,
    initialMessages,
  } = params;

  // info 模块级会话存储键：按 featureType 命名空间化，未传 featureType 时回退原 sessionKey 维度（向后兼容）
  const storeKey = featureType ? `${featureType}:${sessionKey}` : sessionKey;

  // info 可变 storeKey ref（供首问时 setActiveSessionKey 提前同步 storeKey，避免闭包陈旧值）
  const storeKeyRef = useRef(storeKey);
  storeKeyRef.current = storeKey;
  // info 可变 sessionKey ref（与 storeKeyRef 联动，供审批等 IPC 调用使用正确 topicId）
  const sessionKeyRef = useRef(sessionKey);
  sessionKeyRef.current = sessionKey;

  // info React 重渲染触发器
  const [, setTick] = useState(0);
  const rerender = useCallback(() => setTick((n) => n + 1), []);

  const rerenderRef = useRef(rerender);
  rerenderRef.current = rerender;
  // info 组件挂载时注册重渲染监听（按 storeKey 归组），卸载时注销
  useEffect(() => {
    const fn = rerenderRef.current;
    const listeners = getRerenderListeners(storeKey);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, [storeKey]);

  // info 获取当前会话（传入 featureType 以触发 LRU 淘汰）
  const session = getOrCreateSession(storeKey, featureType);

  // info 首次加载 initialMessages
  const initRef = useRef(false);
  if (!initRef.current) {
    initRef.current = true;
    if (initialMessages?.length && session.messages.length === 0) {
      session.messages = initialMessages;
    }
  }

  // info 直接读取模块 store 状态
  const messages = session.messages;
  const isStreaming = session.isStreaming;
  const chatError = session.chatError;

  // info 生成消息 ID
  const generateMessageId = useCallback((): string => {
    const s = sessionStore.get(storeKeyRef.current);
    if (s) s.messageIdCounter += 1;
    return `msg-${s?.messageIdCounter ?? 1}-${Date.now()}`;
  }, []);

  // info 刷新流式消息到 messages
  const flushStreamingMessage = useCallback(() => {
    const s = sessionStore.get(storeKeyRef.current);
    if (!s?.streamingAssistantId) return;
    s.messages = s.messages.map((msg) =>
      msg.id === s.streamingAssistantId
        ? {
            ...msg,
            content: s.assistantText,
            thinking: s.thinking || undefined,
            toolParts: s.toolParts.length > 0 ? s.toolParts : undefined,
          }
        : msg,
    );
    triggerRerender(storeKeyRef.current);
  }, []);

  // info 发送消息（内部实现）
  // info anchorMessageId 存在时为"锚点重发"模式（regenerateFrom 专用）：本地列表修剪到锚点 user 并复用其内容，
  // info 不新建本地 user 行；主进程按 parentAnchorId 跳过 user 持久化并在锚点下创建 assistant 兄弟占位
  const sendMessageInternal = useCallback(
    async (
      message: string,
      modelId?: string,
      files?: FileUIPart[],
      capabilities?: Record<string, unknown>,
      anchorMessageId?: string,
    ) => {
      // info 使用 getOrCreateSession 确保 store 存在（首问时 setActiveSessionKey 切换到新 key，store 尚未创建）
      const s = getOrCreateSession(storeKeyRef.current, featureType);
      if (!s || s.isStreaming || !message.trim()) return;

      // info 清除待回答的 ask_user 状态（用户已回复）
      s.pendingUserQuestion = null;
      s.pendingUserConversationId = null;

      // info 新一轮对话开始时清空遗留的待审批项（防止上次会话残留审批 UI）
      s.pendingApprovals = [];
      s.lastToolCallArgs = null;

      s.lastUserMessage = message;

      // info 锚点重发模式：修剪本地列表到锚点 user（移除其后的旧 assistant 等），复用锚点行
      let userMsg: AiChatMessage;
      if (anchorMessageId) {
        const anchorIdx = s.messages.findIndex((m) => m.id === anchorMessageId);
        const anchor = anchorIdx >= 0 ? s.messages[anchorIdx] : undefined;
        if (!anchor || anchor.role !== 'user') return;
        s.messages = s.messages.slice(0, anchorIdx + 1);
        userMsg = anchor;
      } else {
        userMsg = {
          id: generateMessageId(),
          role: 'user',
          content: message,
          timestamp: Date.now(),
          // info P0: 保存附件供历史消息重建多模态上下文
          files,
        };
      }

      s.assistantIdCounter += 1;
      const assistantId = `assistant-${s.assistantIdCounter}`;
      s.streamingAssistantId = assistantId;
      s.assistantText = '';
      s.thinking = '';
      s.toolParts = [];

      const assistantMsg: AiChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
      };

      s.messages = s.messages.concat([userMsg, assistantMsg]);
      s.chatError = null;
      s.isStreaming = true;
      triggerRerender(storeKeyRef.current);

      const abortController = new AbortController();
      s.abortController = abortController;

      // info P0: SSE 流超时保护 — 5 分钟无响应自动中止
      // info 防止后端挂起时前端 loading 永久卡死
      const STREAM_TIMEOUT_MS = 5 * 60 * 1000;
      const streamTimeoutId = setTimeout(() => {
        if (!abortController.signal.aborted) {
          abortController.abort(
            new DOMException('AI 响应超时，请检查网络后重试', 'TimeoutError'),
          );
        }
      }, STREAM_TIMEOUT_MS);

      // info OCR 预处理：对图片附件提取文字，追加到消息内容
      let finalMessage = message;
      if (files?.length) {
        const imageFilePaths = files
          .map((f) => f.path || '')
          .filter(Boolean);
        if (imageFilePaths.length > 0 && !message.includes('[图片 OCR:')) {
          try {
            const ocrText = await ocrImagesToText(imageFilePaths, abortController.signal);
            if (ocrText) {
              finalMessage = `${message}\n\n${ocrText}`;
            }
          } catch {
            // OCR 失败不影响消息发送
          }
        }
      }

      try {
        // info 构建 API 请求参数，透传 capabilities（含 knowledgeBaseIds 等）
        // info clientMessageId：渲染端本地用户消息 ID，主进程按此持久化统一两套 ID 体系（分支重生成依赖）
        const apiParams = {
          ...buildParams(finalMessage, modelId, files, capabilities),
          clientMessageId: userMsg.id,
        };

        await apiCall(
          apiParams,
          abortController.signal,
          (event: AiChatSseEvent) => {
            const cur = sessionStore.get(storeKeyRef.current);
            if (!cur) return;

            switch (event.type) {
              case 'think':
                cur.thinking += event.content ?? '';
                break;
              case 'text-delta':
                cur.assistantText += event.content ?? '';
                break;
              case 'tool-call': {
                // info 结构化工具调用 part（替代旧的字符串化塞入 thinking，前端渲染为独立步骤）
                const tcIdx = cur.toolParts.length;
                cur.toolParts.push({
                  id: `${cur.streamingAssistantId ?? 'msg'}-tc-${tcIdx}`,
                  type: 'data-tool-call',
                  timestamp: Date.now(),
                  data: {
                    toolCallId:
                      event.toolCallId ??
                      `${cur.streamingAssistantId ?? 'msg'}-tc-${tcIdx}`,
                    toolName: event.toolName ?? '',
                    args: event.args ?? {},
                    timestamp: Date.now(),
                  },
                });
                cur.lastToolCallArgs = event.args ?? null;
                break;
              }
              case 'tool-result': {
                // info 结构化工具结果 part（替代旧的字符串化塞入 thinking，前端渲染为独立步骤）
                const resultStr =
                  typeof event.result === 'string'
                    ? event.result
                    : safeStringify(event.result);
                const trIdx = cur.toolParts.length;
                cur.toolParts.push({
                  id: `${cur.streamingAssistantId ?? 'msg'}-tr-${trIdx}`,
                  type: 'data-tool-result',
                  timestamp: Date.now(),
                  data: {
                    toolCallId: event.toolCallId ?? '',
                    toolName: event.toolName ?? '',
                    result: resultStr,
                    timestamp: Date.now(),
                  },
                });
                break;
              }
              case 'tool-approval-request':
                // info 会话级自动审批开启或工具曾被"始终允许"时，直接自动批准
                if (
                  cur.sessionAutoApprove ||
                  cur.alwaysAllowedTools.has(event.toolName ?? '')
                ) {
                  ipcRendererInvoke(IpcMainKey.AIToolApprovalRespond, {
                    approvalId: event.approvalId,
                    approved: true,
                    topicId: sessionKeyRef.current,
                  }).catch(() => {});
                  cur.thinking += `\n\n[自动批准] ${event.toolName}\n`;
                } else {
                  // info 优先取事件携带的工具参数（needsApproval 工具无前置 tool-call，lastToolCallArgs 为空）
                  // info 兜底取最近一次 tool-call 的参数缓存
                  const fromCache =
                    (event.providerMetadata?.args as
                      | Record<string, unknown>
                      | undefined) ?? cur.lastToolCallArgs;
                  cur.pendingApprovals = [
                    ...cur.pendingApprovals,
                    {
                      approvalId: event.approvalId ?? '',
                      toolCallId: event.toolCallId ?? '',
                      toolName: event.toolName ?? '',
                      toolArgs: fromCache ?? {},
                      serverName: event.serverName,
                    },
                  ];
                  cur.thinking += `\n\n[待审批] ${event.toolName}\n${safeStringify(fromCache)}\n`;
                  cur.assistantText += `\n\n> ⚠️ 工具 \`${event.toolName}\` 需要您的审批才能执行`;
                }
                break;
              case 'token-usage':
                // info 实时更新最后一条 assistant 消息的 Token 用量
                cur.messages = cur.messages.map((msg) =>
                  msg.id === cur.streamingAssistantId
                    ? {
                        ...msg,
                        tokenUsage: {
                          inputTokens: event.inputTokens ?? 0,
                          outputTokens: event.outputTokens ?? 0,
                          cachedTokens: event.cachedTokens ?? 0,
                          reasoningTokens: event.reasoningTokens ?? 0,
                          totalTokens: event.totalTokens ?? 0,
                        },
                      }
                    : msg,
                );
                break;
              case 'ask_user':
                // info 模型向用户提问：将问题作为 assistant 消息展示，同时标记待回答
                cur.assistantText += `\n\n**${event.question ?? '需要您的输入才能继续。'}**\n`;
                cur.pendingUserQuestion =
                  event.question ?? '需要您的输入才能继续。';
                cur.pendingUserConversationId = event.conversationId ?? null;
                break;
              case 'done':
                flushStreamingMessage();
                // info P0: 助手有工具调用时不视为空回复（finishReason='tool-calls' 正常结束）
                // info 避免 maxSteps 达到后无文本但 toolParts 非空时误报口袋错误
                if (
                  !cur.assistantText &&
                  !cur.chatError &&
                  !cur.toolParts?.length
                ) {
                  // info 空回复检测 — 同时设置横幅和嵌入 data-error part（与 error 事件路径一致）
                  cur.chatError =
                    '模型暂时无回复（账户限流或服务繁忙），请稍后重试';
                  cur.toolParts.push({
                    id: `${cur.streamingAssistantId ?? 'msg'}-error-${cur.toolParts.length}`,
                    type: 'data-error',
                    timestamp: Date.now(),
                    data: {
                      message: '模型暂时无回复（账户限流或服务繁忙），请稍后重试',
                      code: 'AI_EMPTY_RESPONSE',
                      retryable: true,
                    },
                  });
                  flushStreamingMessage();
                }
                return;
              case 'error': {
                // info 错误事件 — 同时设置会话级横幅和消息级 data-error part
                // info 会话级横幅提供即时反馈，消息级 part 由 ErrorBlock 渲染为结构化卡片
                cur.chatError = event.message ?? null;
                // info 将错误嵌入流式 assistant 消息的 toolParts（作为 data-error part）
                // info BubbleContent 会提取 errorParts 并渲染 ErrorBlock 组件
                cur.toolParts.push({
                  id: `${cur.streamingAssistantId ?? 'msg'}-error-${cur.toolParts.length}`,
                  type: 'data-error',
                  timestamp: Date.now(),
                  data: {
                    message: event.message ?? '未知错误',
                    code: event.code,
                    retryable: event.retryable,
                    statusCode: event.statusCode,
                  },
                });
                break;
              }
            }
            flushStreamingMessage();
          },
        );
      } catch (error) {
        if ((error as Error).name !== 'AbortError') {
          const msg = error instanceof Error ? error.message : '对话请求失败';
          if (sessionStore.has(storeKeyRef.current)) {
            const cur = sessionStore.get(storeKeyRef.current)!;
            // info 会话级横幅即时反馈
            cur.chatError = msg;
            // info 嵌入消息级 data-error part（与 SSE error 事件路径一致）
            cur.toolParts.push({
              id: `${cur.streamingAssistantId ?? 'msg'}-error-${cur.toolParts.length}`,
              type: 'data-error',
              timestamp: Date.now(),
              data: {
                message: msg,
                code: 'NETWORK_ERROR',
                retryable: true,
              },
            });
            flushStreamingMessage();
          }
          triggerRerender(storeKeyRef.current);
        }
      } finally {
        clearTimeout(streamTimeoutId);
        if (sessionStore.has(storeKeyRef.current)) {
          const cur = sessionStore.get(storeKeyRef.current)!;
          cur.isStreaming = false;
          cur.abortController = null;
          // info 保留未响应的待审批项：审批请求可能通过 IPC 异步到达，
          // info 流结束后用户仍可操作（IPC 响应走 continueConversation 恢复）
          // info 待审批项由 sendMessage 开头 / approve / deny 负责清理
          cur.lastToolCallArgs = null;
        }
        triggerRerender(storeKeyRef.current);
        onUnlockInput?.();
      }
    },
    [
      buildParams,
      apiCall,
      featureType,
      generateMessageId,
      onUnlockInput,
      flushStreamingMessage,
    ],
  );

  // info 发送消息（公开入口，保持原签名）
  const sendMessage = useCallback(
    (message: string, modelId?: string, files?: FileUIPart[], capabilities?: Record<string, unknown>) =>
      sendMessageInternal(message, modelId, files, capabilities),
    [sendMessageInternal],
  );

  // info 从锚点 user 消息重新生成（anchor 语义）
  // info 本地列表修剪到锚点并原位重发；主进程跳过 user 写入并在锚点下创建 assistant 兄弟占位
  const regenerateFrom = useCallback(
    (anchorMessageId: string, modelId?: string, capabilities?: Record<string, unknown>) => {
      const s = sessionStore.get(storeKeyRef.current);
      const anchor = s?.messages.find((m) => m.id === anchorMessageId);
      if (!anchor || anchor.role !== 'user' || !anchor.content.trim()) return;
      void sendMessageInternal(
        anchor.content,
        modelId,
        anchor.files,
        { ...capabilities, parentAnchorId: anchor.id },
        anchorMessageId,
      );
    },
    [sendMessageInternal],
  );

  // info 停止生成
  const stopGeneration = useCallback(() => {
    const s = sessionStore.get(storeKeyRef.current);
    s?.abortController?.abort();
    if (s) {
      s.isStreaming = false;
      s.abortController = null;
    }
    flushStreamingMessage();
    triggerRerender(storeKeyRef.current);
    onUnlockInput?.();
  }, [onUnlockInput, flushStreamingMessage]);

  // info 重新生成
  const regenerateLast = useCallback(() => {
    const s = sessionStore.get(storeKeyRef.current);
    if (!s) return;
    const msgs = s.messages;
    const lastIdx = msgs.length - 1;
    if (lastIdx < 0 || msgs[lastIdx].role !== 'assistant') return;
    const userMsg = s.lastUserMessage;
    if (!userMsg) return;
    s.messages = msgs.slice(0, lastIdx);
    triggerRerender(storeKeyRef.current);
    sendMessage(userMsg);
  }, [sendMessage]);

  // info 清空对话（同时重置所有流式中间态，防止跨会话残留）
  const clearMessages = useCallback(() => {
    const s = sessionStore.get(storeKeyRef.current);
    if (s) {
      s.messages = [];
      s.chatError = null;
      s.lastUserMessage = null;
      s.thinking = '';
      s.assistantText = '';
      s.toolParts = [];
      s.streamingAssistantId = null;
      s.pendingApprovals = [];
      s.lastToolCallArgs = null;
      s.pendingUserQuestion = null;
      s.pendingUserConversationId = null;
    }
    triggerRerender(storeKeyRef.current);
    onUnlockInput?.();
  }, [onUnlockInput]);

  // info 替换会话消息（用于切换会话时加载历史）
  // info 重构后：storeKey 按 conversationId 隔离，切换会话自动切换槽位，此方法主要用于历史加载
  // info 彻底重置所有流式中间态，防止旧会话的 thinking/toolParts/pendingApprovals 残留
  const replaceMessages = useCallback(
    (messages: AiChatMessage[]) => {
      const s = sessionStore.get(storeKeyRef.current);
      if (s) {
        s.messages = messages;
        s.chatError = null;
        s.lastUserMessage = null;
        s.thinking = '';
        s.assistantText = '';
        s.toolParts = [];
        s.streamingAssistantId = null;
        s.pendingApprovals = [];
        s.lastToolCallArgs = null;
        s.pendingUserQuestion = null;
        s.pendingUserConversationId = null;
      }
      triggerRerender(storeKeyRef.current);
    },
    [],
  );

  // info 按指定 sessionKey 加载历史消息到对应内存槽位
  // info 会话切换时由 useConversationSessions.select 调用，先预加载历史再切换 activeSessionId
  // info 确保切换瞬间 UI 已有历史数据，无闪烁
  const loadMessagesForSession = useCallback(
    (targetSessionKey: string, messages: AiChatMessage[]) => {
      const targetStoreKey = featureType
        ? `${featureType}:${targetSessionKey}`
        : targetSessionKey;
      const s = getOrCreateSession(targetStoreKey, featureType);
      s.messages = messages;
      s.chatError = null;
      s.lastUserMessage = null;
      s.thinking = '';
      s.assistantText = '';
      s.toolParts = [];
      s.streamingAssistantId = null;
      s.pendingApprovals = [];
      s.lastToolCallArgs = null;
      s.pendingUserQuestion = null;
      s.pendingUserConversationId = null;
      triggerRerender(targetStoreKey);
    },
    [featureType],
  );

  // info 删除消息（级联删除）
  const deleteMessage = useCallback(
    (messageId: string) => {
      const s = sessionStore.get(storeKeyRef.current);
      if (!s) return;
      const idx = s.messages.findIndex((m) => m.id === messageId);
      if (idx >= 0) {
        s.messages = s.messages.slice(0, idx);
      }
      triggerRerender(storeKeyRef.current);
    },
    [],
  );

  // info 审批操作（scope 存在时载荷透传会话范围，主进程记忆后同会话同类操作免审批）
  const approveApproval = useCallback(
    async (
      approvalId: string,
      updatedInput?: Record<string, unknown>,
      scope?: 'session',
    ) => {
      const s = sessionStore.get(storeKeyRef.current);
      if (!s) return;
      // info 从 pendingApprovals 查找对应条目，透传 toolName/toolArgs
      // info 修复 B-P1-2：缺参导致续跑轮次不主动执行工具 → 结果不回填 → 重复弹审批
      const approval = s.pendingApprovals.find(
        (a) => a.approvalId === approvalId,
      );
      try {
        await ipcRendererInvoke(IpcMainKey.AIToolApprovalRespond, {
          approvalId,
          approved: true,
          updatedInput,
          topicId: sessionKeyRef.current,
          toolName: approval?.toolName,
          toolArgs: approval?.toolArgs,
          ...(scope ? { scope } : {}),
        });
        s.pendingApprovals = s.pendingApprovals.filter(
          (a) => a.approvalId !== approvalId,
        );
        triggerRerender(storeKeyRef.current);
      } catch (e) {
        console.error('[useAiChat] 审批提交失败:', e);
      }
    },
    [],
  );

  const denyApproval = useCallback(
    async (approvalId: string, scope?: 'session') => {
      const s = sessionStore.get(storeKeyRef.current);
      if (!s) return;
      const approval = s.pendingApprovals.find(
        (a) => a.approvalId === approvalId,
      );
      try {
        await ipcRendererInvoke(IpcMainKey.AIToolApprovalRespond, {
          approvalId,
          approved: false,
          topicId: sessionKeyRef.current,
          toolName: approval?.toolName,
          toolArgs: approval?.toolArgs,
          ...(scope ? { scope } : {}),
        });
        s.pendingApprovals = s.pendingApprovals.filter(
          (a) => a.approvalId !== approvalId,
        );
        triggerRerender(storeKeyRef.current);
      } catch (e) {
        console.error('[useAiChat] 审批拒绝失败:', e);
      }
    },
    [],
  );

  const alwaysAllowApproval = useCallback(
    async (approvalId: string, scope?: 'session') => {
      const s = sessionStore.get(storeKeyRef.current);
      if (!s) return;
      const approval = s.pendingApprovals.find(
        (a) => a.approvalId === approvalId,
      );
      if (approval) {
        s.alwaysAllowedTools.add(approval.toolName);
      }
      // info 持久化始终允许工具到后端（跨进程生命周期生效，重启后仍自动批准）
      // info 非阻塞发送，失败不影响本次审批通过
      if (approval?.toolName) {
        request
          .post(NodeIPCServerUrl.AIApprovalPolicyManage, {
            action: 'add',
            toolName: approval.toolName,
          })
          .catch((err: unknown) => {
            console.error('[useAiChat] 持久化始终允许工具失败:', err);
          });
      }
      try {
        await ipcRendererInvoke(IpcMainKey.AIToolApprovalRespond, {
          approvalId,
          approved: true,
          topicId: sessionKeyRef.current,
          ...(scope ? { scope } : {}),
        });
        s.pendingApprovals = s.pendingApprovals.filter(
          (a) => a.approvalId !== approvalId,
        );
        triggerRerender(storeKeyRef.current);
      } catch (e) {
        console.error('[useAiChat] 始终同意提交失败:', e);
      }
    },
    [],
  );

  // info 切换会话级自动审批开关（按当前会话槽位写入并触发重渲染）
  const setSessionAutoApprove = useCallback(
    (enabled: boolean) => {
      const s = sessionStore.get(storeKeyRef.current);
      if (!s) return;
      s.sessionAutoApprove = enabled;
      triggerRerender(storeKeyRef.current);
    },
    [],
  );

  // info 首问建会时同步 storeKey（供 useEnsureActiveSessionSend 在 sendMessage 前调用）
  // info 同时更新 sessionKeyRef，确保审批等 IPC 调用使用正确 topicId
  const setActiveSessionKey = useCallback((key: string) => {
    sessionKeyRef.current = key;
    storeKeyRef.current = featureType ? `${featureType}:${key}` : key;
  }, [featureType]);

  return {
    messages,
    isStreaming,
    chatError,
    sendMessage,
    stopGeneration,
    regenerateLast,
    regenerateFrom,
    clearMessages,
    replaceMessages,
    loadMessagesForSession,
    deleteMessage,
    setActiveSessionKey,
    pendingApprovals: session.pendingApprovals,
    approveApproval,
    denyApproval,
    alwaysAllowApproval,
    sessionAutoApprove: session.sessionAutoApprove,
    setSessionAutoApprove,
    pendingUserQuestion: session.pendingUserQuestion,
    pendingUserConversationId: session.pendingUserConversationId,
  };
}
