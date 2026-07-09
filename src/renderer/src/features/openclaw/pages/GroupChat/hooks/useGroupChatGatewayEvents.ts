/**
 * 群聊 Gateway 事件监听 Hook
 * 订阅 Gateway 的 notification 和 chat-message 事件
 * 根据 sessionKey 前缀过滤群聊事件，分发到 messageStore 的流式处理方法
 * 参照 openclaw/stores/gateway.ts 的事件订阅机制
 */
import { useEffect, useRef } from 'react';
import { subscribeHostEvent } from '../../../lib/host-events';
import { useMessageStore } from '../stores/messageStore';
import { useTaskStore } from '../stores/taskStore';
import { GroupContentBlockType } from '../types/message';
import { TaskStatus } from '../types/task';
import type { GroupContentBlock, TaskCardData, SubTaskProgressData } from '../types/message';
import { parseDecompositionResponse } from '../utils/decompositionParser';

/* 群聊 sessionKey 前缀 */
const GROUPCHAT_SESSION_KEY_PREFIX = 'agent:';

/* 事件去重缓存 */
const eventDedupeMap = new Map<string, number>();
const EVENT_DEDUPE_TTL_MS = 30_000;

/* 清理过期去重键 */
function pruneEventDedupe(): void {
  const now = Date.now();
  for (const [key, ts] of eventDedupeMap) {
    if (now - ts > EVENT_DEDUPE_TTL_MS) {
      eventDedupeMap.delete(key);
    }
  }
}

/* 构建事件去重键 */
function buildEventDedupeKey(event: Record<string, unknown>): string | null {
  const runId = event.runId != null ? String(event.runId) : '';
  const sessionKey = event.sessionKey != null ? String(event.sessionKey) : '';
  const seq = event.seq != null ? String(event.seq) : '';
  const state = event.state != null ? String(event.state) : '';
  if (runId || sessionKey || seq || state) {
    return [runId, sessionKey, seq, state].join('|');
  }
  return null;
}

/* 判断事件是否需要处理（去重） */
function shouldProcessEvent(event: Record<string, unknown>): boolean {
  const key = buildEventDedupeKey(event);
  if (!key) return true;
  const now = Date.now();
  pruneEventDedupe();
  if (eventDedupeMap.has(key)) return false;
  eventDedupeMap.set(key, now);
  return true;
}

/* 从 sessionKey 中提取 agentId 和 roomId */
function parseGroupChatSessionKey(sessionKey: string): { agentId: string; roomId: string } | null {
  /* 格式: agent:{agentId}:groupchat:{roomId} */
  if (!sessionKey.startsWith(GROUPCHAT_SESSION_KEY_PREFIX)) return null;
  const parts = sessionKey.split(':');
  if (parts.length < 4 || parts[2] !== 'groupchat') return null;
  return { agentId: parts[1], roomId: parts[3] };
}

/* 处理群聊 Gateway 通知事件 */
function handleGroupChatNotification(payload: { method?: string; params?: Record<string, unknown> } | undefined): void {
  if (!payload || payload.method !== 'agent' || !payload.params || typeof payload.params !== 'object') return;

  const p = payload.params;
  const data = (p.data && typeof p.data === 'object') ? (p.data as Record<string, unknown>) : {};
  const sessionKey = String(p.sessionKey ?? data.sessionKey ?? '');
  const parsed = parseGroupChatSessionKey(sessionKey);
  if (!parsed) return;

  const eventState = String(p.state ?? data.state ?? '');
  const message = p.message ?? data.message;
  const runId = String(p.runId ?? data.runId ?? '');
  const phase = String(data.phase ?? p.phase ?? '');

  /* 处理流式增量事件 */
  if (eventState === 'delta' && message && typeof message === 'object') {
    const msg = message as Record<string, unknown>;
    const deltaText = extractDeltaText(msg);
    const deltaType = extractDeltaType(msg);
    const eventId = String(p.seq ?? data.seq ?? '');
    const toolCallsArr = (msg.toolCalls ?? msg.tool_calls ?? []) as Array<Record<string, unknown>>;
    const firstToolCall = toolCallsArr[0] ?? {};
    const toolName = String(firstToolCall.name ?? '');
    const toolCallId = String(firstToolCall.id ?? '');
    const toolOutput = extractToolOutput(msg);

    useMessageStore.getState().handleStreamDelta(parsed.roomId, parsed.agentId, {
      type: deltaType,
      text: deltaText,
      eventId,
      runId,
      sessionKey,
      toolName: deltaType === 'tool_use' ? toolName : undefined,
      toolCallId: deltaType === 'tool_use' || deltaType === 'tool_result' ? toolCallId : undefined,
      toolOutput: deltaType === 'tool_result' ? toolOutput : undefined,
    });
    return;
  }

  /* 处理流式完成事件 */
  if (eventState === 'final' || eventState === 'done') {
    const contentBlocks = extractContentBlocks(message);
    useMessageStore.getState().handleStreamFinal(parsed.roomId, parsed.agentId, {
      content: contentBlocks,
      runId,
      sessionKey,
      senderName: extractSenderName(message, parsed.agentId),
      roleId: extractRoleId(message),
    });
    /* 检测Agent响应是否包含任务拆解结果（参照CrewAI Planning Agent _parse_steps） */
    detectDecompositionResult(parsed.roomId, parsed.agentId, contentBlocks);
    return;
  }

  /* 处理流式错误事件 */
  if (eventState === 'error') {
    useMessageStore.getState().handleStreamError(parsed.roomId, parsed.agentId, {
      error: String(p.errorMessage ?? data.errorMessage ?? '响应出错'),
      runId,
      sessionKey,
    });
    return;
  }

  /* 处理 Agent 启动阶段 */
  if (phase === 'started' && runId) {
    /* Agent 开始响应，确保流式状态已初始化 */
    const state = useMessageStore.getState();
    const existingStreaming = state.streamingByAgent[parsed.agentId];
    if (!existingStreaming?.isStreaming) {
      useMessageStore.getState().handleStreamDelta(parsed.roomId, parsed.agentId, {
        type: 'text',
        text: '',
        eventId: `start_${runId}`,
        runId,
        sessionKey,
      });
    }
    return;
  }

  /* 处理 Agent 完成阶段 */
  if (phase === 'completed' || phase === 'done' || phase === 'finished' || phase === 'end') {
    /* flush 节流器确保所有内容已渲染 */
    const { streamingByAgent } = useMessageStore.getState();
    const streaming = streamingByAgent[parsed.agentId];
    if (streaming?.isStreaming) {
      useMessageStore.getState().handleStreamFinal(parsed.roomId, parsed.agentId, {
        content: [],
        runId,
        sessionKey,
        senderName: extractSenderName(message, parsed.agentId),
        roleId: extractRoleId(message),
      });
    }
  }
}

