/**
 * Gateway 状态管理 Store
 * 纯状态管理：仅管理状态和同步 setter
 * API 调用通过 apis/gateway.ts 中的 hooks 完成
 * 事件订阅通过 initEventSubscriptions() 初始化
 */
import { create } from 'zustand';
import { invokeIpc } from '../lib/api-client';
import { subscribeHostEvent } from '../lib/host-events';
import type { GatewayStatus } from '../types/gateway';
import type { ChatRuntimeEvent } from '../../../../../shared/chat-runtime-events';
import { sessionKeysAreEquivalent } from './chat/cron-session-utils';

let gatewayEventUnsubscribers: Array<() => void> | null = null;
const gatewayEventDedupe = new Map<string, number>();
const GATEWAY_EVENT_DEDUPE_TTL_MS = 30_000;
const LOAD_SESSIONS_MIN_INTERVAL_MS = 1_200;
const LOAD_HISTORY_MIN_INTERVAL_MS = 800;
let lastLoadSessionsAt = 0;
let lastLoadHistoryAt = 0;

/* Gateway 健康检查响应 */
interface GatewayHealth {
  ok: boolean;
  error?: string;
  uptime?: number;
  status?: unknown;
  snapshot?: unknown;
}

/* Gateway 启停操作响应 */
interface GatewayActionResponse {
  success: boolean;
  error?: string;
}

/* Gateway 状态接口 */
interface GatewayState {
  status: GatewayStatus;
  health: GatewayHealth | null;
  isInitialized: boolean;
  lastError: string | null;
  initEventSubscriptions: () => void;
  rpc: <T>(method: string, params?: unknown, timeoutMs?: number) => Promise<T>;
  setStatus: (status: GatewayStatus) => void;
  setHealth: (health: GatewayHealth | null) => void;
  setInitialized: (initialized: boolean) => void;
  setLastError: (error: string | null) => void;
  clearError: () => void;
}

/* 清理过期的去重键 */
function pruneGatewayEventDedupe(now: number): void {
  for (const [key, ts] of gatewayEventDedupe) {
    if (now - ts > GATEWAY_EVENT_DEDUPE_TTL_MS) {
      gatewayEventDedupe.delete(key);
    }
  }
}

/* 构建事件去重键 */
function buildGatewayEventDedupeKey(event: Record<string, unknown>): string | null {
  const runId = event.runId != null ? String(event.runId) : '';
  const sessionKey = event.sessionKey != null ? String(event.sessionKey) : '';
  const seq = event.seq != null ? String(event.seq) : '';
  const state = event.state != null ? String(event.state) : '';
  if (runId || sessionKey || seq || state) {
    return [runId, sessionKey, seq, state].join('|');
  }
  const message = event.message;
  if (message && typeof message === 'object') {
    const msg = message as Record<string, unknown>;
    const messageId = msg.id != null ? String(msg.id) : '';
    const stopReason = msg.stopReason ?? msg.stop_reason;
    if (messageId || stopReason) {
      return `msg|${messageId}|${String(stopReason ?? '')}`;
    }
  }
  return null;
}

/* 构建 final 消息 ID 去重键 */
function getMessageIdDedupeKey(event: Record<string, unknown>): string | null {
  const state = event.state != null ? String(event.state) : '';
  if (state !== 'final') return null;
  const message = event.message;
  if (message && typeof message === 'object') {
    const msgId = (message as Record<string, unknown>).id;
    if (msgId != null) return `final-msgid|${String(msgId)}`;
  }
  return null;
}

/* 判断事件是否需要处理（去重） */
function shouldProcessGatewayEvent(event: Record<string, unknown>): boolean {
  const key = buildGatewayEventDedupeKey(event);
  const msgKey = getMessageIdDedupeKey(event);
  if (!key && !msgKey) return true;
  const now = Date.now();
  pruneGatewayEventDedupe(now);
  if ((key && gatewayEventDedupe.has(key)) || (msgKey && gatewayEventDedupe.has(msgKey))) {
    return false;
  }
  if (key) gatewayEventDedupe.set(key, now);
  if (msgKey) gatewayEventDedupe.set(msgKey, now);
  return true;
}

/* 节流加载会话列表 */
function maybeLoadSessions(
  state: { loadSessions: () => Promise<void> },
  force = false,
): void {
  const now = Date.now();
  if (!force && now - lastLoadSessionsAt < LOAD_SESSIONS_MIN_INTERVAL_MS) return;
  lastLoadSessionsAt = now;
  void state.loadSessions();
}

/* 节流加载历史记录 */
function maybeLoadHistory(
  state: { loadHistory: (quiet?: boolean) => Promise<void> },
  force = false,
): void {
  const now = Date.now();
  if (!force && now - lastLoadHistoryAt < LOAD_HISTORY_MIN_INTERVAL_MS) return;
  lastLoadHistoryAt = now;
  void state.loadHistory(true);
}

