import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { UseBoundStore, StoreApi } from 'zustand';
import { parseCronSessionKey } from './chat/cron-session-utils';
import { projectSessionRunState } from './chat/session-status';
import { hostApi } from '../lib/host-api';
import type { ChatSession } from './chat/types';

export type SessionAttention = {
  observedBusy: boolean;
  unread: boolean;
};

export type SessionAttentionTransition =
  | { type: 'rows'; rows: ChatSession[] }
  | { type: 'delete'; sessionKey: string };

export type SessionAttentionState = {
  bySessionKey: Record<string, SessionAttention>;
  pinnedKeys: string[];
  visibleSessionKey: string | null;
  isPinned: (sessionKey: string) => boolean;
  togglePin: (sessionKey: string) => void;
  reconcileSessionRows: (rows: ChatSession[]) => void;
  reconcileSessionRowSequence: (rowSnapshots: ChatSession[][]) => void;
  reconcileSessionTransitions: (transitions: SessionAttentionTransition[]) => void;
  setVisibleSession: (sessionKey: string | null) => void;
  markRead: (sessionKey: string) => void;
  removeSession: (sessionKey: string) => void;
};

type PersistedSessionAttentionState = Pick<SessionAttentionState, 'bySessionKey' | 'pinnedKeys'>;

function reconcileRows(
  bySessionKey: Record<string, SessionAttention>,
  rows: ChatSession[],
  visibleSessionKey: string | null,
): Record<string, SessionAttention> {
  let next = bySessionKey;

  for (const row of rows) {
    if (parseCronSessionKey(row.key)?.runSessionId) continue;

    const projection = projectSessionRunState(row);
    const previous = next[row.key];
    let attention: SessionAttention | undefined;

    if (projection === 'busy' && !previous?.observedBusy) {
      attention = { observedBusy: true, unread: previous?.unread ?? false };
    } else if (projection === 'idle' && previous?.observedBusy) {
      attention = { observedBusy: false, unread: row.key !== visibleSessionKey };
    }

    if (attention) {
      next = { ...next, [row.key]: attention };
    }
  }

  return next;
}

function applyAttentionTransitions(
  bySessionKey: Record<string, SessionAttention>,
  transitions: SessionAttentionTransition[],
  visibleSessionKey: string | null,
): Record<string, SessionAttention> {
  let next = bySessionKey;
  for (const transition of transitions) {
    if (transition.type === 'rows') {
      next = reconcileRows(next, transition.rows, visibleSessionKey);
    } else if (transition.sessionKey in next) {
      next = { ...next };
      delete next[transition.sessionKey];
    }
  }
  return next;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizePersistedState(value: unknown): PersistedSessionAttentionState {
  if (!isRecord(value) || !isRecord(value.bySessionKey)) return { bySessionKey: {}, pinnedKeys: [] };

  const entries = Object.entries(value.bySessionKey);
  if (entries.some(([, attention]) => (
    !isRecord(attention)
    || typeof attention.observedBusy !== 'boolean'
    || typeof attention.unread !== 'boolean'
  ))) {
    return { bySessionKey: {}, pinnedKeys: [] };
  }

  const pinnedKeys = Array.isArray(value.pinnedKeys)
    ? (value.pinnedKeys as unknown[]).filter((k): k is string => typeof k === 'string')
    : [];

  return {
    bySessionKey: Object.fromEntries(entries.map(([sessionKey, attention]) => [
      sessionKey,
      {
        observedBusy: (attention as Record<string, unknown>).observedBusy as boolean,
        unread: (attention as Record<string, unknown>).unread as boolean,
      },
    ])),
    pinnedKeys,
  };
}

export const useSessionAttentionStore: UseBoundStore<StoreApi<SessionAttentionState>> = create<SessionAttentionState>()(
  persist<SessionAttentionState, [], [], PersistedSessionAttentionState>(
    (set) => ({
      bySessionKey: {},
      pinnedKeys: [],
      visibleSessionKey: null,

      isPinned: (sessionKey) => {
        const state = useSessionAttentionStore.getState();
        return state.pinnedKeys.includes(sessionKey);
      },

      togglePin: (sessionKey) => set((state) => {
        const isCurrentlyPinned = state.pinnedKeys.includes(sessionKey);
        return {
          pinnedKeys: isCurrentlyPinned
            ? state.pinnedKeys.filter((k) => k !== sessionKey)
            : [...state.pinnedKeys, sessionKey],
        };
      }),

      reconcileSessionRows: (rows) => set((state) => {
        const bySessionKey = reconcileRows(state.bySessionKey, rows, state.visibleSessionKey);
        return bySessionKey === state.bySessionKey ? state : { bySessionKey };
      }),

      reconcileSessionRowSequence: (rowSnapshots) => set((state) => {
        const bySessionKey = applyAttentionTransitions(
          state.bySessionKey,
          rowSnapshots.map((rows) => ({ type: 'rows', rows })),
          state.visibleSessionKey,
        );
        return bySessionKey === state.bySessionKey ? state : { bySessionKey };
      }),

      reconcileSessionTransitions: (transitions) => set((state) => {
        const bySessionKey = applyAttentionTransitions(
          state.bySessionKey,
          transitions,
          state.visibleSessionKey,
        );
        return bySessionKey === state.bySessionKey ? state : { bySessionKey };
      }),

      setVisibleSession: (sessionKey) => set((state) => {
        if (sessionKey === null) {
          return state.visibleSessionKey === null ? state : { visibleSessionKey: null };
        }

        const attention = state.bySessionKey[sessionKey];
        if (!attention?.unread) return { visibleSessionKey: sessionKey };

        return {
          visibleSessionKey: sessionKey,
          bySessionKey: {
            ...state.bySessionKey,
            [sessionKey]: { ...attention, unread: false },
          },
        };
      }),

      markRead: (sessionKey) => set((state) => {
        const attention = state.bySessionKey[sessionKey];
        if (!attention?.unread) return state;
        return {
          bySessionKey: {
            ...state.bySessionKey,
            [sessionKey]: { ...attention, unread: false },
          },
        };
      }),

      removeSession: (sessionKey) => set((state) => {
        if (!(sessionKey in state.bySessionKey)) return state;
        return {
          bySessionKey: Object.fromEntries(
            Object.entries(state.bySessionKey).filter(([key]) => key !== sessionKey),
          ),
        };
      }),
    }),
    {
      name: 'openclaw-session-attention',
      version: 1,
      partialize: (state) => ({ bySessionKey: state.bySessionKey, pinnedKeys: state.pinnedKeys }),
      migrate: (persistedState) => sanitizePersistedState(persistedState),
      merge: (persistedState, currentState) => ({
        ...currentState,
        ...sanitizePersistedState(persistedState),
      }),
    },
  ),
);

/* 后端同步防抖定时器 */
let syncTimer: ReturnType<typeof setTimeout> | null = null;

/* 订阅状态变化，防抖同步到后端 */
useSessionAttentionStore.subscribe(() => {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    const { bySessionKey, pinnedKeys } = useSessionAttentionStore.getState();
    hostApi.sessions.updateSettings({
      action: 'set',
      sessionState: bySessionKey,
      pinnedKeys,
    }).catch(() => {
      // 静默失败，后端持久化为尽力而为
    });
  }, 2000);
});

/** 最近活跃判定：5 分钟内视为活跃 */
export function isRecentlyActive(timestamp: number | undefined | null): boolean {
  if (timestamp == null) return false;
  const now = Date.now();
  return now - timestamp < 5 * 60 * 1000;
}