import { StoreStorageKey } from '../../../../../consts';
import { ListModel } from '../../listModel';
import type {
  AIMediaConversationModel,
  AIMediaMessageModel,
  AIMediaRoute,
  AIMediaSessionStateModel,
  AIMediaTaskModel,
} from '../../../types/ai/media';

class AIMediaStoreClass extends ListModel {
  modelStateKey = StoreStorageKey.AIMediaSessionStateStore;
  modelConversationKey = StoreStorageKey.AIMediaConversationStore;
  modelMessageKey = StoreStorageKey.AIMediaMessageStore;
  modelTaskKey = StoreStorageKey.AIMediaTaskStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  async init() {
    // AI媒体模块：会话状态表（记录不同类型当前激活会话 key）
    await this.create({
      name: this.modelStateKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('type').notNullable();
        table.string('activeKey').notNullable();
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
    });

    // AI媒体模块：会话表（图片/视频/音乐共用，通过 type 区分）
    await this.create({
      name: this.modelConversationKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('type').notNullable();
        table.string('sessionKey').notNullable();
        table.string('name').nullable();
        table.string('provider').nullable();
        table.text('inputValue').nullable();
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
    });

    // AI媒体模块：消息表（main_id 对应会话 id）
    await this.create({
      name: this.modelMessageKey,
      callback: (table) => {
        table.increments('id').primary();
        table.integer('main_id').notNullable();
        table.string('messageKey').notNullable();
        table.string('role').notNullable();
        table.text('content').notNullable();
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
    });

    // AI媒体模块：任务表（main_id 对应会话 id）
    await this.create({
      name: this.modelTaskKey,
      callback: (table) => {
        table.increments('id').primary();
        table.integer('main_id').notNullable();
        table.string('taskId').notNullable();
        table.string('kind').notNullable();
        table.string('provider').notNullable();
        table.string('status').notNullable();
        table.text('prompt').notNullable();
        table.text('task').notNullable();
        table.text('errorMessage').nullable();
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
    });
  }

  async setActiveConversationKey(type: AIMediaRoute, activeKey: string) {
    // 设置指定媒体类型的“当前激活会话 key”
    const now = +new Date();
    const result = await this.querySql<AIMediaSessionStateModel>({
      name: this.modelStateKey,
      where: ['type', type],
      page: 1,
      pageSize: 1,
    });

    const exist = result.list[0];
    if (!exist) {
      const insertData: Omit<AIMediaSessionStateModel, 'id'> = {
        type,
        activeKey,
        createTime: now,
        updateTime: now,
      };
      await this.insertSql({
        name: this.modelStateKey,
        data: insertData,
      });
      return;
    }

    await this.updateSql({
      name: this.modelStateKey,
      id: exist.id,
      data: {
        activeKey,
        updateTime: now,
      },
    });
  }

  async getActiveConversationKey(type: AIMediaRoute) {
    // 获取指定媒体类型的“当前激活会话 key”
    const result = await this.querySql<AIMediaSessionStateModel>({
      name: this.modelStateKey,
      where: ['type', type],
      page: 1,
      pageSize: 1,
    });
    return result.list[0]?.activeKey;
  }

  async createConversation(
    data: Omit<AIMediaConversationModel, 'id' | 'createTime' | 'updateTime'>,
  ) {
    // 创建会话：仅写入会话表，不自动创建默认消息
    const now = +new Date();
    const insertData: Omit<AIMediaConversationModel, 'id'> = {
      ...data,
      createTime: now,
      updateTime: now,
    };
    const result = await this.insertSql({
      name: this.modelConversationKey,
      data: insertData,
    });
    const id = Array.isArray(result) ? result[0] : result;
    return { ...insertData, id: id as number };
  }

  async getConversationListByType(
    type: AIMediaRoute,
    page: number = 1,
    pageSize: number = 20,
  ) {
    // 查询会话列表：按类型过滤，按更新时间倒序
    return await this.querySql<AIMediaConversationModel>({
      name: this.modelConversationKey,
      where: ['type', type],
      orderBy: ['updateTime', 'desc'],
      page,
      pageSize,
    });
  }

  async getConversationBySessionKey(type: AIMediaRoute, sessionKey: string) {
    // 按 sessionKey 查询会话：用于会话 key -> 会话记录 的映射
    const result = await this.querySql<AIMediaConversationModel>({
      name: this.modelConversationKey,
      where: ['sessionKey', sessionKey],
      andWhere: [['type', type]],
      page: 1,
      pageSize: 1,
    });
    return result.list[0];
  }

  async updateConversation(
    id: number,
    data: Partial<AIMediaConversationModel>,
  ) {
    // 更新会话：统一补充 updateTime
    const updateTime = +new Date();
    await this.updateSql({
      name: this.modelConversationKey,
      id,
      data: {
        ...data,
        updateTime,
      },
    });
  }

  async createMessage(
    data: Omit<AIMediaMessageModel, 'id' | 'createTime' | 'updateTime'>,
  ) {
    // 创建消息：写入消息表，并同步刷新会话 updateTime
    const now = +new Date();
    const insertData: Omit<AIMediaMessageModel, 'id'> = {
      ...data,
      createTime: now,
      updateTime: now,
    };
    const result = await this.insertSql({
      name: this.modelMessageKey,
      data: insertData,
    });
    const id = Array.isArray(result) ? result[0] : result;
    await this.updateConversation(data.main_id, { updateTime: now });
    return { ...insertData, id: id as number };
  }

  async getMessagesByConversationId(
    main_id: number,
    page: number = 1,
    pageSize: number = 1000,
  ) {
    // 查询会话消息：按时间正序，默认一次性返回全部
    const result = await this.querySql<AIMediaMessageModel>({
      name: this.modelMessageKey,
      where: ['main_id', main_id],
      orderBy: ['createTime', 'asc'],
      pageSize,
      page,
    });
    return result.list;
  }

  async deleteMessage(id: number) {
    // 删除单条消息
    await this.deleteSql({
      name: this.modelMessageKey,
      id,
    });
  }

  async createTask(
    data: Omit<AIMediaTaskModel, 'id' | 'createTime' | 'updateTime'>,
  ) {
    // 创建任务：写入任务表，并同步刷新会话 updateTime
    const now = +new Date();
    const insertData: Omit<AIMediaTaskModel, 'id'> = {
      ...data,
      createTime: now,
      updateTime: now,
    };
    const result = await this.insertSql({
      name: this.modelTaskKey,
      data: insertData,
    });
    const id = Array.isArray(result) ? result[0] : result;
    await this.updateConversation(data.main_id, { updateTime: now });
    return { ...insertData, id: id as number };
  }

  async getTasksByConversationId(main_id: number) {
    // 查询会话任务：按时间正序，默认一次性返回全部
    const result = await this.querySql<AIMediaTaskModel>({
      name: this.modelTaskKey,
      where: ['main_id', main_id],
      orderBy: ['createTime', 'asc'],
      pageSize: 10000,
      page: 1,
    });
    return result.list;
  }

  async deleteTask(id: number) {
    // 删除单条任务
    await this.deleteSql({
      name: this.modelTaskKey,
      id,
    });
  }

  async deleteConversation(id: number) {
    // 删除会话：会先清理会话下的消息与任务，再删除会话本身
    await this.deleteSql({
      name: this.modelMessageKey,
      where: ['main_id', id],
    });

    await this.deleteSql({
      name: this.modelTaskKey,
      where: ['main_id', id],
    });

    await this.deleteSql({
      name: this.modelConversationKey,
      id,
    });
  }
}

export const AIMediaStore = new AIMediaStoreClass();