/* 处理 Gateway 通知事件 */
function handleGatewayNotification(notification: { method?: string; params?: Record<string, unknown> } | undefined): void {
  const payload = notification;
  if (!payload || payload.method !== 'agent' || !payload.params || typeof payload.params !== 'object') {
    return;
  }

  const p = payload.params;
  const data = (p.data && typeof p.data === 'object') ? (p.data as Record<string, unknown>) : {};
  const phase = data.phase ?? p.phase;
  const hasChatData = (p.state ?? data.state) || (p.message ?? data.message);

  if (hasChatData) {
    const normalizedEvent: Record<string, unknown> = {
      ...data,
      runId: p.runId ?? data.runId,
      sessionKey: p.sessionKey ?? data.sessionKey,
      stream: p.stream ?? data.stream,
      seq: p.seq ?? data.seq,
      state: p.state ?? data.state,
      message: p.message ?? data.message,
    };
    if (shouldProcessGatewayEvent(normalizedEvent)) {
      import('./chat')
        .then(({ useChatStore }) => {
          useChatStore.getState().handleChatEvent(normalizedEvent);
        })
        .catch(() => {});
    }
  }

  const runId = p.runId ?? data.runId;
  const sessionKey = p.sessionKey ?? data.sessionKey;
  if (phase === 'started' && runId != null && sessionKey != null) {
    import('./chat')
      .then(({ useChatStore }) => {
        const state = useChatStore.getState();
        const resolvedSessionKey = String(sessionKey);
        // cron run 在 run-scoped key 下推送；按等价判定是否为当前会话或已知会话
        const matchesCurrentSession = sessionKeysAreEquivalent(resolvedSessionKey, state.currentSessionKey);
        const isKnownSession = state.sessions.some(
          (session) => sessionKeysAreEquivalent(session.key, resolvedSessionKey),
        );
        const shouldRefreshSessions = !matchesCurrentSession && !isKnownSession;
        if (shouldRefreshSessions) {
          maybeLoadSessions(state, true);
        }
        // 匹配当前会话时刷出刚写入的 cron 触发消息，为执行图提供 run 锚点
        if (matchesCurrentSession) {
          maybeLoadHistory(state, true);
        }

        state.handleChatEvent({
          state: 'started',
          runId,
          sessionKey: resolvedSessionKey,
        });
      })
      .catch(() => {});
  }

  const isPerMessageEnd = phase === 'end';
  const isRunCompletion = phase === 'completed' || phase === 'done' || phase === 'finished';
  const isRunFailure = phase === 'error' || phase === 'failed' || phase === 'aborted' || phase === 'cancelled';
  const isRunTerminal = isRunCompletion || isRunFailure;
  if (isPerMessageEnd || isRunTerminal) {
    import('./chat')
      .then(({ useChatStore }) => {
        const state = useChatStore.getState();
        const resolvedSessionKey = sessionKey != null ? String(sessionKey) : null;
        // cron run 在 run-scoped key 下推送；按等价判定是否为当前会话或已知会话
        const matchesCurrentSession = resolvedSessionKey != null
          && sessionKeysAreEquivalent(resolvedSessionKey, state.currentSessionKey);
        const isKnownSession = resolvedSessionKey != null && state.sessions.some(
          (session) => sessionKeysAreEquivalent(session.key, resolvedSessionKey),
        );
        const shouldRefreshSessions = resolvedSessionKey != null && !matchesCurrentSession && !isKnownSession;
        if (shouldRefreshSessions) {
          maybeLoadSessions(state);
        }

        const isCurrentSession = resolvedSessionKey == null || matchesCurrentSession;
        const matchesActiveRun = runId != null && state.activeRunId != null && String(runId) === state.activeRunId;

        if (isCurrentSession || matchesActiveRun) {
          maybeLoadHistory(state);
        }
        if (isRunTerminal && (isCurrentSession || matchesActiveRun) && state.sending) {
          useChatStore.setState({
            sending: false,
            activeRunId: null,
            pendingFinal: false,
            lastUserMessageAt: null,
            error: isRunFailure ? state.error : null,
            runError: isRunFailure ? state.runError : null,
          });
        }
      })
      .catch(() => {});
  }
}

/* 处理 Gateway 聊天消息 */
function handleGatewayChatMessage(data: unknown): void {
  import('./chat').then(({ useChatStore }) => {
    const chatData = data as Record<string, unknown>;
    const payload = ('message' in chatData && typeof chatData.message === 'object')
      ? chatData.message as Record<string, unknown>
      : chatData;

    if (payload.state) {
      if (!shouldProcessGatewayEvent(payload)) return;
      useChatStore.getState().handleChatEvent(payload);
      return;
    }

    const normalized = {
      state: 'final',
      message: payload,
      runId: chatData.runId ?? payload.runId,
    };
    if (!shouldProcessGatewayEvent(normalized)) return;
    useChatStore.getState().handleChatEvent(normalized);
  }).catch(() => {});
}

