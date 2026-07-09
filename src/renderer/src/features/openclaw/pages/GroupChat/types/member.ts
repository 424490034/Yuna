/**
 * 群聊成员类型定义
 * 包含成员实体、状态、操作类型、请求参数、响应类型等
 * 以 F09 设计文档为准，F01 中的 RoomMember 引用此文件
 */

/* 成员角色类型 */
export type MemberRoleType =
  | 'architect'
  | 'product_manager'
  | 'developer'
  | 'designer'
  | 'tester'
  | 'user';

/* 成员在线状态枚举（已注册/未注册语义，非在线/离线） */
export type MemberOnlineStatus = 'registered' | 'unregistered' | 'busy' | 'away';

/* 成员状态变更原因 */
export type StatusChangeReason =
  | 'heartbeat'
  | 'manual'
  | 'task_start'
  | 'task_complete'
  | 'connection_lost'
  | 'idle_timeout';

/* 成员状态记录 */
export interface MemberStatusInfo {
  /* 角色ID */
  roleId: string;
  /* 在线状态 */
  onlineStatus: MemberOnlineStatus;
  /* 状态变更时间戳(ms) */
  lastStatusChangeAt: number;
  /* 最后活跃时间(ms) */
  lastActiveAt: number;
  /* 状态自定义消息 */
  statusMessage: string | null;
  /* 变更原因 */
  changeReason: StatusChangeReason;
}

/* 房间成员（F09 定义，F01 引用） */
export interface RoomMember {
  /* 成员唯一ID（等于roleId） */
  id: string;
  /* 角色ID */
  roleId: string;
  /* 角色显示名称 */
  displayName: string;
  /* 角色头像emoji */
  avatar: string;
  /* 角色类型 */
  roleType: MemberRoleType;
  /* 绑定的Agent ID */
  agentId: string | null;
  /* 是否为用户（非Agent） */
  isUser: boolean;
  /* 加入房间时间 */
  joinedAt: number;
  /* 成员状态 */
  status: MemberStatusInfo;
  /* 能力标签列表 */
  capabilityTags: string[];
  /* 职责描述 */
  responsibility: string;
  /* 角色颜色标识 */
  colorCode: string;
  /* 是否为房间管理员 */
  isAdmin: boolean;
  /* 是否被禁言 */
  isMuted: boolean;
}

/* 成员列表查询参数 */
export interface MemberListParams {
  /* 房间ID */
  roomId: string;
}

/* 成员列表查询结果 */
export interface MemberListResult {
  /* 成员列表 */
  members: RoomMember[];
  /* 已注册成员数量 */
  onlineCount: number;
  /* 总成员数量 */
  totalCount: number;
}

/* 添加成员请求参数 */
export interface MemberAddParams {
  /* 房间ID */
  roomId: string;
  /* 角色ID */
  roleId: string;
  /* 绑定的Agent ID */
  agentId: string | null;
}

/* 移除成员请求参数 */
export interface MemberRemoveParams {
  /* 房间ID */
  roomId: string;
  /* 角色ID */
  roleId: string;
}

/* 变更角色请求参数 */
export interface MemberChangeRoleParams {
  /* 房间ID */
  roomId: string;
  /* 角色ID */
  roleId: string;
  /* 新角色类型 */
  newRoleType: MemberRoleType;
}

/* 设置管理员请求参数 */
export interface MemberSetAdminParams {
  /* 房间ID */
  roomId: string;
  /* 角色ID */
  roleId: string;
  /* 是否设为管理员 */
  isAdmin: boolean;
}

/* 更新成员配置请求参数 */
export interface MemberUpdateConfigParams {
  /* 房间ID */
  roomId: string;
  /* 角色ID */
  roleId: string;
  /* 更新配置 */
  config: {
    /* 能力标签 */
    capabilityTags?: string[];
    /* 职责描述 */
    responsibility?: string;
  };
}

/* 成员状态查询参数 */
export interface MemberStatusesParams {
  /* 房间ID */
  roomId: string;
}

/* 成员状态查询结果 */
export interface MemberStatusesResult {
  /* 成员状态列表 */
  statuses: MemberStatusInfo[];
  /* 已注册成员数量 */
  onlineCount: number;
}

