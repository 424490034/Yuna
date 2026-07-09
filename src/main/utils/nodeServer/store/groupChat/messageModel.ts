import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

/* 消息SQL数据类型 */
interface GroupMessageSql {
  /* 自增主键 */
  id: number;
  /* 消息唯一ID */
  messageId: string;
  /* 房间ID */
  roomId: string;
  /* 发送者类型 */
  senderType: string;
  /* 发送者ID */
  senderId: string;
  /* 发送者名称 */
  senderName: string;
  /* 发送者头像 */
  senderAvatar: string | null;
  /* 角色ID */
  roleId: string | null;
  /* 消息状态 */
  status: string;
  /* 消息内容JSON */
  content: string;
  /* 关联任务ID */
  relatedTaskId: string | null;
  /* 回复消息ID */
  replyToId: string | null;
  /* 创建时间 */
  createdAt: number;
  /* 运行ID */
  runId: string | null;
}

/* 创建消息SQL参数 */
interface CreateMessageSql {
  /* 消息唯一ID */
  messageId: string;
  /* 房间ID */
  roomId: string;
  /* 发送者类型 */
  senderType: string;
  /* 发送者ID */
  senderId: string;
  /* 发送者名称 */
  senderName: string;
  /* 发送者头像 */
  senderAvatar: string | null;
  /* 角色ID */
  roleId: string | null;
  /* 消息状态 */
  status: string;
  /* 消息内容JSON */
  content: string;
  /* 关联任务ID */
  relatedTaskId: string | null;
  /* 回复消息ID */
  replyToId: string | null;
  /* 创建时间 */
  createdAt: number;
  /* 运行ID */
  runId: string | null;
}

class MessageModelClass extends ListModel {
  /* 表名 */
  modelKey = StoreStorageKey.GroupChatMessageStore;

  constructor() {
    super();
    /* 注册建表函数 */
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  /* 初始化建表 */
  async init() {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        /* 自增主键 */
        table.increments('id').primary();
        /* 消息唯一ID */
        table.string('messageId').notNullable().unique();
        /* 房间ID */
        table.string('roomId').notNullable();
        /* 发送者类型 */
        table.string('senderType').notNullable();
        /* 发送者ID */
        table.string('senderId').notNullable();
        /* 发送者名称 */
        table.string('senderName').notNullable();
        /* 发送者头像 */
        table.string('senderAvatar').nullable();
        /* 角色ID */
        table.string('roleId').nullable();
        /* 消息状态 */
        table.string('status').notNullable().defaultTo('sent');
        /* 消息内容JSON */
        table.text('content').notNullable();
        /* 关联任务ID */
        table.string('relatedTaskId').nullable();
        /* 回复消息ID */
        table.string('replyToId').nullable();
        /* 创建时间 */
        table.integer('createdAt').notNullable();
        /* 运行ID */
        table.string('runId').nullable();
        /* 房间+时间复合索引 */
        table.index(['roomId', 'createdAt']);
      },
    });
  }

  /* 创建消息 */
  public async createMessage(data: CreateMessageSql) {
    return await this.insertSql<CreateMessageSql>({ name: this.modelKey, data });
  }

  /* 查询房间消息历史（分页+游标） */
  public async queryMessagesByRoomId(roomId: string, limit: number, cursorId: string | null) {
    if (cursorId) {
      /* 游标分页：查找cursor消息的createdAt，返回更早的消息 */
      const cursorMsg = await this.getMessageById(cursorId);
      const cursorTime = cursorMsg ? cursorMsg.createdAt : Date.now();
      return await this.querySql<GroupMessageSql>({
        name: this.modelKey as StoreStorageKey,
        where: ['roomId', roomId],
        andWhere: [['createdAt', '<', cursorTime]],
        pageSize: limit,
        page: 1,
        orderBy: ['createdAt', 'desc'],
      });
    }
    /* 首次加载：返回最新的消息 */
    return await this.querySql<GroupMessageSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
      pageSize: limit,
      page: 1,
      orderBy: ['createdAt', 'desc'],
    });
  }

  /* 根据messageId查询消息 */
  public async getMessageById(messageId: string) {
    const result = await this.querySql<GroupMessageSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['messageId', messageId],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }

  /* 搜索消息 */
  public async searchMessages(roomId: string, keyword: string, limit: number) {
    return await this.querySql<GroupMessageSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
      andWhere: [['content', 'like', `%${keyword}%`]],
      pageSize: limit,
      page: 1,
      orderBy: ['createdAt', 'desc'],
    });
  }

  /* 更新消息状态 */
  public async updateMessageStatus(messageId: string, status: string, runId: string | null) {
    const record = await this.getMessageById(messageId);
    if (!record) return false;
    const updateData: Record<string, unknown> = { status };
    if (runId !== undefined) {
      updateData.runId = runId;
    }
    return await this.updateSql({
      name: this.modelKey as StoreStorageKey,
      data: updateData,
      id: record.id,
    });
  }

  /* 更新消息内容 */
  public async updateMessageContent(messageId: string, content: string) {
    const record = await this.getMessageById(messageId);
    if (!record) return false;
    return await this.updateSql({
      name: this.modelKey as StoreStorageKey,
      data: { content },
      id: record.id,
    });
  }

  /* 删除房间所有消息 */
  public async deleteMessagesByRoomId(roomId: string) {
    return await this.deleteSql({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
    });
  }

  /* 统计房间消息数量 */
  public async countMessagesByRoomId(roomId: string) {
    const result = await this.querySql<GroupMessageSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
      pageSize: 1,
      page: 1,
    });
    return result.total;
  }
}

/* 默认导出单例模式 */
export const MessageModel = new MessageModelClass();
export type { GroupMessageSql, CreateMessageSql };
