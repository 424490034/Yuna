/**
 * schedulerStore — 自主任务表 SQLite 持久化
 *
 * 沿 mcp/scheduledTask 建表与 CRUD 范式；JSON 列宽松解析，
 * 损坏数据回退空值而非抛错，保证调度器启动不被脏数据拖垮。
 */

import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../../store/listModel';
import { normalizeTimes } from './schedulerCore';
import type {
  SchedulerPushTarget,
  SchedulerRunRecord,
  SchedulerSiteId,
  SchedulerTask,
} from './schedulerTypes';

/** 合法站点 id 集合 */
const SITE_IDS: ReadonlySet<string> = new Set(['zhihu-hot', 'bilibili-hot']);

/** 合法运行状态集合 */
const RUN_STATUSES: ReadonlySet<string> = new Set(['completed', 'failed']);

/** 合法推送状态集合 */
const PUSH_STATUSES: ReadonlySet<string> = new Set([
  'sent',
  'failed',
  'skipped',
  'none',
]);

/** 任务表行结构 */
interface SchedulerTaskRow {
  /** 自增主键 */
  id: number;
  /** 任务唯一标识 */
  taskId: string;
  /** 任务名称 */
  name: string;
  /** 启用状态（0/1） */
  enabled: number;
  /** 每日时刻（JSON） */
  times: string;
  /** 站点列表（JSON） */
  sites: string;
  /** 推送目标（JSON 或 null） */
  pushTarget: string | null;
  /** 日报线程 id */
  threadId: string | null;
  /** 上次运行时间戳 */
  lastRunAt: number | null;
  /** 上次运行日期键 */
  lastDayKey: string | null;
  /** 当日运行次数 */
  lastDayCount: number;
  /** 上次状态 */
  lastStatus: string | null;
  /** 上次失败原因 */
  lastError: string | null;
  /** 上次日报摘要 */
  lastResultText: string | null;
  /** 最近运行记录（JSON） */
  recentRuns: string | null;
  /** 创建时间戳 */
  createTime: number | null;
  /** 更新时间戳 */
  updateTime: number | null;
}

/** 读取非空字符串 */
function readStr(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 读取有限数字 */
function readFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** 宽松 JSON 解析 */
function parseJson(raw: unknown): unknown {
  if (typeof raw !== 'string' || !raw.trim()) {
    return undefined;
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/** 解析站点数组 */
export function parseSites(raw: unknown): SchedulerSiteId[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const unique = new Set<SchedulerSiteId>();
  for (const item of raw) {
    if (typeof item === 'string' && SITE_IDS.has(item)) {
      unique.add(item as SchedulerSiteId);
    }
  }
  return [...unique];
}

/** 解析推送目标 */
export function parsePushTarget(raw: unknown): SchedulerPushTarget | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const channelType = readStr(record.channelType);
  const accountId = readStr(record.accountId);
  const externalChatId = readStr(record.externalChatId);
  if (!channelType || !accountId || !externalChatId) {
    return null;
  }
  return { channelType, accountId, externalChatId };
}

/** 解析单条运行记录 */
function parseRunRecord(raw: unknown): SchedulerRunRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const startedAt = readFiniteNumber(record.startedAt);
  const status = readStr(record.status);
  const pushStatus = readStr(record.pushStatus);
  if (startedAt === null || !RUN_STATUSES.has(status)) {
    return null;
  }
  return {
    startedAt,
    finishedAt: readFiniteNumber(record.finishedAt),
    status: status as SchedulerRunRecord['status'],
    error: readStr(record.error) || null,
    pushStatus: PUSH_STATUSES.has(pushStatus)
      ? (pushStatus as SchedulerRunRecord['pushStatus'])
      : 'none',
    pushError: readStr(record.pushError) || null,
    textPreview: readStr(record.textPreview),
  };
}

/** 解析最近运行记录数组 */
export function parseRecentRuns(raw: unknown): SchedulerRunRecord[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .map((item) => parseRunRecord(item))
    .filter((item): item is SchedulerRunRecord => item !== null);
}

/** 行转任务定义 */
export function rowToTask(row: SchedulerTaskRow): SchedulerTask {
  const lastStatus = readStr(row.lastStatus);
  return {
    id: row.taskId,
    name: row.name,
    enabled: row.enabled === 1,
    times: normalizeTimes(parseJson(row.times)),
    sites: parseSites(parseJson(row.sites)),
    pushTarget: parsePushTarget(parseJson(row.pushTarget)),
    threadId: readStr(row.threadId) || null,
    lastRunAt: readFiniteNumber(row.lastRunAt),
    lastDayKey: readStr(row.lastDayKey) || null,
    lastDayCount: Math.max(0, readFiniteNumber(row.lastDayCount) ?? 0),
    lastStatus:
      lastStatus === 'completed' ||
      lastStatus === 'failed' ||
      lastStatus === 'missed'
        ? lastStatus
        : null,
    lastError: readStr(row.lastError) || null,
    lastResultText: readStr(row.lastResultText) || null,
    recentRuns: parseRecentRuns(parseJson(row.recentRuns)),
    createdAt: readFiniteNumber(row.createTime) ?? 0,
    updatedAt: readFiniteNumber(row.updateTime) ?? 0,
  };
}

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
