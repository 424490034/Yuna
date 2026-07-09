import { NodeIPCServerUrl } from '../../../consts/router';
import type { LogicFuncProps } from '../../index';
import { MentionModel } from '../../../store/groupChat/mentionModel';
import type { MentionEventSql } from '../../../store/groupChat/mentionModel';
import { RoomModel } from '../../../store/groupChat/roomModel';
import { RoleModel } from '../../../store/groupChat/roleModel';
import { injectToAgent } from './gatewayRpc';

/* 强制响应超时时间(ms) - 参照AutoGen SelectorGroupChat超时机制 */
const FORCE_RESPONSE_TIMEOUT_MS = 60_000;

/* 强制响应重试最大次数 */
const MAX_FORCE_RESPONSE_RETRIES = 2;

/* 将SQL行转换为前端MentionEvent格式 */
function sqlToEvent(row: MentionEventSql) {
  return {
    id: row.eventId,
    messageId: row.messageId,
    fromRoleId: row.fromRoleId,
    toRoleId: row.toRoleId,
    toRoleName: row.toRoleName,
    roomId: row.roomId,
    timestamp: row.timestamp,
    isRead: row.isRead === 1,
  };
}

/**
 * 构建强制响应注入消息
 * 参照AutoGen的SelectorGroupChat强制响应机制
 * @param roleName 被提及的角色名称
 * @param message 原始消息内容
 * @param context 上下文信息
 * @returns 注入消息文本
 */
function buildForceResponseMessage(
  roleName: string,
  message: string,
  context?: { taskId?: string; precedingSummary?: string },
): string {
  const parts: string[] = [
    `[强制响应指令] 你被@提及了，必须回复此消息。`,
    ``,
    `@${roleName} 请回复以下内容：`,
    message,
  ];
  if (context?.precedingSummary) {
    parts.push('', `[前序对话摘要] ${context.precedingSummary}`);
  }
  if (context?.taskId) {
    parts.push('', `[关联任务] ${context.taskId}`);
  }
  parts.push('', `注意：你被明确@提及，必须给出回应。请针对上述内容发表你的专业意见。`);
  return parts.join('\n');
}

/* 提及路由处理 */
export const groupChatMentionRoutes = {
  /* 触发强制响应（参照AutoGen SelectorGroupChat强制响应机制） */
  [NodeIPCServerUrl.OpenClawGroupChatMentionForceResponse]: async ({ requestBody }: LogicFuncProps<{
    agentId: string;
    roleId: string;
    message: string;
    messageId: string;
    roomId: string;
    sessionKey: string;
    context?: {
      taskId?: string;
      precedingSummary?: string;
    };
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.agentId || !data.roleId || !data.message) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 校验房间是否存在 */
    const room = await RoomModel.queryRoomById(data.roomId);
    if (!room) {
      return { success: false, data: null, error: { code: 'ROOM_NOT_FOUND', message: '房间不存在' } };
    }
    /* 校验角色是否存在 */
    const role = await RoleModel.queryRoleById(data.roleId);
    if (!role) {
      return { success: false, data: null, error: { code: 'MENTION_ROLE_NOT_FOUND', message: '提及角色不存在' } };
    }
    /* 记录提及事件 */
    const eventId = `mention_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await MentionModel.createEvent({
      eventId,
      messageId: data.messageId,
      fromRoleId: null,
      toRoleId: data.roleId,
      toRoleName: role.name,
      roomId: data.roomId,
      timestamp: Date.now(),
      isRead: 0,
    });
    /* 强制响应保障：通过chat.inject注入强制响应指令到Agent（参照AutoGen SelectorGroupChat） */
    const forceMessage = buildForceResponseMessage(role.name, data.message, data.context);
    try {
      await injectToAgent(
        data.agentId,
        forceMessage,
        'force_response',
      );
    } catch {
      /* 注入失败，返回包含error字段的ForceResponseResult */
      const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      return {
        success: true,
        data: {
          success: false,
          error: { code: 'INJECT_FAILED', message: '注入强制响应指令失败' },
          requestId,
          eventId,
          timeoutMs: FORCE_RESPONSE_TIMEOUT_MS,
          maxRetries: MAX_FORCE_RESPONSE_RETRIES,
        },
        error: null,
      };
    }
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return {
      success: true,
      data: {
        success: true,
        requestId,
        eventId,
        timeoutMs: FORCE_RESPONSE_TIMEOUT_MS,
        maxRetries: MAX_FORCE_RESPONSE_RETRIES,
      },
      error: null,
    };
  },

  /* 获取提及事件列表 */
  [NodeIPCServerUrl.OpenClawGroupChatMentionEvents]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    limit?: number;
    offset?: number;
    onlyUnread?: boolean;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const limit = Math.min(data.limit ?? 50, 200);
    const offset = data.offset ?? 0;
    const onlyUnread = data.onlyUnread ?? false;
    const result = await MentionModel.queryEvents(
      data.roomId,
      onlyUnread,
      limit,
      offset,
    );
    const events = result.list.map(sqlToEvent);
    return {
      success: true,
      data: {
        events,
        total: result.total,
        hasMore: offset + limit < result.total,
      },
      error: null,
    };
  },

  /* 标记提及已读 */
  [NodeIPCServerUrl.OpenClawGroupChatMentionMarkRead]: async ({ requestBody }: LogicFuncProps<{
    eventIds?: string[];
    roomId?: string;
  }, unknown>) => {
    const data = requestBody.body;
    let markedCount = 0;
    if (data.roomId && (!data.eventIds || data.eventIds.length === 0)) {
      /* 标记房间全部已读 */
      markedCount = await MentionModel.markRoomAllRead(data.roomId);
    } else if (data.eventIds && data.eventIds.length > 0) {
      /* 批量标记指定事件已读 */
      markedCount = await MentionModel.batchMarkRead(data.eventIds);
    } else {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    return {
      success: true,
      data: { success: true, markedCount },
      error: null,
    };
  },

  /* 获取未读提及计数 */
  [NodeIPCServerUrl.OpenClawGroupChatMentionUnreadCount]: async ({ requestBody }: LogicFuncProps<{
    roomId?: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (data.roomId) {
      /* 查询指定房间未读计数 */
      const count = await MentionModel.getUnreadCount(data.roomId);
      return {
        success: true,
        data: {
          roomCounts: { [data.roomId]: count },
          totalUnread: count,
        },
        error: null,
      };
    }
    /* 查询全局未读计数 */
    const result = await MentionModel.getUnreadCountByRooms();
    return { success: true, data: result, error: null };
  },
};
