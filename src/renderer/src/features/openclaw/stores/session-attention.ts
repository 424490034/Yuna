/**
 * Session Attention Store
 * 管理会话专注度状态：固定会话（pin）和最近活跃标记
 * 使用 zustand + persist 持久化固定状态到 localStorage
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** 会话专注度状态接口 */
interface SessionAttentionState {
  /** 固定会话映射表，key 为会话 key，value 为是否固定 */
  pinnedSessions: Record<string, boolean>;
  /** 切换会话固定状态 */
  togglePin: (sessionKey: string) => void;
  /** 检查会话是否已固定 */
  isPinned: (sessionKey: string) => boolean;
}

/**
 * 会话专注度 store
 * 持久化到 localStorage，key 为 openclaw-session-attention
 */
export const useSessionAttentionStore = create<SessionAttentionState>()(
  persist(
    (set, get) => ({
      pinnedSessions: {},
      togglePin: (sessionKey) =>
        set((state) => ({
          pinnedSessions: {
            ...state.pinnedSessions,
            [sessionKey]: !state.pinnedSessions[sessionKey],
          },
        })),
      isPinned: (sessionKey) => !!get().pinnedSessions[sessionKey],
    }),
    { name: 'openclaw-session-attention' },
  ),
);

/** 最近活跃判定阈值：5 分钟 */
const RECENT_INTERACTION_MS = 5 * 60 * 1000;

/**
 * 判断会话是否在最近 5 分钟内有交互
 * @param lastInteractedAt - 最后交互时间戳（毫秒），来自 chat store 的 sessionLastActivity
 * @returns 是否在最近活跃窗口内
 */
export function isRecentlyActive(lastInteractedAt: number | undefined): boolean {
  if (lastInteractedAt === undefined || lastInteractedAt === null) return false;
  return Date.now() - lastInteractedAt < RECENT_INTERACTION_MS;
}