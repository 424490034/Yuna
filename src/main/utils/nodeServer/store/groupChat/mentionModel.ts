import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

/* 提及事件SQL数据类型 */
interface MentionEventSql {
  /* 自增主键 */
  id: number;
  /* 事件唯一ID */
  eventId: string;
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
  isRead: number;
}

/* 创建提及事件SQL参数 */
interface CreateMentionEventSql {
  /* 事件唯一ID */
  eventId: string;
  /* 消息ID */
  messageId: string;
  /* 提及者角色ID */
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
  isRead: number;
}

class MentionModelClass extends ListModel {
  /* 提及事件表名 */
  modelKey = StoreStorageKey.GroupChatMentionStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  /* 初始化建表 */
  async init() {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('eventId').notNullable().unique();
        table.string('messageId').notNullable();
        table.string('fromRoleId').nullable();
        table.string('toRoleId').notNullable();
        table.string('toRoleName').notNullable();
        table.string('roomId').notNullable();
        table.integer('timestamp').notNullable();
        table.integer('isRead').notNullable().defaultTo(0);
        table.index(['roomId', 'isRead']);
        table.index(['roomId', 'timestamp']);
      },
    });
  }

  /* 创建提及事件 */
  public async createEvent(data: CreateMentionEventSql) {
    return await this.insertSql<CreateMentionEventSql>({ name: this.modelKey, data });
  }

  /* 查询提及事件列表 */
  public async queryEvents(
    roomId: string,
    onlyUnread: boolean,
    limit: number,
    offset: number,
  ) {
    const andWhere: Array<[string, string]> = [];
    if (onlyUnread) {
      andWhere.push(['isRead', '0']);
    }
    return await this.querySql<MentionEventSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
      andWhere: andWhere.length > 0 ? andWhere : undefined,
      pageSize: limit,
      page: Math.floor(offset / limit) + 1,
      orderBy: ['timestamp', 'desc'],
    });
  }

  /* 根据eventId查询事件 */
  public async queryEventById(eventId: string) {
    const result = await this.querySql<MentionEventSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['eventId', eventId],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }

  /* 标记事件已读 */
  public async markEventRead(eventId: string) {
    const record = await this.queryEventById(eventId);
    if (!record) return false;
    return await this.updateSql({
      name: this.modelKey as StoreStorageKey,
      data: { isRead: 1 },
      id: record.id,
    });
  }

  /* 批量标记已读 */
  public async batchMarkRead(eventIds: string[]) {
    let markedCount = 0;
    for (const eventId of eventIds) {
      const success = await this.markEventRead(eventId);
      if (success) markedCount++;
    }
    return markedCount;
  }

  /* 标记房间全部已读 */
  public async markRoomAllRead(roomId: string) {
    const result = await this.querySql<MentionEventSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
      andWhere: [['isRead', '0']],
      pageSize: 500,
      page: 1,
    });
    let markedCount = 0;
    for (const event of result.list) {
      const success = await this.markEventRead(event.eventId);
      if (success) markedCount++;
    }
    return markedCount;
  }

  /* 获取未读提及计数 */
  public async getUnreadCount(roomId?: string) {
    const andWhere: Array<[string, string]> = [['isRead', '0']];
    const whereClause = roomId ? ['roomId', roomId] : undefined;
    const result = await this.querySql<MentionEventSql>({
      name: this.modelKey as StoreStorageKey,
      where: whereClause,
      andWhere,
      pageSize: 1,
      page: 1,
    });
    return result.total;
  }

  /* 按房间分组获取未读计数 */
  public async getUnreadCountByRooms() {
    const result = await this.querySql<MentionEventSql>({
      name: this.modelKey as StoreStorageKey,
      andWhere: [['isRead', '0']],
      pageSize: 1000,
      page: 1,
    });
    const roomCounts: Record<string, number> = {};
    let totalUnread = 0;
    for (const event of result.list) {
      roomCounts[event.roomId] = (roomCounts[event.roomId] ?? 0) + 1;
      totalUnread++;
    }
    return { roomCounts, totalUnread };
  }
}

export const MentionModel = new MentionModelClass();
export type { MentionEventSql, CreateMentionEventSql };
