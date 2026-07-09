import { NodeIPCServerUrl } from '../../../consts/router';
import { MessageModel } from '../../../store/groupChat/messageModel';
import type { GroupMessageSql } from '../../../store/groupChat/messageModel';
import { RoomModel } from '../../../store/groupChat/roomModel';
import { RoleModel } from '../../../store/groupChat/roleModel';
import { MentionModel } from '../../../store/groupChat/mentionModel';
import type { LogicFuncProps } from '../../index';

/* 消息文本最大长度 */
const MAX_MESSAGE_TEXT_LENGTH = 2000;

/* 默认历史消息条数 */
const DEFAULT_HISTORY_LIMIT = 50;

/* 将SQL行转换为前端GroupMessage格式 */
function sqlToMessage(row: GroupMessageSql) {
  return {
    id: row.messageId,
    roomId: row.roomId,
    senderType: row.senderType,
    senderId: row.senderId,
    senderName: row.senderName,
    senderAvatar: row.senderAvatar,
    roleId: row.roleId,
    status: row.status,
    content: row.content ? JSON.parse(row.content) : [],
    relatedTaskId: row.relatedTaskId,
    replyToId: row.replyToId,
    createdAt: row.createdAt,
    runId: row.runId,
  };
}

/* 群聊消息路由处理 */
export const groupChatMessageRoutes = {
  /* 发送群聊消息 */
  [NodeIPCServerUrl.OpenClawGroupChatMessageSend]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    text: string;
    replyToId?: string | null;
    mentionRoleIds?: string[];
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验消息文本必填 */
    if (!data.text || !data.text.trim()) {
      return { success: false, data: null, error: { code: 'MESSAGE_TEXT_REQUIRED', message: '消息文本不能为空' } };
    }
    /* 校验消息文本长度 */
    if (data.text.length > MAX_MESSAGE_TEXT_LENGTH) {
      return { success: false, data: null, error: { code: 'MESSAGE_TEXT_TOO_LONG', message: '消息文本过长' } };
    }
    /* 校验房间是否存在 */
    const room = await RoomModel.queryRoomById(data.roomId);
    if (!room) {
      return { success: false, data: null, error: { code: 'ROOM_NOT_FOUND', message: '房间不存在' } };
    }
    /* 校验回复消息是否存在 */
    if (data.replyToId) {
      const replyMsg = await MessageModel.getMessageById(data.replyToId);
      if (!replyMsg) {
        return { success: false, data: null, error: { code: 'REPLY_MESSAGE_NOT_FOUND', message: '回复消息不存在' } };
      }
    }
    /* 生成消息唯一ID */
    const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const now = Date.now();
    /* 构建消息内容块 */
    const contentBlocks = [{
      type: 'text',
      text: data.text.trim(),
      language: null,
      thinking: null,
      toolName: null,
      toolCallId: null,
      toolInput: null,
      toolOutput: null,
      imageUrl: null,
      taskData: null,
      subTaskData: null,
    }];
    /* 持久化用户消息 */
    await MessageModel.createMessage({
      messageId,
      roomId: data.roomId,
      senderType: 'user',
      senderId: 'user',
      senderName: '你',
      senderAvatar: null,
      roleId: null,
      status: 'sent',
      content: JSON.stringify(contentBlocks),
      relatedTaskId: null,
      replyToId: data.replyToId ?? null,
      createdAt: now,
      runId: null,
    });
    /* 为@提及的角色创建提及事件 */
    if (data.mentionRoleIds && data.mentionRoleIds.length > 0) {
      for (const roleId of data.mentionRoleIds) {
        const role = await RoleModel.queryRoleById(roleId);
        if (role) {
          await MentionModel.createEvent({
            eventId: `mention_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            messageId,
            fromRoleId: null,
            toRoleId: roleId,
            toRoleName: role.name,
            roomId: data.roomId,
            timestamp: now,
            isRead: 0,
          });
        }
      }
    }
    /* 查询房间绑定的Agent列表 */
    const bindingsResult = await RoleModel.queryBindingsByRoomId(data.roomId);
    const agentBindings = bindingsResult.list;
    /* 为每个绑定的Agent创建占位消息 */
    const agentMessageIds: string[] = [];
    for (const binding of agentBindings) {
      const agentMsgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      agentMessageIds.push(agentMsgId);
      await MessageModel.createMessage({
        messageId: agentMsgId,
        roomId: data.roomId,
        senderType: 'agent',
        senderId: binding.agentId,
        senderName: binding.agentName ?? binding.agentId,
        senderAvatar: null,
        roleId: binding.roleId,
        status: 'streaming',
        content: JSON.stringify([]),
        relatedTaskId: null,
        replyToId: null,
        createdAt: now + 1,
        runId: null,
      });
    }
    /* 查询并返回用户消息 */
    const savedMessage = await MessageModel.getMessageById(messageId);
    return {
      success: true,
      data: {
        userMessage: savedMessage ? sqlToMessage(savedMessage) : null,
        agentMessageIds,
        agentBindings: agentBindings.map((b) => ({
          agentId: b.agentId,
          agentName: b.agentName,
          roleId: b.roleId,
          isCoordinator: b.isCoordinator,
        })),
      },
      error: null,
    };
  },

  /* 查询消息历史 */
  [NodeIPCServerUrl.OpenClawGroupChatMessageHistory]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    cursor?: string | null;
    limit?: number;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验roomId必填 */
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 校验房间是否存在 */
    const room = await RoomModel.queryRoomById(data.roomId);
    if (!room) {
      return { success: false, data: null, error: { code: 'ROOM_NOT_FOUND', message: '房间不存在' } };
    }
    /* 查询消息历史 */
    const limit = data.limit ?? DEFAULT_HISTORY_LIMIT;
    const result = await MessageModel.queryMessagesByRoomId(
      data.roomId,
      limit,
      data.cursor ?? null,
    );
    /* 转换为前端格式（倒序→正序） */
    const messages = result.list.map(sqlToMessage).reverse();
    /* 判断是否有更多 */
    const hasMore = result.total >= limit;
    return { success: true, data: { messages, hasMore }, error: null };
  },

  /* 搜索消息 */
  [NodeIPCServerUrl.OpenClawGroupChatMessageSearch]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    keyword: string;
    limit?: number;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验关键词必填 */
    if (!data.keyword || !data.keyword.trim()) {
      return { success: false, data: null, error: { code: 'KEYWORD_REQUIRED', message: '搜索关键词不能为空' } };
    }
    /* 校验roomId必填 */
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 搜索消息 */
    const limit = data.limit ?? 20;
    const result = await MessageModel.searchMessages(
      data.roomId,
      data.keyword.trim(),
      limit,
    );
    /* 转换为前端格式 */
    const messages = result.list.map(sqlToMessage);
    return { success: true, data: messages, error: null };
  },
};
