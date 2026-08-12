/**
 * Gateway 状态管理 Store
 * 纯状态管理：仅管理状态和同步 setter
 * API 调用通过 apis/gateway.ts 中的 hooks 完成
 * 事件订阅通过 initEventSubscriptions() 初始化
 *
 * v0.5.3 会话目录驱动模式：
 * - 跳过 method === 'agent' 通知（chat store 不再由 agent 通知驱动）
 * - method === 'sessions.changed' 转发到 useChatStore.handleSessionsChanged
 * - runtime 事件已在 acp-chat-session.ts 订阅，gateway 不再重复处理
 */
import { create } from 'zustand';
import { invokeIpc } from '../lib/api-client';
import { subscribeHostEvent } from '../lib/host-events';
import type { GatewayStatus, GatewayNotification } from '../types/gateway';
import type { GatewaySessionsChangedPayload } from './chat/session-catalog';

let gatewayEventUnsubscribers: Array<() => void> | null = null;
let gatewayReconcileTimer: ReturnType<typeof setInterval> | null = null;
let lastSynchronizedRuntimeIdentity: string | null = null;
let gatewaySessionGeneration = 0;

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

/* Gateway 状态接口（yuan 特有：保留 initEventSubscriptions / setHealth / setInitialized / setLastError） */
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

/* 安全转换为 Record（v0.5.3 风格） */
function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

/* 获取 Gateway 运行标识（pid + 连接时间 + 端口），用于检测运行时是否重启 */
function getGatewayRuntimeIdentity(status: GatewayStatus): string {
  return `${status.pid ?? 'none'}:${status.connectedAt ?? 'none'}:${status.port}`;
}

/**
 * 同步 Gateway 会话目录（v0.5.3 语义）
 * 网关运行标识变化时：
 * 1. 递增会话目录 generation，通知 chat store 使旧目录失效
 * 2. 订阅会话变更事件（sessions.subscribe）
 * 3. 强制重新加载会话列表（携带 generation 做守卫）
 */
function synchronizeGatewaySessionCatalog(status: GatewayStatus): void {
  if (status.state !== 'running' || status.gatewayReady === false) {
    lastSynchronizedRuntimeIdentity = null;
    return;
  }

  const identity = getGatewayRuntimeIdentity(status);
  if (identity === lastSynchronizedRuntimeIdentity) return;
  lastSynchronizedRuntimeIdentity = identity;
  gatewaySessionGeneration += 1;
  const generation = gatewaySessionGeneration;

  void (async () => {
    const chatModulePromise = import('./chat');
    try {
      const { synchronizeGatewaySessionGeneration } = await chatModulePromise;
      synchronizeGatewaySessionGeneration(generation);
    } catch {
      // 订阅失败不阻塞下方加载流程
    }

    try {
      await useGatewayStore.getState().rpc('sessions.subscribe', {});
    } catch (error) {
      console.warn('Failed to subscribe to Gateway session changes:', error);
    } finally {
      try {
        const { useChatStore } = await chatModulePromise;
        await useChatStore.getState().loadSessions({
          force: true,
          gatewayGeneration: generation,
        });
      } catch (error) {
        console.warn('Failed to hydrate Gateway session catalog:', error);
      }
    }
  })();
}

/**
 * 处理 Gateway 通知事件（v0.5.3 语义）
 * - method === 'agent'：直接 return，不再驱动 chat store（v0.5.3 chat store 由会话目录驱动）
 * - method === 'sessions.changed'：转发到 useChatStore.handleSessionsChanged
 */
function handleGatewayNotification(notification: GatewayNotification | undefined): void {
  const payload = notification;
  if (!payload || payload.method === 'agent') {
    return;
  }

  if (payload.method === 'sessions.changed') {
    const changed = asRecord(payload.params) as GatewaySessionsChangedPayload;
    import('./chat')
      .then(({ useChatStore }) => {
        useChatStore.getState().handleSessionsChanged(changed);
      })
      .catch(() => {});
    return;
  }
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
      synchronizeGatewaySessionCatalog(payload);
    }));
    unsubscribers.push(subscribeHostEvent<{ message?: string }>('gateway:error', (payload) => {
      set({ lastError: payload.message || 'Gateway error' });
    }));
    unsubscribers.push(subscribeHostEvent<GatewayNotification>(
      'gateway:notification',
      (payload) => {
        handleGatewayNotification(payload);
      },
    ));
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

    /* 周期性对账安全网：每 30 秒检查渲染层视图与主进程状态是否漂移 */
    if (gatewayReconcileTimer !== null) {
      clearInterval(gatewayReconcileTimer);
    }
    gatewayReconcileTimer = setInterval(() => {
      invokeIpc<GatewayStatus>('gateway:status')
        .then((latest) => {
          const current = useGatewayStore.getState().status;
          const stateChanged = latest.state !== current.state;
          const runtimeChanged =
            getGatewayRuntimeIdentity(latest) !== getGatewayRuntimeIdentity(current);
          const readinessChanged = latest.gatewayReady !== current.gatewayReady;
          if (stateChanged || runtimeChanged || readinessChanged) {
            useGatewayStore.getState().setStatus(latest);
          }
          synchronizeGatewaySessionCatalog(latest);
        })
        .catch(() => { /* 忽略，事件订阅最终会对账 */ });
    }, 30_000);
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