/* 将新版 ChatRuntimeEvent 转换为 handleChatEvent 旧格式 */
function runtimeEventToOldFormat(event: ChatRuntimeEvent): Record<string, unknown> | null {
  const base: Record<string, unknown> = {
    runId: event.runId,
    sessionKey: event.sessionKey ?? null,
    seq: event.seq,
  };

  switch (event.type) {
    case 'run.started':
      return { ...base, state: 'started' };
    case 'run.ended': {
      if (event.status === 'error') {
        return { ...base, state: 'error', error: event.error };
      }
      if (event.status === 'aborted') {
        return { ...base, state: 'aborted', error: event.error };
      }
      /* completed → 空 message 触发历史重载 */
      return { ...base, state: 'final' };
    }
    case 'assistant.delta':
      return {
        ...base,
        state: 'delta',
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: event.text || event.delta || '' }],
        },
      };
    case 'thinking.delta':
      return {
        ...base,
        state: 'delta',
        message: {
          role: 'thinking',
          content: event.text || event.delta || '',
        },
      };
    default:
      /* 其他事件类型仍由 legacy gateway:notification 管道处理 */
      return null;
  }
}

/* 处理新版归一化聊天运行时事件（渐进式：转为旧格式调用 handleChatEvent） */
function handleChatRuntimeEvent(event: ChatRuntimeEvent): void {
  /* 将 ChatRuntimeEvent 转换为 handleChatEvent 可处理的旧格式 */
  const oldEvent = runtimeEventToOldFormat(event);
  if (!oldEvent) return;
  if (!shouldProcessGatewayEvent(oldEvent)) return;

  import('./chat').then(({ useChatStore }) => {
    useChatStore.getState().handleChatEvent(oldEvent);
  }).catch(() => {});
}

/* 映射 Channel 状态 */
function mapChannelStatus(status: string): 'connected' | 'connecting' | 'disconnected' | 'error' {
  switch (status) {
    case 'connected':
    case 'running':
      return 'connected';
    case 'connecting':
    case 'starting':
      return 'connecting';
    case 'error':
    case 'failed':
      return 'error';
    default:
      return 'disconnected';
  }
}

/* 获取当前环境的 Gateway 默认端口 */
const getDefaultGatewayPort = (): number => {
  const env = (process.env.NODE_ENV ?? 'production').toLowerCase();
  return env === 'development' ? 15789 : 18789;
};

export type { GatewayHealth, GatewayActionResponse };

export const useGatewayStore = create<GatewayState>((set, _get) => ({
  status: {
    state: 'stopped',
    port: getDefaultGatewayPort(),
  },
  health: null,
  isInitialized: false,
  lastError: null,

  /* 初始化 Gateway 事件订阅（不包含 API 调用） */
  initEventSubscriptions: () => {
    if (gatewayEventUnsubscribers) return;

    const unsubscribers: Array<() => void> = [];
    unsubscribers.push(subscribeHostEvent<GatewayStatus>('gateway:status', (payload) => {
      set({ status: payload });
    }));
    unsubscribers.push(subscribeHostEvent<{ message?: string }>('gateway:error', (payload) => {
      set({ lastError: payload.message || 'Gateway error' });
    }));
    unsubscribers.push(subscribeHostEvent<{ method?: string; params?: Record<string, unknown> }>(
      'gateway:notification',
      (payload) => {
        handleGatewayNotification(payload);
      },
    ));
    unsubscribers.push(subscribeHostEvent('gateway:chat-message', (payload) => {
      handleGatewayChatMessage(payload);
    }));
    unsubscribers.push(subscribeHostEvent<ChatRuntimeEvent>('chat:runtime-event', (payload) => {
      handleChatRuntimeEvent(payload);
    }));
    unsubscribers.push(subscribeHostEvent<{ channelId?: string; status?: string }>(
      'gateway:channel-status',
      (update) => {
        import('./channels')
          .then(({ useChannelsStore }) => {
            if (!update.channelId || !update.status) return;
            const state = useChannelsStore.getState();
            const channel = state.channels.find((item) => item.type === update.channelId);
            if (channel) {
              const newStatus = mapChannelStatus(update.status);
              state.updateChannel(channel.id, { status: newStatus });

              if (newStatus === 'disconnected' || newStatus === 'error') {
                state.scheduleAutoReconnect(channel.id);
              } else if (newStatus === 'connected' || newStatus === 'connecting') {
                state.clearAutoReconnect(channel.id);
              }
            }
          })
          .catch(() => {});
      },
    ));
    gatewayEventUnsubscribers = unsubscribers;
  },

  /* Gateway RPC 调用（保持 IPC 通信） */
  rpc: async <T>(method: string, params?: unknown, timeoutMs?: number): Promise<T> => {
    const response = await invokeIpc<{
      success: boolean;
      result?: T;
      error?: string;
    }>('gateway:rpc', method, params, timeoutMs);
    if (!response.success) {
      throw new Error(response.error || `Gateway RPC failed: ${method}`);
    }
    return response.result as T;
  },

  setStatus: (status) => set({ status }),

  setHealth: (health) => set({ health }),

  setInitialized: (initialized) => set({ isInitialized: initialized }),

  setLastError: (error) => set({ lastError: error }),

  clearError: () => set({ lastError: null }),
}));
