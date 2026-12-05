/**
 * scheduledPromptStore — 通用定时提示 SQLite 持久化
 *
 * 沿调度器建表范式；kind 列固定 prompt，与日报任务表隔离互不影响。
 */

import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../../store/listModel';
import {
  rowToScheduledPrompt,
  scheduledPromptToRowData,
  type ScheduledPromptRow,
} from './scheduledPromptStoreParse';
import type { ScheduledPromptTask } from './scheduledPromptTypes';

export {
  rowToScheduledPrompt,
  scheduledPromptToRowData,
} from './scheduledPromptStoreParse';

/** 通用定时提示表存储 */
class ScheduledPromptStoreClass extends ListModel {
  /** 存储键 */
  modelKey = StoreStorageKey.ScheduledPromptStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  /** 建表（幂等，存量库自动补列） */
  private async init(): Promise<void> {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('taskId').notNullable().unique();
        table.string('kind').notNullable().defaultTo('prompt');
        table.text('prompt').notNullable();
        table.string('source').notNullable();
        table.string('expression').notNullable();
        table.integer('dueAt').notNullable();
        table.string('status').notNullable().defaultTo('pending');
        table.string('threadId').nullable();
        table.integer('attemptCount').notNullable().defaultTo(0);
        table.integer('lastAttemptAt').nullable();
        table.text('lastError').nullable();
        table.integer('deliveredAt').nullable();
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
      // info 列表按触发时间检索，补索引避免全表排序
      indexes: [
        { name: 'idx_scheduled_prompt_due_at', columns: ['dueAt'] },
        { name: 'idx_scheduled_prompt_create_time', columns: ['createTime'] },
      ],
    });
  }

  /** 列出全部定时提示 */
  async list(): Promise<ScheduledPromptTask[]> {
    const result = await this.querySql<ScheduledPromptRow>({
      name: this.modelKey,
      orderBy: ['dueAt', 'asc'],
      page: 1,
      pageSize: 10000,
    });
    return result.list.map((row) => rowToScheduledPrompt(row));
  }

  /** 按 id 读取定时提示 */
  async getById(taskId: string): Promise<ScheduledPromptTask | null> {
    const result = await this.querySql<ScheduledPromptRow>({
      name: this.modelKey,
      where: ['taskId', taskId],
      page: 1,
      pageSize: 1,
    });
    return result.list.length > 0 ? rowToScheduledPrompt(result.list[0]) : null;
  }

  /** 写入或更新定时提示 */
  async upsert(task: ScheduledPromptTask): Promise<void> {
    const now = Date.now();
    const existing = await this.getById(task.id);
    const data = scheduledPromptToRowData(task);
    if (existing) {
      await this.updateSql({
        name: this.modelKey,
        where: ['taskId', task.id],
        data: { ...data, updateTime: now },
      });
      return;
    }
    await this.insertSql({
      name: this.modelKey,
      data: { ...data, createTime: task.createdAt || now, updateTime: now },
    });
  }
}

/** 默认单例 */
export const scheduledPromptStore = new ScheduledPromptStoreClass();
