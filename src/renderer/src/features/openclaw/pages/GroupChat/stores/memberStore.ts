/**
 * 群聊成员 Store
 * 管理成员列表、状态追踪、搜索过滤等状态
 * 使用 Zustand 实现
 */
import { create } from 'zustand';
import type {
  RoomMember,
  MemberOnlineStatus,
  MemberRoleType,
} from '../types/member';

/* 成员Store状态接口 */
interface MemberState {
  /* 成员列表 */
  members: RoomMember[];
  /* 已注册成员数 */
  onlineCount: number;
  /* 总成员数 */
  totalCount: number;
  /* 加载状态 */
  loading: boolean;
  /* 错误信息 */
  error: string | null;
  /* 搜索过滤文本 */
  searchFilter: string;
  /* 是否显示添加成员对话框 */
  isAddMemberDialogVisible: boolean;
  /* 是否显示角色变更对话框 */
  isRoleChangeDialogVisible: boolean;
  /* 当前操作的目标角色ID */
  operatingRoleId: string | null;
  /* 展开的成员ID */
  expandedMemberId: string | null;

  /* 设置成员列表 */
  setMembers: (members: RoomMember[]) => void;
  /* 设置已注册成员数 */
  setOnlineCount: (count: number) => void;
  /* 设置总成员数 */
  setTotalCount: (count: number) => void;
  /* 设置加载状态 */
  setLoading: (loading: boolean) => void;
  /* 设置错误信息 */
  setError: (error: string | null) => void;
  /* 设置搜索过滤 */
  setSearchFilter: (text: string) => void;
  /* 显示添加成员对话框 */
  showAddMemberDialog: () => void;
  /* 隐藏添加成员对话框 */
  hideAddMemberDialog: () => void;
  /* 显示角色变更对话框 */
  showRoleChangeDialog: (roleId: string) => void;
  /* 隐藏角色变更对话框 */
  hideRoleChangeDialog: () => void;
  /* 设置展开的成员ID */
  setExpandedMemberId: (roleId: string | null) => void;
  /* 添加成员到列表 */
  addMember: (member: RoomMember) => void;
  /* 从列表中移除成员 */
  removeMember: (roleId: string) => void;
  /* 更新列表中的成员 */
  updateMemberInList: (roleId: string, updates: Partial<RoomMember>) => void;
  /* 清除成员数据 */
  clearMembers: () => void;
  /* 清除错误 */
  clearError: () => void;
  /* 批量设置成员列表结果，减少多次set导致的重渲染 */
  batchSetMemberListResult: (data: { members: RoomMember[]; onlineCount: number; totalCount: number }) => void;
  /* 批量更新成员在线状态 */
  batchUpdateMemberStatuses: (statuses: Array<{ roleId: string; status: Partial<RoomMember> }>, onlineCount: number) => void;
}

/* 成员Store */
export const useMemberStore = create<MemberState>((set) => ({
  members: [],
  onlineCount: 0,
  totalCount: 0,
  loading: false,
  error: null,
  searchFilter: '',
  isAddMemberDialogVisible: false,
  isRoleChangeDialogVisible: false,
  operatingRoleId: null,
  expandedMemberId: null,

  setMembers: (members) => set({ members }),
  setOnlineCount: (count) => set({ onlineCount: count }),
  setTotalCount: (count) => set({ totalCount: count }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),
  setSearchFilter: (text) => set({ searchFilter: text }),
  showAddMemberDialog: () => set({ isAddMemberDialogVisible: true }),
  hideAddMemberDialog: () => set({ isAddMemberDialogVisible: false }),
  showRoleChangeDialog: (roleId) => set({ isRoleChangeDialogVisible: true, operatingRoleId: roleId }),
  hideRoleChangeDialog: () => set({ isRoleChangeDialogVisible: false, operatingRoleId: null }),
  setExpandedMemberId: (roleId) => set({ expandedMemberId: roleId }),
  addMember: (member) => set((state) => ({
    members: [...state.members, member],
    totalCount: state.totalCount + 1,
  })),
  removeMember: (roleId) => set((state) => ({
    members: state.members.filter((m) => m.roleId !== roleId),
    totalCount: state.totalCount - 1,
  })),
  updateMemberInList: (roleId, updates) => set((state) => ({
    members: state.members.map((m) =>
      m.roleId === roleId ? { ...m, ...updates } : m,
    ),
  })),
  /* 清除成员数据 */
  clearMembers: () => set({
    members: [],
    onlineCount: 0,
    totalCount: 0,
    searchFilter: '',
    expandedMemberId: null,
  }),
  /* 清除错误 */
  clearError: () => set({ error: null }),
  /* 批量设置成员列表结果，减少多次set导致的重渲染 */
  batchSetMemberListResult: (data: { members: RoomMember[]; onlineCount: number; totalCount: number }) =>
    set({ members: data.members, onlineCount: data.onlineCount, totalCount: data.totalCount, loading: false, error: null }),
  /* 批量更新成员在线状态 */
  batchUpdateMemberStatuses: (statuses: Array<{ roleId: string; status: Partial<RoomMember> }>, onlineCount: number) =>
    set((state) => ({
      members: state.members.map((m) => {
        const statusUpdate = statuses.find((s) => s.roleId === m.roleId);
        return statusUpdate ? { ...m, ...statusUpdate.status } : m;
      }),
      onlineCount,
    })),
}));

/* 获取过滤后的成员列表 */
export const selectFilteredMembers = (state: MemberState): RoomMember[] => {
  const { members, searchFilter } = state;
  if (!searchFilter) return members;
  const lower = searchFilter.toLowerCase();
  return members.filter(
    (m) =>
      m.displayName.toLowerCase().includes(lower) ||
      m.roleType.toLowerCase().includes(lower) ||
      m.capabilityTags.some((t) => t.toLowerCase().includes(lower)),
  );
};

/* 获取按状态分组的成员列表 */
export const selectMembersGroupByStatus = (state: MemberState): Record<MemberOnlineStatus, RoomMember[]> => {
  const filtered = selectFilteredMembers(state);
  const grouped: Record<MemberOnlineStatus, RoomMember[]> = {
    registered: [],
    unregistered: [],
    busy: [],
    away: [],
  };
  for (const m of filtered) {
    const status = m.status.onlineStatus;
    if (grouped[status]) {
      grouped[status].push(m);
    }
  }
  return grouped;
};

/* 角色排序权重 */
const ROLE_SORT_ORDER: Record<MemberRoleType, number> = {
  architect: 0,
  product_manager: 1,
  developer: 2,
  designer: 3,
  tester: 4,
  user: 5,
};

/* 获取按角色排序的成员列表 */
export const selectSortedMembers = (state: MemberState): RoomMember[] => {
  const filtered = selectFilteredMembers(state);
  return [...filtered].sort((a, b) => {
    const orderDiff = (ROLE_SORT_ORDER[a.roleType] ?? 99) - (ROLE_SORT_ORDER[b.roleType] ?? 99);
    if (orderDiff !== 0) return orderDiff;
    return a.joinedAt - b.joinedAt;
  });
};
