/**
 * @提及与通知类型定义
 * 参照Botgroup.chat的ChatInput和AutoGen的SelectorGroupChat设计
 * 包含提及标签、提及事件、提及高亮、强制响应、通知等类型
 */

/* 提及标签 - 输入框中的原子单元 */
export interface MentionTag {
  /* 唯一标识 */
  id: string;
  /* 角色ID */
  roleId: string;
  /* 角色显示名称 */
  roleName: string;
  /* 角色头像emoji */
  avatar: string;
  /* 标签在文本中的起始位置 */
  startIndex: number;
  /* 标签在文本中的结束位置 */
  endIndex: number;
}

/* 提及事件 - 记录一次@提及 */
export interface MentionEvent {
  /* 事件唯一ID */
  id: string;
  /* 消息ID */
  messageId: string;
  /* 提及者角色ID（空表示用户） */
  fromRoleId: string | null;
  /* 被提及的角色ID */
  toRoleId: string;
  /* 被提及的角色名称 */
  toRoleName: string;
  /* 房间ID */
  roomId: string;
  /* 事件时间戳(ms) */
  timestamp: number;
  /* 是否已读 */
  isRead: boolean;
}

/* 提及高亮片段类型 */
export type MentionHighlightType = 'text' | 'mention';

/* 提及高亮片段 - 消息渲染中的高亮段 */
export interface MentionHighlight {
  /* 片段类型：普通文本 or 提及高亮 */
  type: MentionHighlightType;
  /* 文本内容 */
  content: string;
  /* 如果是mention类型，对应的角色ID */
  roleId?: string;
  /* 如果是mention类型，对应的角色名称 */
  roleName?: string;
}

/* 提及解析结果 */
export interface MentionParseResult {
  /* 高亮片段列表 */
  highlights: MentionHighlight[];
  /* 被提及的角色ID集合（去重） */
  mentionedRoleIds: string[];
}

/* 提及通知 - 面向用户的通知条目 */
export interface MentionNotification {
  /* 通知唯一ID */
  id: string;
  /* 关联的提及事件ID */
  mentionEventId: string;
  /* 消息ID */
  messageId: string;
  /* 房间ID */
  roomId: string;
  /* 提及者名称 */
  fromName: string;
  /* 被提及的角色名称 */
  toRoleName: string;
  /* 消息摘要文本 */
  messagePreview: string;
  /* 时间戳(ms) */
  timestamp: number;
  /* 是否已读 */
  isRead: boolean;
}

/* 强制响应请求参数 */
export interface ForceResponseRequest {
  /* 目标Agent ID */
  agentId: string;
  /* 角色ID */
  roleId: string;
  /* 消息内容（含强制响应指令） */
  message: string;
  /* 消息ID */
  messageId: string;
  /* 房间ID */
  roomId: string;
  /* 会话Key */
  sessionKey: string;
  /* 上下文信息 */
  context: {
    /* 任务ID（如有关联任务） */
    taskId?: string;
    /* 前序消息摘要 */
    precedingSummary?: string;
  };
}

/* 强制响应结果 */
export interface ForceResponseResult {
  /* 是否成功 */
  success: boolean;
  /* 错误信息（统一对象格式） */
  error?: { code: string; message: string };
  /* 请求ID（用于追踪） */
  requestId?: string;
  /* 提及事件ID */
  eventId: string;
  /* 强制响应超时时间(ms) */
  timeoutMs: number;
  /* 最大重试次数 */
  maxRetries: number;
}

/* 提及事件查询参数 */
export interface MentionEventsParams {
  /* 房间ID */
  roomId: string;
  /* 返回数量限制（默认50，最大200） */
  limit?: number;
  /* 偏移量（分页用） */
  offset?: number;
  /* 是否仅未读 */
  onlyUnread?: boolean;
}

/* 提及事件列表响应 */
export interface MentionEventsResponse {
  /* 提及事件列表 */
  events: MentionEvent[];
  /* 总数 */
  total: number;
  /* 是否还有更多 */
  hasMore: boolean;
}

/* 标记已读请求参数 */
export interface MentionMarkReadParams {
  /* 要标记已读的事件ID列表 */
  eventIds: string[];
  /* 房间ID（用于标记房间全部已读时） */
  roomId?: string;
}

/* 标记已读结果 */
export interface MentionMarkReadResult {
  /* 是否成功 */
  success: boolean;
  /* 实际标记数量 */
  markedCount: number;
}

/* 未读提及计数请求参数 */
export interface MentionUnreadCountParams {
  /* 房间ID（不传则查询全局） */
  roomId?: string;
}

/* 未读提及计数结果 */
export interface MentionUnreadCountResult {
  /* 按房间分组的未读计数 */
  roomCounts: Record<string, number>;
  /* 全局未读总数 */
  totalUnread: number;
}

/* 提及API响应泛型 */
export interface MentionApiResponse<T> {
  /* 是否成功 */
  success: boolean;
  /* 响应数据 */
  data: T | null;
  /* 错误信息（统一对象格式） */
  error: { code: string; message: string } | null;
}

/* 强制响应等待状态 */
export interface PendingForceResponse {
  /* 请求ID */
  requestId: string;
  /* 发起时间 */
  startedAt: number;
  /* 是否超时 */
  isTimedOut: boolean;
}
