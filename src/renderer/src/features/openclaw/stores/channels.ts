/**
 * Channel 状态管理 Store
 * 纯状态管理：仅管理状态和同步 setter
 * API 调用通过 apis/channel.ts 中的 hooks 完成
 */
import { create } from 'zustand';
import { useGatewayStore } from './gateway';
import { CHANNEL_NAMES, type Channel, type ChannelType } from '../types/channel';
import { toOpenClawChannelType, toUiChannelType } from '../lib/channel-alias';

/* 添加 Channel 参数 */
interface AddChannelParams {
  type: ChannelType;
  name: string;
  token?: string;
}

/* Channel 运行时账户快照 */
interface ChannelRuntimeAccountSnapshot {
  accountId?: string;
  configured?: boolean;
  connected?: boolean;
  running?: boolean;
  lastError?: string;
  name?: string;
  linked?: boolean;
  lastConnectedAt?: number | null;
  lastInboundAt?: number | null;
  lastOutboundAt?: number | null;
  lastProbeAt?: number | null;
  probe?: { ok?: boolean } | null;
}

/* Gateway channels.status RPC 响应 */
type ChannelsStatusResult = {
  channelOrder?: string[];
  channels?: Record<string, unknown>;
  channelAccounts?: Record<string, Array<ChannelRuntimeAccountSnapshot>>;
  channelDefaultAccountId?: Record<string, string>;
};

/* Channel 状态接口 */
interface ChannelsState {
  channels: Channel[];
  loading: boolean;
  error: string | null;
  fetchChannels: () => Promise<void>;
  connectChannel: (channelId: string) => Promise<void>;
  disconnectChannel: (channelId: string) => Promise<void>;
  setChannels: (channels: Channel[]) => void;
  updateChannel: (channelId: string, updates: Partial<Channel>) => void;
  clearError: () => void;
  scheduleAutoReconnect: (channelId: string) => void;
  clearAutoReconnect: (channelId: string) => void;
}

const reconnectTimers = new Map<string, NodeJS.Timeout>();
const reconnectAttempts = new Map<string, number>();

/* 拆分 channelId 为 channelType 和 accountId */
function splitChannelId(channelId: string): { channelType: string; accountId?: string } {
  const separatorIndex = channelId.indexOf('-');
  if (separatorIndex === -1) {
    return { channelType: channelId };
  }
  return {
    channelType: channelId.slice(0, separatorIndex),
    accountId: channelId.slice(separatorIndex + 1),
  };
}

/* 判断 Channel 运行时账户是否已连接 */
function isChannelRuntimeConnected(account: ChannelRuntimeAccountSnapshot): boolean {
  return account.connected === true || account.running === true;
}

/* 从账户列表中提取连接状态 */
function pickChannelRuntimeStatus(
  accounts: ChannelRuntimeAccountSnapshot[],
  summary?: { error?: string; lastError?: string } | undefined,
): Channel['status'] {
  if (summary?.error || summary?.lastError) return 'error';
  const hasConnected = accounts.some((a) => isChannelRuntimeConnected(a));
  if (hasConnected) return 'connected';
  const hasConnecting = accounts.some((a) => a.running === true);
  if (hasConnecting) return 'connecting';
  return 'disconnected';
}

export type { AddChannelParams, ChannelRuntimeAccountSnapshot, ChannelsStatusResult };
export { splitChannelId };

