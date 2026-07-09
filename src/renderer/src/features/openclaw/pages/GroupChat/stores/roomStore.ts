/**
 * 群聊房间状态管理 Store
 * 仅管理状态（loading, error, data），不直接发请求
 * 所有 API 请求通过 useRequest hooks 在组件层发起
 * 组件调用 hook 获取数据后，通过 store 的 setter 更新状态
 */
import { create } from 'zustand';
import type { GroupRoom, RoomStatus } from '../types/room';
import { getRoomTopicManager } from '../utils/roomTopicManager';

/* 房间分页信息 */
interface RoomPagination {
  /* 当前页码 */
  current: number;
  /* 每页数量 */
  pageSize: number;
  /* 总数 */
  total: number;
}

/* 房间Store状态接口 */
interface RoomState {
  /* 房间列表 */
  rooms: GroupRoom[];
  /* 当前活跃房间ID */
  activeRoomId: string | null;
  /* 列表加载状态 */
  loading: boolean;
  /* 详情加载状态 */
  detailLoading: boolean;
  /* 错误信息 */
  error: string | null;
  /* 分页信息 */
  pagination: RoomPagination;
  /* 搜索关键词 */
  searchKeyword: string;
  /* 状态过滤 */
  statusFilter: RoomStatus | null;

  /* 设置房间列表 */
  setRooms: (rooms: GroupRoom[]) => void;
  /* 设置活跃房间 */
  setActiveRoomId: (roomId: string | null) => void;
  /* 设置加载状态 */
  setLoading: (loading: boolean) => void;
  /* 设置详情加载状态 */
  setDetailLoading: (detailLoading: boolean) => void;
  /* 设置错误信息 */
  setError: (error: string | null) => void;
  /* 设置分页信息 */
  setPagination: (pagination: Partial<RoomPagination>) => void;
  /* 设置搜索关键词 */
  setSearchKeyword: (keyword: string) => void;
  /* 设置状态过滤 */
  setStatusFilter: (status: RoomStatus | null) => void;
  /* 添加房间到列表头部 */
  addRoom: (room: GroupRoom) => void;
  /* 更新列表中的房间 */
  updateRoomInList: (roomId: string, updates: Partial<GroupRoom>) => void;
  /* 从列表中移除房间 */
  removeRoom: (roomId: string) => void;
  /* 清除错误信息 */
  clearError: () => void;
}

/* 房间Store */
export const useRoomStore = create<RoomState>((set) => ({
  rooms: [],
  activeRoomId: null,
  loading: false,
  detailLoading: false,
  error: null,
  pagination: { current: 1, pageSize: 20, total: 0 },
  searchKeyword: '',
  statusFilter: null,

  /* 设置房间列表 */
  setRooms: (rooms) => set({ rooms }),

  /* 设置活跃房间 */
  setActiveRoomId: (roomId) => set({ activeRoomId: roomId }),

  /* 设置加载状态 */
  setLoading: (loading) => set({ loading }),

  /* 设置详情加载状态 */
  setDetailLoading: (detailLoading) => set({ detailLoading }),

  /* 设置错误信息 */
  setError: (error) => set({ error }),

  /* 设置分页信息（支持部分更新） */
  setPagination: (pagination) =>
    set((state) => ({ pagination: { ...state.pagination, ...pagination } })),

  /* 设置搜索关键词 */
  setSearchKeyword: (keyword) => set({ searchKeyword: keyword }),

  /* 设置状态过滤 */
  setStatusFilter: (status) => set({ statusFilter: status }),

  /* 添加房间到列表头部 */
  addRoom: (room) => set((state) => ({ rooms: [room, ...state.rooms] })),

  /* 更新列表中的房间 */
  updateRoomInList: (roomId, updates) =>
    set((state) => ({
      rooms: state.rooms.map((r) =>
        r.id === roomId ? { ...r, ...updates } : r,
      ),
    })),

  /* 从列表中移除房间（同时清除活跃房间引用与房间主题运行态） */
  removeRoom: (roomId) => {
    getRoomTopicManager().clearTopic(roomId);
    set((state) => ({
      rooms: state.rooms.filter((r) => r.id !== roomId),
      activeRoomId: state.activeRoomId === roomId ? null : state.activeRoomId,
    }));
  },

  /* 清除错误信息 */
  clearError: () => set({ error: null }),
}));