/* 禁言操作请求参数 */
export interface MemberMuteParams {
  /* 房间ID */
  roomId: string;
  /* 角色ID */
  roleId: string;
  /* 是否禁言 */
  isMuted: boolean;
}

/* 成员操作结果 */
export interface MemberActionResult {
  /* 是否成功 */
  success: boolean;
  /* 错误消息 */
  errorMessage: string | null;
  /* 更新后的成员数据 */
  updatedMember: RoomMember | null;
}

/* 成员错误码 */
export enum MemberErrorCode {
  /* 房间不存在 */
  RoomNotFound = 'MEMBER_ROOM_NOT_FOUND',
  /* 角色不存在 */
  RoleNotFound = 'MEMBER_ROLE_NOT_FOUND',
  /* 成员已存在 */
  AlreadyExists = 'MEMBER_ALREADY_EXISTS',
  /* Agent不存在 */
  AgentNotFound = 'MEMBER_AGENT_NOT_FOUND',
  /* 成员不在房间 */
  NotInRoom = 'MEMBER_NOT_IN_ROOM',
  /* 无效角色类型 */
  InvalidRoleType = 'MEMBER_INVALID_ROLE_TYPE',
  /* 添加失败 */
  AddFailed = 'MEMBER_ADD_FAILED',
  /* 移除失败 */
  RemoveFailed = 'MEMBER_REMOVE_FAILED',
  /* 角色变更失败 */
  ChangeRoleFailed = 'MEMBER_CHANGE_ROLE_FAILED',
  /* 设置管理员失败 */
  SetAdminFailed = 'MEMBER_SET_ADMIN_FAILED',
  /* 配置更新失败 */
  UpdateConfigFailed = 'MEMBER_UPDATE_CONFIG_FAILED',
  /* 状态加载失败 */
  StatusLoadFailed = 'MEMBER_STATUS_LOAD_FAILED',
  /* 禁言失败 */
  MuteFailed = 'MEMBER_MUTE_FAILED',
  /* 全部禁言警告 */
  AllMutedWarning = 'MEMBER_ALL_MUTED_WARNING',
  /* 参数校验失败 */
  ValidationFailed = 'VALIDATION_FAILED',
}

/* 角色类型配置 */
export interface RoleTypeConfig {
  /* 显示标签 */
  label: string;
  /* 图标emoji */
  icon: string;
  /* 颜色代码 */
  color: string;
  /* 排序权重 */
  sortOrder: number;
}

/* 角色类型配置映射常量 */
export const ROLE_TYPE_CONFIG: Record<MemberRoleType, RoleTypeConfig> = {
  architect: { label: '架构师', icon: '🏗️', color: '#6366F1', sortOrder: 0 },
  product_manager: { label: '产品经理', icon: '📋', color: '#F59E0B', sortOrder: 1 },
  developer: { label: '开发者', icon: '💻', color: '#10B981', sortOrder: 2 },
  designer: { label: '设计师', icon: '🎨', color: '#EC4899', sortOrder: 3 },
  tester: { label: '测试员', icon: '🧪', color: '#8B5CF6', sortOrder: 4 },
  user: { label: '用户', icon: '👤', color: '#6B7280', sortOrder: 5 },
};

/* 注册状态配置 */
export interface OnlineStatusConfig {
  /* 显示标签 */
  label: string;
  /* 颜色 */
  color: string;
  /* 圆点颜色 */
  dotColor: string;
}

/* 注册状态配置映射常量 */
export const ONLINE_STATUS_CONFIG: Record<MemberOnlineStatus, OnlineStatusConfig> = {
  registered: { label: '已注册', color: '#10B981', dotColor: '#34D399' },
  unregistered: { label: '未注册', color: '#9CA3AF', dotColor: '#D1D5DB' },
  busy: { label: '忙碌', color: '#F59E0B', dotColor: '#FBBF24' },
  away: { label: '离开', color: '#6B7280', dotColor: '#9CA3AF' },
};

/* 成员API响应泛型 */
export interface MemberApiResponse<T> {
  /* 是否成功 */
  success: boolean;
  /* 响应数据 */
  data: T | null;
  /* 错误信息（统一对象格式） */
  error: { code: string; message: string } | null;
}
