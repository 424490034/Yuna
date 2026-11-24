/**
 * schedulerStore — 自主任务表 SQLite 持久化
 *
 * 沿 mcp/scheduledTask 建表与 CRUD 范式；行解析见 schedulerStoreParse。
 */

import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../../store/listModel';
import { rowToTask, type SchedulerTaskRow } from './schedulerStoreParse';
import type { SchedulerTask } from './schedulerTypes';

export {
  parsePushTarget,
  parseRecentRuns,
  parseSites,
  rowToTask,
} from './schedulerStoreParse';

/** 任务定义转行数据 */
function taskToRowData(task: SchedulerTask): Record<string, unknown> {
  return {
    taskId: task.id,
    name: task.name,
    enabled: task.enabled ? 1 : 0,
    times: JSON.stringify(task.times),
    sites: JSON.stringify(task.sites),
    pushTarget: task.pushTarget ? JSON.stringify(task.pushTarget) : null,
    threadId: task.threadId,
    lastRunAt: task.lastRunAt,
    lastDayKey: task.lastDayKey,
    lastDayCount: task.lastDayCount,
    lastStatus: task.lastStatus,
    lastError: task.lastError,
    lastResultText: task.lastResultText,
    recentRuns: JSON.stringify(task.recentRuns),
  };
}

/** 自主任务表存储 */
class SchedulerTaskStoreClass extends ListModel {
  /** 存储键 */
  modelKey = StoreStorageKey.SchedulerTaskStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  /** 建表 */
  private async init(): Promise<void> {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('taskId').notNullable().unique();
        table.string('name').notNullable();
        table.integer('enabled').notNullable().defaultTo(1);
        table.text('times').notNullable();
        table.text('sites').notNullable();
        table.text('pushTarget').nullable();
        table.string('threadId').nullable();
        table.integer('lastRunAt').nullable();
        table.string('lastDayKey').nullable();
        table.integer('lastDayCount').notNullable().defaultTo(0);
        table.string('lastStatus').nullable();
        table.text('lastError').nullable();
        table.text('lastResultText').nullable();
        table.text('recentRuns').nullable();
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
      // info 列表按创建时间倒序，补索引避免全表排序
      indexes: [
        { name: 'idx_scheduler_task_create_time', columns: ['createTime'] },
      ],
    });
  }

  /** 列出全部任务（新建在前） */
  async list(): Promise<SchedulerTask[]> {
    const result = await this.querySql<SchedulerTaskRow>({
      name: this.modelKey,
      orderBy: ['createTime', 'desc'],
      page: 1,
      pageSize: 10000,
    });
    return result.list.map((row) => rowToTask(row));
  }

  /** 按 id 读取任务 */
  async getById(taskId: string): Promise<SchedulerTask | null> {
    const result = await this.querySql<SchedulerTaskRow>({
      name: this.modelKey,
      where: ['taskId', taskId],
      page: 1,
      pageSize: 1,
    });
    return result.list.length > 0 ? rowToTask(result.list[0]) : null;
  }

  /** 写入或更新任务 */
  async upsert(task: SchedulerTask): Promise<void> {
    const now = Date.now();
    const existing = await this.getById(task.id);
    const data = taskToRowData(task);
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

  /** 删除任务 */
  async remove(taskId: string): Promise<void> {
    await this.deleteSql({
      name: this.modelKey,
      where: ['taskId', taskId],
    });
  }
}

/** 默认单例 */
export const schedulerTaskStore = new SchedulerTaskStoreClass();
