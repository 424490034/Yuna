/**
 * 群聊房间类型定义
 * 包含房间实体、配置、请求参数、响应类型等
 * RoomMember 和 MemberRoleType 从 member.ts 导入
 */

/* 从成员类型模块导入 */
export type { RoomMember, MemberRoleType } from './member';
export type { MemberStatusInfo, MemberOnlineStatus } from './member';

/* 本地导入 RoomMember 用于 GroupRoom 接口 */
import type { RoomMember as RoomMemberType } from './member';

/* 群聊房间状态（含暂停状态，参照agents-uni/chat的ChatEngine暂停机制） */
export type RoomStatus = 'active' | 'paused' | 'archived';

/* 房间状态常量 */
export const RoomStatusMap = {
  /* 活跃状态 */
  Active: 'active' as RoomStatus,
  /* 暂停状态 */
  Paused: 'paused' as RoomStatus,
  /* 归档状态 */
  Archived: 'archived' as RoomStatus,
};

/* 房间配置 */
export interface RoomConfig {
  /* 最大成员数 */
  maxMembers: number;
  /* 自动邀请Agent */
  autoInviteAgent: boolean;
  /* 消息保留天数 */
  messageRetentionDays: number;
  /* 系统提示词 */
  systemPrompt: string | null;
}

/* 群聊房间实体 */
export interface GroupRoom {
  /* 房间唯一ID */
  id: string;
  /* 房间名称 */
  name: string;
  /* 房间描述 */
  description: string;
  /* 房间状态 */
  status: RoomStatus;
  /* 关联公司ID */
  companyId: string | null;
  /* 成员列表 */
  members: RoomMemberType[];
  /* 房间配置 */
  config: RoomConfig;
  /* 创建时间 */
  createdAt: number;
  /* 更新时间 */
  updatedAt: number;
  /* 创建者 */
  createdBy: string;
  /* 最后活跃时间 */
  lastActiveAt: number;
  /* 未读消息数 */
  unreadCount: number;
}

/* 可更新的房间字段 */
export type RoomUpdatableFields = {
  /* 房间名称 */
  name?: string;
  /* 房间描述 */
  description?: string;
  /* 房间状态 */
  status?: RoomStatus;
  /* 房间配置（支持部分更新） */
  config?: Partial<RoomConfig>;
};

/* 至少包含一个字段的类型约束 */
export type AtLeastOne<T> = { [K in keyof T]: Pick<T, K> }[keyof T];

/* 创建房间请求参数 */
export interface CreateRoomParams {
  /* 房间名称 */
  name: string;
  /* 房间描述 */
  description: string;
  /* 关联公司ID */
  companyId: string | null;
  /* 房间配置 */
  config: Partial<RoomConfig>;
}

/* 更新房间请求参数 */
export interface UpdateRoomParams {
  /* 房间ID */
  roomId: string;
  /* 更新字段 */
  updates: AtLeastOne<RoomUpdatableFields>;
}

/* 房间列表查询参数 */
export interface RoomListParams {
  /* 页码 */
  page: string | number;
  /* 每页数量 */
  pageSize: string | number;
  /* 状态过滤 */
  status: RoomStatus | null;
  /* 搜索关键词 */
  keyword: string | null;
}

/* 房间列表响应 */
export interface RoomListResponse {
  /* 房间列表 */
  rooms: GroupRoom[];
  /* 总数 */
  total: number;
}

/* 房间错误码 */
export enum RoomErrorCode {
  /* 房间名称必填 */
  RoomNameRequired = 'ROOM_NAME_REQUIRED',
  /* 房间名称过长 */
  RoomNameTooLong = 'ROOM_NAME_TOO_LONG',
  /* 房间数量超限 */
  RoomLimitExceeded = 'ROOM_LIMIT_EXCEEDED',
  /* 公司不存在 */
  CompanyNotFound = 'COMPANY_NOT_FOUND',
  /* 创建失败 */
  CreateFailed = 'CREATE_FAILED',
  /* 房间不存在 */
  RoomNotFound = 'ROOM_NOT_FOUND',
  /* 更新失败 */
  UpdateFailed = 'UPDATE_FAILED',
  /* 删除失败 */
  DeleteFailed = 'DELETE_FAILED',
  /* 列表加载失败 */
  ListLoadFailed = 'LIST_LOAD_FAILED',
}

/* 房间API错误信息（统一对象格式） */
export interface RoomApiError {
  /* 错误码 */
  code: string;
  /* 错误描述 */
  message: string;
}

/* 房间API响应泛型 */
export interface RoomApiResponse<T> {
  /* 是否成功 */
  success: boolean;
  /* 响应数据 */
  data: T | null;
  /* 错误信息 */
  error: RoomApiError | null;
}
