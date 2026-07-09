/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * @提及与通知 Store
 * Zustand状态管理，含提及选择器、提及事件、强制响应等待状态等
 * 参照Botgroup.chat和AutoGen的SelectorGroupChat设计
 */
import { create } from 'zustand';
import type {
  MentionTag,
  MentionEvent,
  PendingForceResponse,
} from '../types/mention';

/* 提及Store状态 */
interface MentionState {
  /* 选择器是否可见 */
  isPickerVisible: boolean;
  /* 当前过滤文本 */
  pickerFilterText: string;
  /* 选择器触发位置（光标位置） */
  pickerTriggerPosition: number;
  /* 当前输入框中的提及标签列表 */
  activeMentionTags: MentionTag[];
  /* 提及事件列表 */
  mentionEvents: MentionEvent[];
  /* 未读提及数量（按房间分组） */
  unreadMentionCount: Record<string, number>;
  /* 正在等待响应的提及（roleId -> 请求信息） */
  pendingForceResponses: Record<string, PendingForceResponse>;

  /* 显示提及选择器 */
  showPicker: (triggerPosition: number) => void;
  /* 隐藏提及选择器 */
  hidePicker: () => void;
  /* 更新过滤文本 */
  updateFilterText: (text: string) => void;
  /* 选择角色，插入提及标签 */
  selectMention: (roleId: string, roleName: string, avatar: string) => void;
  /* 移除提及标签 */
  removeMentionTag: (tagId: string) => void;
  /* 清空所有活跃标签（发送后调用） */
  clearActiveMentionTags: () => void;
  /* 设置提及事件列表 */
  setMentionEvents: (events: MentionEvent[]) => void;
  /* 添加提及事件 */
  addMentionEvent: (event: MentionEvent) => void;
  /* 标记提及已读 */
  markMentionRead: (eventId: string) => void;
  /* 标记房间所有提及已读 */
  markRoomMentionsRead: (roomId: string) => void;
  /* 设置未读提及计数 */
  setUnreadMentionCount: (counts: Record<string, number>) => void;
  /* 添加强制响应等待 */
  addPendingForceResponse: (roleId: string, requestId: string) => void;
  /* 完成强制响应 */
  completeForceResponse: (roleId: string) => void;
  /* 标记强制响应超时 */
  timeoutForceResponse: (roleId: string) => void;
  /* 清理过期的强制响应记录 */
  cleanupExpiredResponses: () => void;
}

/* 强制响应超时时间(ms) */
const FORCE_RESPONSE_TIMEOUT_MS = 60_000;

/* 提及Store */
export const useMentionStore = create<MentionState>((set, get) => ({
  isPickerVisible: false,
  pickerFilterText: '',
  pickerTriggerPosition: 0,
  activeMentionTags: [],
  mentionEvents: [],
  unreadMentionCount: {},
  pendingForceResponses: {},

  showPicker: (triggerPosition) => set({
    isPickerVisible: true,
    pickerTriggerPosition: triggerPosition,
    pickerFilterText: '',
  }),

  hidePicker: () => set({
    isPickerVisible: false,
    pickerFilterText: '',
  }),

  updateFilterText: (text) => set({ pickerFilterText: text }),

  selectMention: (roleId, roleName, avatar) => {
    const { activeMentionTags, pickerTriggerPosition } = get();
    const tag: MentionTag = {
      id: `tag_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      roleId,
      roleName,
      avatar,
      startIndex: pickerTriggerPosition,
      endIndex: pickerTriggerPosition + roleName.length + 1,
    };
    set({
      activeMentionTags: [...activeMentionTags, tag],
      isPickerVisible: false,
      pickerFilterText: '',
    });
  },

  removeMentionTag: (tagId) => set((state) => ({
    activeMentionTags: state.activeMentionTags.filter((t) => t.id !== tagId),
  })),

  clearActiveMentionTags: () => set({ activeMentionTags: [] }),

  setMentionEvents: (events) => set({ mentionEvents: events }),

  addMentionEvent: (event) => set((state) => {
    const events = [event, ...state.mentionEvents].slice(0, 200);
    const newCounts = { ...state.unreadMentionCount };
    newCounts[event.roomId] = (newCounts[event.roomId] ?? 0) + 1;
    return { mentionEvents: events, unreadMentionCount: newCounts };
  }),

  markMentionRead: (eventId) => set((state) => ({
    mentionEvents: state.mentionEvents.map((e) =>
      e.id === eventId ? { ...e, isRead: true } : e,
    ),
  })),

  markRoomMentionsRead: (roomId) => set((state) => {
    const newCounts = { ...state.unreadMentionCount };
    newCounts[roomId] = 0;
    return {
      mentionEvents: state.mentionEvents.map((e) =>
        e.roomId === roomId ? { ...e, isRead: true } : e,
      ),
      unreadMentionCount: newCounts,
    };
  }),

  setUnreadMentionCount: (counts) => set({ unreadMentionCount: counts }),

  addPendingForceResponse: (roleId, requestId) => set((state) => ({
    pendingForceResponses: {
      ...state.pendingForceResponses,
      [roleId]: { requestId, startedAt: Date.now(), isTimedOut: false },
    },
  })),

  completeForceResponse: (roleId) => set((state) => {
    const { [roleId]: _, ...rest } = state.pendingForceResponses;
    return { pendingForceResponses: rest };
  }),

  timeoutForceResponse: (roleId) => set((state) => ({
    pendingForceResponses: {
      ...state.pendingForceResponses,
      [roleId]: {
        ...state.pendingForceResponses[roleId],
        isTimedOut: true,
      },
    },
  })),

  cleanupExpiredResponses: () => set((state) => {
    const now = Date.now();
    const cleaned: Record<string, PendingForceResponse> = {};
    for (const [roleId, pending] of Object.entries(state.pendingForceResponses)) {
      if (now - pending.startedAt < FORCE_RESPONSE_TIMEOUT_MS * 2) {
        cleaned[roleId] = pending;
      }
    }
    return { pendingForceResponses: cleaned };
  }),
}));