export const useChannelsStore = create<ChannelsState>((set, get) => ({
  channels: [],
  loading: false,
  error: null,

  /* 获取 Channel 列表（通过 Gateway RPC） */
  fetchChannels: async () => {
    const previousChannels = get().channels;
    set({ loading: true, error: null });
    try {
      const data = await useGatewayStore.getState().rpc<ChannelsStatusResult>(
        'channels.status', { probe: previousChannels.length === 0 ? false : true },
      );
      if (data) {
        const channels: Channel[] = [];
        const channelOrder = data.channelOrder || Object.keys(data.channels || {});

        for (const channelId of channelOrder) {
          const uiChannelId = toUiChannelType(channelId) as ChannelType;
          const gatewayChannelId = toOpenClawChannelType(channelId);
          const summary = (data.channels as Record<string, unknown> | undefined)?.[channelId] as Record<string, unknown> | undefined;
          const configured =
            typeof summary?.configured === 'boolean'
              ? summary.configured
              : typeof (summary as { running?: boolean })?.running === 'boolean'
                ? true
                : false;
          if (!configured) continue;

          const accounts = data.channelAccounts?.[channelId] || [];
          const defaultAccountId = data.channelDefaultAccountId?.[channelId];
          const summarySignal = summary as { error?: string; lastError?: string } | undefined;
          const primaryAccount =
            (defaultAccountId ? accounts.find((a) => a.accountId === defaultAccountId) : undefined) ||
            accounts.find((a) => isChannelRuntimeConnected(a)) ||
            accounts[0];

          const status: Channel['status'] = pickChannelRuntimeStatus(accounts, summarySignal);
          const summaryError =
            typeof summarySignal?.error === 'string'
              ? summarySignal.error
              : typeof summarySignal?.lastError === 'string'
                ? summarySignal.lastError
                : undefined;

          channels.push({
            id: `${uiChannelId}-${primaryAccount?.accountId || 'default'}`,
            type: uiChannelId,
            name: primaryAccount?.name || CHANNEL_NAMES[uiChannelId] || uiChannelId,
            status,
            accountId: primaryAccount?.accountId,
            error:
              (typeof primaryAccount?.lastError === 'string' ? primaryAccount.lastError : undefined) ||
              (typeof summaryError === 'string' ? summaryError : undefined),
            metadata: {
              gatewayChannelId,
            },
          });
        }

        set({ channels, loading: false });
      } else {
        set({ channels: [], loading: false });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      set({
        channels: previousChannels,
        loading: false,
        error: previousChannels.length > 0 ? `渠道运行状态暂时不可用，已保留上次配置：${message}` : message,
      });
    }
  },

  /* 连接 Channel（通过 Gateway RPC） */
  connectChannel: async (channelId) => {
    const { updateChannel } = get();
    updateChannel(channelId, { status: 'connecting', error: undefined });

    try {
      const { channelType, accountId } = splitChannelId(channelId);
      await useGatewayStore.getState().rpc('channels.connect', {
        channelId: `${toOpenClawChannelType(channelType)}${accountId ? `-${accountId}` : ''}`,
      });
      updateChannel(channelId, { status: 'connected' });
    } catch (error) {
      updateChannel(channelId, { status: 'error', error: String(error) });
    }
  },

  /* 断开 Channel 连接（通过 Gateway RPC） */
  disconnectChannel: async (channelId) => {
    const { updateChannel, clearAutoReconnect } = get();
    clearAutoReconnect(channelId);

    try {
      const { channelType, accountId } = splitChannelId(channelId);
      await useGatewayStore.getState().rpc('channels.disconnect', {
        channelId: `${toOpenClawChannelType(channelType)}${accountId ? `-${accountId}` : ''}`,
      });
    } catch (error) {
      console.error('Failed to disconnect channel:', error);
    }

    updateChannel(channelId, { status: 'disconnected', error: undefined });
  },

  setChannels: (channels) => set({ channels }),

  updateChannel: (channelId, updates) => {
    set((state) => ({
      channels: state.channels.map((channel) =>
        channel.id === channelId ? { ...channel, ...updates } : channel
      ),
    }));
  },

  clearError: () => set({ error: null }),

  /* 调度自动重连 */
  scheduleAutoReconnect: (channelId) => {
    if (reconnectTimers.has(channelId)) return;

    const attempts = reconnectAttempts.get(channelId) || 0;
    const delay = Math.min(5000 * Math.pow(2, attempts), 120000);

    console.log(`[Watchdog] Scheduling auto-reconnect for ${channelId} in ${delay}ms (attempt ${attempts + 1})`);

    const timer = setTimeout(() => {
      reconnectTimers.delete(channelId);
      const state = get();
      const channel = state.channels.find((c) => c.id === channelId);

      if (channel && (channel.status === 'disconnected' || channel.status === 'error')) {
        reconnectAttempts.set(channelId, attempts + 1);
        console.log(`[Watchdog] Executing auto-reconnect for ${channelId} (attempt ${attempts + 1})`);
        state.connectChannel(channelId).catch(() => {});
      }
    }, delay);

    reconnectTimers.set(channelId, timer);
  },

  /* 清除自动重连 */
  clearAutoReconnect: (channelId) => {
    const timer = reconnectTimers.get(channelId);
    if (timer) {
      clearTimeout(timer);
      reconnectTimers.delete(channelId);
    }
    reconnectAttempts.delete(channelId);
  },
}));
