import { NodeIPCServerUrl } from '../../../consts/router';
import { RoomModel } from '../../../store/groupChat/roomModel';
import { MemberModel } from '../../../store/groupChat/memberModel';
import { CompanyModel } from '../../../store/groupChat/companyModel';
import type { GroupRoomSql } from '../../../store/groupChat/roomModel';
import type { LogicFuncProps } from '../../index';

/* 房间数量上限 */
const MAX_ROOM_COUNT = 10;

/* 房间名称最大长度 */
const MAX_ROOM_NAME_LENGTH = 50;

/* 将数据库行转换为前端期望的房间对象 */
const sqlToRoom = async (row: GroupRoomSql) => {
  /* 查询房间成员列表 */
  const membersResult = await MemberModel.queryMembers(row.roomId);
  return {
    id: row.roomId,
    name: row.name,
    description: row.description ?? '',
    status: row.status,
    companyId: row.companyId,
    members: membersResult.list ?? [],
    config: row.config ? JSON.parse(row.config) : { maxMembers: 10, autoInviteAgent: true, messageRetentionDays: 30, systemPrompt: null },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    createdBy: row.createdBy,
    lastActiveAt: row.lastActiveAt,
    unreadCount: 0,
  };
};

/* 群聊房间路由处理 */
export const groupChatRoomRoutes = {
  /* 创建房间 */
  [NodeIPCServerUrl.OpenClawGroupChatRoomCreate]: async ({ requestBody }: LogicFuncProps<{
    name: string;
    /* 房间描述（对齐前端CreateRoomParams.description必填） */
    description: string;
    companyId?: string;
    members?: unknown[];
    config?: Record<string, unknown>;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验房间名称必填 */
    if (!data.name || !data.name.trim()) {
      return { success: false, data: null, error: { code: 'ROOM_NAME_REQUIRED', message: '房间名称不能为空' } };
    }
    /* 校验房间名称长度 */
    if (data.name.length > MAX_ROOM_NAME_LENGTH) {
      return { success: false, data: null, error: { code: 'ROOM_NAME_TOO_LONG', message: `房间名称不能超过${MAX_ROOM_NAME_LENGTH}个字符` } };
    }
    /* 校验房间数量上限 */
    const currentRooms = await RoomModel.queryRooms({ page: 1, pageSize: 1 });
    if (currentRooms && currentRooms.total >= MAX_ROOM_COUNT) {
      return { success: false, data: null, error: { code: 'ROOM_LIMIT_EXCEEDED', message: `已达到群聊数量上限（${MAX_ROOM_COUNT}个）` } };
    }
    /* 生成房间唯一ID */
    const roomId = `room_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const now = Date.now();
    /* 调用Model创建房间 */
    await RoomModel.createRoom({
      roomId,
      name: data.name.trim(),
      description: data.description,
      status: 'active',
      companyId: data.companyId ?? null,
      config: data.config ? JSON.stringify(data.config) : null,
      createdBy: 'user',
      createdAt: now,
      updatedAt: now,
      lastActiveAt: now,
    });
    /* 如果关联了公司，将roomId追加到公司的roomIds */
    if (data.companyId) {
      const company = await CompanyModel.queryCompanyById(data.companyId);
      if (company) {
        const existingRoomIds = company.roomIds ? JSON.parse(company.roomIds) as string[] : [];
        if (!existingRoomIds.includes(roomId)) {
          existingRoomIds.push(roomId);
          await CompanyModel.updateCompany(data.companyId, {
            roomIds: JSON.stringify(existingRoomIds),
            updateTime: now,
          });
        }
      }
    }
    /* 查询创建后的房间记录并转换为前端期望的完整GroupRoom格式 */
    const createdRoom = await RoomModel.queryRoomById(roomId);
    if (!createdRoom) {
      return { success: false, data: null, error: { code: 'CREATE_FAILED', message: '创建失败' } };
    }
    return { success: true, data: await sqlToRoom(createdRoom), error: null };
  },

  /* 查询房间列表（分页） */
  [NodeIPCServerUrl.OpenClawGroupChatRoomList]: async ({ requestBody }: LogicFuncProps<{
    page?: string | number;
    pageSize?: string | number;
    keyword?: string;
    status?: string;
  }, unknown>) => {
    const data = requestBody.body;
    /* 调用Model查询列表 */
    const result = await RoomModel.queryRooms({
      page: data.page ?? 1,
      pageSize: data.pageSize ?? 20,
      keyword: data.keyword,
      status: data.status,
    });
    /* 将数据库行转换为前端期望的格式 */
    const rooms = [];
    for (const row of result.list) {
      rooms.push(await sqlToRoom(row));
    }
    return { success: true, data: { rooms, total: result.total }, error: null };
  },

  /* 查询房间详情 */
  [NodeIPCServerUrl.OpenClawGroupChatRoomDetail]: async ({ requestBody }: LogicFuncProps<{ roomId: string }, unknown>) => {
    const data = requestBody.body;
    /* 校验roomId必填 */
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 根据roomId查询房间 */
    const room = await RoomModel.queryRoomById(data.roomId);
    if (!room) {
      return { success: false, data: null, error: { code: 'ROOM_NOT_FOUND', message: '房间不存在' } };
    }
    /* 转换为前端期望的格式 */
    return { success: true, data: await sqlToRoom(room), error: null };
  },

  /* 更新房间 */
  [NodeIPCServerUrl.OpenClawGroupChatRoomUpdate]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    updates: Record<string, unknown>;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验roomId必填 */
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 校验房间是否存在 */
    const existingRoom = await RoomModel.queryRoomById(data.roomId);
    if (!existingRoom) {
      return { success: false, data: null, error: { code: 'ROOM_NOT_FOUND', message: '房间不存在' } };
    }
    /* 校验更新名称长度 */
    if (data.updates.name && typeof data.updates.name === 'string' && data.updates.name.length > MAX_ROOM_NAME_LENGTH) {
      return { success: false, data: null, error: { code: 'ROOM_NAME_TOO_LONG', message: `房间名称不能超过${MAX_ROOM_NAME_LENGTH}个字符` } };
    }
    /* 构建更新数据，config需要序列化为JSON */
    const updateData: Record<string, unknown> = { ...data.updates, updatedAt: Date.now() };
    if (updateData.config && typeof updateData.config === 'object') {
      updateData.config = JSON.stringify(updateData.config);
    }
    /* 调用Model更新房间 */
    const result = await RoomModel.updateRoom(data.roomId, updateData as Partial<Record<string, unknown>>);
    if (!result) {
      return { success: false, data: null, error: { code: 'UPDATE_FAILED', message: '更新失败' } };
    }
    return { success: true, data: { roomId: data.roomId }, error: null };
  },

  /* 删除房间（硬删除） */
  [NodeIPCServerUrl.OpenClawGroupChatRoomDelete]: async ({ requestBody }: LogicFuncProps<{ roomId: string }, unknown>) => {
    const data = requestBody.body;
    /* 校验roomId必填 */
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 校验房间是否存在 */
    const existingRoom = await RoomModel.queryRoomById(data.roomId);
    if (!existingRoom) {
      return { success: false, data: null, error: { code: 'ROOM_NOT_FOUND', message: '房间不存在' } };
    }
    /* 调用Model删除房间 */
    const result = await RoomModel.deleteRoom(data.roomId);
    if (!result) {
      return { success: false, data: null, error: { code: 'DELETE_FAILED', message: '删除失败' } };
    }
    /* 从关联公司的roomIds中移除该roomId */
    if (existingRoom.companyId) {
      const company = await CompanyModel.queryCompanyById(existingRoom.companyId);
      if (company) {
        const existingRoomIds = company.roomIds ? JSON.parse(company.roomIds) as string[] : [];
        const updatedRoomIds = existingRoomIds.filter((id) => id !== data.roomId);
        await CompanyModel.updateCompany(existingRoom.companyId, {
          roomIds: JSON.stringify(updatedRoomIds),
          updateTime: Date.now(),
        });
      }
    }
    return { success: true, data: null, error: null };
  },

  /* 暂停会话（参照agents-uni/chat的ChatEngine暂停机制） */
  [NodeIPCServerUrl.OpenClawGroupChatRoomPause]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    reason?: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const room = await RoomModel.queryRoomById(data.roomId);
    if (!room) {
      return { success: false, data: null, error: { code: 'ROOM_NOT_FOUND', message: '房间不存在' } };
    }
    if (room.status === 'paused') {
      return { success: false, data: null, error: { code: 'ROOM_ALREADY_PAUSED', message: 'ROOM_ALREADY_PAUSED' } };
    }
    /* 保存当前编排状态到config */
    const currentConfig = room.config ? JSON.parse(room.config) : {};
    const pausedConfig = {
      ...currentConfig,
      pausedAt: Date.now(),
      pauseReason: data.reason ?? '用户手动暂停',
      previousStatus: room.status,
    };
    await RoomModel.updateRoom(data.roomId, {
      status: 'paused',
      config: JSON.stringify(pausedConfig),
      updatedAt: Date.now(),
    } as Partial<Record<string, unknown>>);
    return {
      success: true,
      data: {
        roomId: data.roomId,
        status: 'paused',
        pausedAt: pausedConfig.pausedAt,
        previousStatus: room.status,
      },
      error: null,
    };
  },

  /* 恢复会话（参照agents-uni/chat的ChatEngine恢复机制） */
  [NodeIPCServerUrl.OpenClawGroupChatRoomResume]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const room = await RoomModel.queryRoomById(data.roomId);
    if (!room) {
      return { success: false, data: null, error: { code: 'ROOM_NOT_FOUND', message: '房间不存在' } };
    }
    if (room.status !== 'paused') {
      return { success: false, data: null, error: { code: 'ROOM_NOT_PAUSED', message: 'ROOM_NOT_PAUSED' } };
    }
    /* 恢复之前的状态 */
    const currentConfig = room.config ? JSON.parse(room.config) : {};
    const previousStatus = (currentConfig.previousStatus as string) ?? 'active';
    /* 清理暂停相关字段 */
    const resumedConfig = { ...currentConfig };
    delete resumedConfig.pausedAt;
    delete resumedConfig.pauseReason;
    delete resumedConfig.previousStatus;
    resumedConfig.resumedAt = Date.now();
    await RoomModel.updateRoom(data.roomId, {
      status: previousStatus,
      config: JSON.stringify(resumedConfig),
      lastActiveAt: Date.now(),
      updatedAt: Date.now(),
    } as Partial<Record<string, unknown>>);
    return {
      success: true,
      data: {
        roomId: data.roomId,
        status: previousStatus,
        resumedAt: resumedConfig.resumedAt,
        pausedDuration: currentConfig.pausedAt
          ? Date.now() - (currentConfig.pausedAt as number)
          : 0,
      },
      error: null,
    };
  },
};