/* 处理群聊 Gateway 聊天消息事件 */
function handleGroupChatChatMessage(data: unknown): void {
  const chatData = data as Record<string, unknown>;
  const payload = ('message' in chatData && typeof chatData.message === 'object')
    ? chatData.message as Record<string, unknown>
    : chatData;

  const sessionKey = String(payload.sessionKey ?? chatData.sessionKey ?? '');
  const parsed = parseGroupChatSessionKey(sessionKey);
  if (!parsed) return;

  if (!shouldProcessEvent(payload)) return;

  const eventState = String(payload.state ?? 'final');
  const runId = String(payload.runId ?? chatData.runId ?? '');

  if (eventState === 'delta') {
    const deltaText = extractDeltaText(payload);
    const deltaType = extractDeltaType(payload);
    useMessageStore.getState().handleStreamDelta(parsed.roomId, parsed.agentId, {
      type: deltaType,
      text: deltaText,
      eventId: String(payload.seq ?? ''),
      runId,
      sessionKey,
    });
    return;
  }

  /* 默认视为 final */
  const contentBlocks = extractContentBlocks(payload);
  useMessageStore.getState().handleStreamFinal(parsed.roomId, parsed.agentId, {
    content: contentBlocks,
    runId,
    sessionKey,
    senderName: extractSenderName(payload, parsed.agentId),
    roleId: extractRoleId(payload),
  });
}

/* 从消息对象中提取增量文本 */
function extractDeltaText(msg: Record<string, unknown>): string {
  if (typeof msg.content === 'string') return msg.content;
  if (typeof msg.text === 'string') return msg.text;
  if (typeof msg.delta === 'string') return msg.delta;
  if (Array.isArray(msg.content)) {
    const textParts: string[] = [];
    for (const block of msg.content) {
      if (typeof block === 'string') {
        textParts.push(block);
      } else if (block && typeof block === 'object') {
        const b = block as Record<string, unknown>;
        if (b.type === 'text' && typeof b.text === 'string') {
          textParts.push(b.text);
        }
      }
    }
    return textParts.join('');
  }
  return '';
}

/* 从消息对象中提取增量类型 */
function extractDeltaType(msg: Record<string, unknown>): string {
  if (msg.thinking || msg.thinkingContent) return 'thinking';
  const toolCalls = msg.toolCalls ?? msg.tool_calls;
  if (Array.isArray(toolCalls) && toolCalls.length > 0) return 'tool_use';
  if (msg.toolResult ?? msg.tool_result) return 'tool_result';
  return 'text';
}

/* 从消息对象中提取工具输出 */
function extractToolOutput(msg: Record<string, unknown>): string {
  if (typeof msg.toolResult === 'string') return msg.toolResult;
  if (typeof msg.tool_result === 'string') return msg.tool_result;
  if (typeof msg.content === 'string') return msg.content;
  return '';
}

