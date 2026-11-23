// info 定时任务 SQLite 持久层
// info 定时 Agent 任务已下线：保留存储层与既有数据，不删除、不迁移
import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

// 定时任务配置
export interface ScheduledTaskConfig {
  // 任务 ID
  id: string;
  // 任务名称
  name: string;
  // Cron 表达式（5 位标准格式）
  cron: string;
  // AI 执行提示词
  prompt: string;
  // Agent ID
  agentId: string;
  // 发布渠道 ID
  channelId: string;
  // 启用状态
  enabled: boolean;
  // 上次执行时间（ISO 字符串）
  lastRun: string | null;
  // 下次执行时间（ISO 字符串）
  nextRun: string | null;
}

// 数据库行结构
interface ScheduledTaskRow {
  // 自增主键
  id: number;
  // 任务唯一标识
  taskId: string;
  // 任务名称
  name: string;
  // Cron 表达式
  cron: string;
  // AI 执行提示词
  prompt: string;
  // Agent ID
  agentId: string;
  // 发布渠道 ID
  channelId: string;
  // 启用状态（0/1）
  enabled: number;
  // 上次执行时间（ISO 字符串）
  lastRun: string | null;
  // 下次执行时间（ISO 字符串）
  nextRun: string | null;
  // 创建时间戳
  createTime: number;
  // 更新时间戳
  updateTime: number;
}

/**
 * 定时任务 SQLite 存储
 */
class ScheduledTaskStoreClass extends ListModel {
  modelKey = StoreStorageKey.ScheduledTaskStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  private async init(): Promise<void> {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('taskId').notNullable().unique();
        table.string('name').notNullable();
        table.string('cron').notNullable();
        table.text('prompt').notNullable();
        table.string('agentId').notNullable().defaultTo('default');
        table.string('channelId').notNullable().defaultTo('dingtalk');
        table.integer('enabled').notNullable().defaultTo(1);
        table.string('lastRun').nullable();
        table.string('nextRun').nullable();
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
      // info 任务列表按创建时间倒序，补索引避免全表排序
      indexes: [{ name: 'idx_scheduled_task_create_time', columns: ['createTime'] }],
    });
  }

  private rowToConfig(row: ScheduledTaskRow): ScheduledTaskConfig {
    return {
      id: row.taskId,
      name: row.name,
      cron: row.cron,
      prompt: row.prompt,
      agentId: row.agentId,
      channelId: row.channelId,
      enabled: row.enabled === 1,
      lastRun: row.lastRun,
      nextRun: row.nextRun,
    };
  }

  /** 获取所有任务 */
  async getAll(): Promise<ScheduledTaskConfig[]> {
    const result = await this.querySql<ScheduledTaskRow>({
      name: this.modelKey,
      orderBy: ['createTime', 'desc'],
      page: 1,
      pageSize: 10000,
    });
    return result.list.map((row) => this.rowToConfig(row));
  }

  /** 获取单个任务 */
  async getById(taskId: string): Promise<ScheduledTaskConfig | null> {
    const result = await this.querySql<ScheduledTaskRow>({
      name: this.modelKey,
      where: ['taskId', taskId],
      page: 1,
      pageSize: 1,
    });
    if (result.list.length === 0) return null;
    return this.rowToConfig(result.list[0]);
  }

  /** 创建任务 */
  async createTask(config: ScheduledTaskConfig): Promise<void> {
    const now = +new Date();
    await this.insertSql({
      name: this.modelKey,
      data: {
        taskId: config.id,
        name: config.name,
        cron: config.cron,
        prompt: config.prompt,
        agentId: config.agentId,
        channelId: config.channelId,
        enabled: config.enabled ? 1 : 0,
        lastRun: config.lastRun || null,
        nextRun: config.nextRun || null,
        createTime: now,
        updateTime: now,
      },
    });
  }

  /** 更新任务 */
  async updateTask(taskId: string, patch: Partial<ScheduledTaskConfig>): Promise<void> {
    const now = +new Date();
    const data: Record<string, unknown> = { updateTime: now };

    if (patch.name !== undefined) data.name = patch.name;
    if (patch.cron !== undefined) data.cron = patch.cron;
    if (patch.prompt !== undefined) data.prompt = patch.prompt;
    if (patch.agentId !== undefined) data.agentId = patch.agentId;
    if (patch.channelId !== undefined) data.channelId = patch.channelId;
    if (patch.enabled !== undefined) data.enabled = patch.enabled ? 1 : 0;
    if (patch.lastRun !== undefined) data.lastRun = patch.lastRun;
    if (patch.nextRun !== undefined) data.nextRun = patch.nextRun;

    await this.updateSql({
      name: this.modelKey,
      where: ['taskId', taskId],
      data,
    });
  }

  /** 删除任务 */
  async deleteTask(taskId: string): Promise<void> {
    await this.deleteSql({
      name: this.modelKey,
      where: ['taskId', taskId],
    });
  }
}

export const ScheduledTaskStore = new ScheduledTaskStoreClass();