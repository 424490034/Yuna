/**
 * 群聊房间创建接口
 * 创建新的群聊房间
 */
import type { LogicFuncProps } from '../../../router';
import { RoomModel } from '../../../store/groupChat/roomModel';
import type { GroupRoomSql } from '../../../store/groupChat/roomModel';

/* 创建房间请求参数 */
interface CreateRoomParams {
  /* 房间名称 */
  name: string;
  /* 房间描述 */
  description?: string;
  /* 关联公司ID */
  companyId?: string;
  /* 房间配置JSON */
  config?: string;
  /* 创建者 */
  createdBy: string;
}

/* 创建房间响应类型 */
interface CreateRoomResponse {
  /* 操作是否成功 */
  success: boolean;
  /* 创建的房间数据 */
  room?: GroupRoomSql;
  /* 错误信息 */
  error?: string;
}

/* 创建群聊房间 */
export default async function createRoom(
  { requestBody }: LogicFuncProps<CreateRoomParams, unknown>,
): Promise<CreateRoomResponse> {
  try {
    const body = requestBody.body as CreateRoomParams | undefined;
    const { name, description, companyId, config, createdBy } = body ?? {};

    /* 校验必填字段 */
    if (!name || !createdBy) {
      return { success: false, error: '房间名称和创建者为必填字段' };
    }

    /* 生成房间唯一ID */
    const roomId = RoomModel.getId();

    /* 当前时间戳 */
    const now = Date.now();

    /* 构建房间数据 */
    const roomData = {
      roomId,
      name,
      description: description ?? null,
      status: 'active',
      companyId: companyId ?? null,
      config: config ?? null,
      createdBy,
      createdAt: now,
      updatedAt: now,
      lastActiveAt: now,
    };

    /* 写入数据库 */
    await RoomModel.createRoom(roomData);

    /* 查询创建的房间 */
    const room = await RoomModel.queryRoomById(roomId);

    return { success: true, room: room as GroupRoomSql | undefined };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