/* 从消息对象中提取内容块列表 */
function extractContentBlocks(message: unknown): GroupContentBlock[] {
  if (!message || typeof message !== 'object') return [];
  const msg = message as Record<string, unknown>;

  /* 直接解析 content 数组 */
  if (Array.isArray(msg.content)) {
    return msg.content.map((block: unknown) => {
      if (typeof block === 'string') {
        return makeTextBlock(block);
      }
      if (block && typeof block === 'object') {
        const b = block as Record<string, unknown>;
        return {
          type: String(b.type ?? 'text') as GroupContentBlockType,
          text: typeof b.text === 'string' ? b.text : null,
          language: typeof b.language === 'string' ? b.language : null,
          thinking: typeof b.thinking === 'string' ? b.thinking : null,
          toolName: typeof b.toolName === 'string' ? b.toolName : null,
          toolCallId: typeof b.toolCallId === 'string' ? b.toolCallId : null,
          toolInput: b.toolInput ?? null,
          toolOutput: typeof b.toolOutput === 'string' ? b.toolOutput : null,
          imageUrl: typeof b.imageUrl === 'string' ? b.imageUrl : null,
          taskData: (b.taskData as TaskCardData | null) ?? null,
          subTaskData: (b.subTaskData as SubTaskProgressData | null) ?? null,
        };
      }
      return makeTextBlock('');
    });
  }

  /* 字符串内容 */
  if (typeof msg.content === 'string' && msg.content) {
    return [makeTextBlock(msg.content)];
  }

  return [];
}

/* 创建文本内容块 */
function makeTextBlock(text: string): GroupContentBlock {
  return {
    type: GroupContentBlockType.Text,
    text,
    language: null,
    thinking: null,
    toolName: null,
    toolCallId: null,
    toolInput: null,
    toolOutput: null,
    imageUrl: null,
    taskData: null,
    subTaskData: null,
  };
}

/* 从消息对象中提取发送者名称 */
function extractSenderName(message: unknown, fallbackAgentId: string): string {
  if (!message || typeof message !== 'object') return fallbackAgentId;
  const msg = message as Record<string, unknown>;
  if (typeof msg.senderName === 'string') return msg.senderName;
  if (typeof msg.name === 'string') return msg.name;
  return fallbackAgentId;
}

/* 从消息对象中提取角色ID */
function extractRoleId(message: unknown): string | null {
  if (!message || typeof message !== 'object') return null;
  const msg = message as Record<string, unknown>;
  if (typeof msg.roleId === 'string') return msg.roleId;
  if (typeof msg.role === 'string') return msg.role;
  return null;
}

/**
 * 群聊 Gateway 事件监听 Hook
 * 在组件挂载时订阅 Gateway 事件，卸载时自动取消订阅
 */
export function useGroupChatGatewayEvents(): void {
  /* 保存取消订阅函数的 ref */
  const unsubscribersRef = useRef<Array<() => void>>([]);

  useEffect(() => {
    /* 订阅 Gateway 通知事件 */
    const unsubNotification = subscribeHostEvent<{ method?: string; params?: Record<string, unknown> }>(
      'gateway:notification',
      (payload) => {
        handleGroupChatNotification(payload);
      },
    );

    /* 订阅 Gateway 聊天消息事件 */
    const unsubChatMessage = subscribeHostEvent(
      'gateway:chat-message',
      (payload) => {
        handleGroupChatChatMessage(payload);
      },
    );

    unsubscribersRef.current = [unsubNotification, unsubChatMessage];

    return () => {
      for (const unsub of unsubscribersRef.current) {
        unsub();
      }
      unsubscribersRef.current = [];
    };
  }, []);
}

/* 检测Agent响应是否包含任务拆解结果（参照CrewAI Planning Agent _parse_steps）
 * 当协调者Agent完成拆解后，自动更新任务状态为awaiting_confirmation
 * @param roomId 房间ID
 * @param agentId Agent ID
 * @param contentBlocks 消息内容块列表
 */
function detectDecompositionResult(
  roomId: string,
  agentId: string,
  contentBlocks: GroupContentBlock[],
): void {
  /* 提取所有文本内容 */
  const fullText = contentBlocks
    .filter((b) => b.type === GroupContentBlockType.Text && b.text)
    .map((b) => b.text)
    .join('\n');
  /* 快速判断是否可能包含拆解结果 */
  if (!fullText.includes('subTasks') && !fullText.includes('子任务')) return;
  /* 使用decompositionParser解析 */
  const parsed = parseDecompositionResponse(fullText);
  if (parsed.subTasks.length === 0) return;
  /* 查找当前房间中状态为decomposing的任务 */
  const taskState = useTaskStore.getState();
  const decomposingTask = taskState.tasks.find(
    (t) => t.roomId === roomId && t.status === 'decomposing',
  );
  if (!decomposingTask) return;
  /* 更新任务状态为awaiting_confirmation */
  useTaskStore.getState().updateTaskInList(decomposingTask.id, {
    status: TaskStatus.AwaitingConfirmation,
  });
}
