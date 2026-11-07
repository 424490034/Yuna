/**
 * ChannelTaskStore — 渠道工作区编排任务 SQLite 持久化
 *
 * 沿用项目 ListModel 建表/查询范式；任务状态跨渠道回合与重启保留，
 * 任务泵按 runtimeId 识别上一次进程遗留的活跃任务。
 */

import { StoreStorageKey } from '../../../../../consts';
import { ListModel } from '../../../store/listModel';
import type { ChannelOrchestrationTaskStatus } from './channelOrchestrationCore';

/** 渠道编排任务记录 */
export interface ChannelOrchestrationTaskRecord {
  /** 任务 id */
  id: string;
  /** 渠道类型 */
  channelType: string;
  /** 渠道账号 */
  accountId: string;
  /** 外部 peer 会话 id */
  externalChatId: string;
  /** 发送者 id */
  senderId: string;
  /** 会话类型 */
  chatKind: string;
  /** 监督线程 id */
  supervisorThreadId: string;
  /** 目标工作区根 */
  workspaceRoot: string;
  /** 目标线程 id */
  targetThreadId: string;
  /** 目标线程标题 */
  targetThreadTitle: string;
  /** 派发文本 */
  requestText: string;
  /** 任务状态 */
  status: ChannelOrchestrationTaskStatus;
  /** 等待秒数 */
  waitSeconds: number;
  /** 派发前消息条数基线 */
  baselineMessageCount: number;
  /** 任务所属运行时 id */
  runtimeId: string;
  /** 最后结果 */
  lastReply: string;
  /** 错误 */
  error: string;
  /** 创建时间 */
  createdAt: number;
  /** 开始时间 */
  startedAt: number;
  /** 完成时间 */
  completedAt: number;
  /** 更新时间 */
  updatedAt: number;
}

/** 任务存储端口（测试可注入内存实现） */
export interface ChannelTaskStorePort {
  /** 创建任务 */
  createTask(record: ChannelOrchestrationTaskRecord): Promise<void>;
  /** 更新任务字段 */
  update(
    id: string,
    patch: Partial<ChannelOrchestrationTaskRecord>,
  ): Promise<void>;
  /** 读取任务 */
  get(id: string): Promise<ChannelOrchestrationTaskRecord | null>;
  /** 读取活跃任务 */
  listActive(): Promise<ChannelOrchestrationTaskRecord[]>;
  /** 按目标线程读取活跃任务 */
  listActiveByTargetThread(threadId: string): Promise<ChannelOrchestrationTaskRecord[]>;
  /** 将其他运行时的活跃任务标记为中断 */
  interruptForeignRuntime(
    runtimeId: string,
    now: number,
  ): Promise<ChannelOrchestrationTaskRecord[]>;
}

/** 活跃任务状态 */
const ACTIVE_STATUSES: ReadonlySet<ChannelOrchestrationTaskStatus> = new Set([
  'queued',
  'running',
  'waiting_input',
]);

/** 数据行 */
interface ChannelTaskRow {
  /** 自增主键 */
  dbId: number;
  /** 任务 id */
  id: string;
  /** 渠道类型 */
  channelType: string;
  /** 渠道账号 */
  accountId: string;
  /** 外部会话 id */
  externalChatId: string;
  /** 发送者 id */
  senderId: string;
  /** 会话类型 */
  chatKind: string;
  /** 监督线程 id */
  supervisorThreadId: string;
  /** 目标工作区 */
  workspaceRoot: string;
  /** 目标线程 id */
  targetThreadId: string;
  /** 目标线程标题 */
  targetThreadTitle: string;
  /** 派发文本 */
  requestText: string;
  /** 任务状态 */
  status: ChannelOrchestrationTaskStatus;
  /** 等待秒数 */
  waitSeconds: number;
  /** 消息条数基线 */
  baselineMessageCount: number;
  /** 运行时 id */
  runtimeId: string;
  /** 最后结果 */
  lastReply: string;
  /** 错误 */
  error: string;
  /** 创建时间 */
  createdAt: number;
  /** 开始时间 */
  startedAt: number;
  /** 完成时间 */
  completedAt: number;
  /** 更新时间 */
  updatedAt: number;
}

/** SQLite 任务存储 */
export class ChannelTaskStore extends ListModel
  implements ChannelTaskStorePort {
  /** 主表 key */
  modelKey = StoreStorageKey.ChannelOrchestrationTaskStore;

  /** 建表完成 Promise（延迟模块导入时仍需自建表） */
  private ready: Promise<void> | null = null;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.ensureReady();
    });
  }

  /** 确保建表完成；失败后允许下次重试 */
  private ensureReady(): Promise<void> {
    if (!this.ready) {
      this.ready = this.init().catch((error) => {
        this.ready = null;
        throw error;
      });
    }
    return this.ready;
  }

  /** 建表 */
  private async init(): Promise<void> {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.increments('dbId').primary();
        table.string('id').notNullable().unique();
        table.string('channelType').notNullable();
        table.string('accountId').notNullable();
        table.string('externalChatId').notNullable();
        table.string('senderId').notNullable().defaultTo('');
        table.string('chatKind').notNullable().defaultTo('direct');
        table.string('supervisorThreadId').notNullable().defaultTo('');
        table.string('workspaceRoot').notNullable().defaultTo('');
        table.string('targetThreadId').notNullable().defaultTo('');
        table.string('targetThreadTitle').notNullable().defaultTo('');
        table.text('requestText').notNullable().defaultTo('');
        table.string('status').notNullable().defaultTo('queued');
        table.integer('waitSeconds').notNullable().defaultTo(30);
        table.integer('baselineMessageCount').notNullable().defaultTo(0);
        table.string('runtimeId').notNullable().defaultTo('');
        table.text('lastReply').notNullable().defaultTo('');
        table.text('error').notNullable().defaultTo('');
        table.integer('createdAt').notNullable().defaultTo(0);
        table.integer('startedAt').notNullable().defaultTo(0);
        table.integer('completedAt').notNullable().defaultTo(0);
        table.integer('updatedAt').notNullable().defaultTo(0);
      },
    });
  }

  /** 行转记录 */
  private rowToRecord(row: ChannelTaskRow): ChannelOrchestrationTaskRecord {
    return {
      id: row.id,
      channelType: row.channelType,
      accountId: row.accountId,
      externalChatId: row.externalChatId,
      senderId: row.senderId,
      chatKind: row.chatKind,
      supervisorThreadId: row.supervisorThreadId,
      workspaceRoot: row.workspaceRoot,
      targetThreadId: row.targetThreadId,
      targetThreadTitle: row.targetThreadTitle,
      requestText: row.requestText,
      status: row.status,
      waitSeconds: row.waitSeconds,
      baselineMessageCount: row.baselineMessageCount,
      runtimeId: row.runtimeId,
      lastReply: row.lastReply,
      error: row.error,
      createdAt: row.createdAt,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
      updatedAt: row.updatedAt,
    };
  }

  /** 创建任务 */
  async createTask(record: ChannelOrchestrationTaskRecord): Promise<void> {
    await this.ensureReady();
    await this.insertSql({
      name: this.modelKey,
      data: {
        id: record.id,
        channelType: record.channelType,
        accountId: record.accountId,
        externalChatId: record.externalChatId,
        senderId: record.senderId,
        chatKind: record.chatKind,
        supervisorThreadId: record.supervisorThreadId,
        workspaceRoot: record.workspaceRoot,
        targetThreadId: record.targetThreadId,
        targetThreadTitle: record.targetThreadTitle,
        requestText: record.requestText,
        status: record.status,
        waitSeconds: record.waitSeconds,
        baselineMessageCount: record.baselineMessageCount,
        runtimeId: record.runtimeId,
        lastReply: record.lastReply,
        error: record.error,
        createdAt: record.createdAt,
        startedAt: record.startedAt,
        completedAt: record.completedAt,
        updatedAt: record.updatedAt,
      },
    });
  }

  /** 更新任务 */
  async update(
    id: string,
    patch: Partial<ChannelOrchestrationTaskRecord>,
  ): Promise<void> {
    await this.ensureReady();
    await this.updateSql({
      name: this.modelKey,
      where: ['id', id],
      data: {
        ...patch,
        updatedAt: patch.updatedAt ?? Date.now(),
      },
    });
  }

  /** 读取任务 */
  async get(id: string): Promise<ChannelOrchestrationTaskRecord | null> {
    await this.ensureReady();
    const result = await this.querySql<ChannelTaskRow>({
      name: this.modelKey,
      where: ['id', id],
      page: 1,
      pageSize: 1,
    });
    return result.list[0] ? this.rowToRecord(result.list[0]) : null;
  }

  /** 读取全部任务（活跃状态在内存过滤） */
  private async listAll(limit = 2000): Promise<ChannelOrchestrationTaskRecord[]> {
    await this.ensureReady();
    const result = await this.querySql<ChannelTaskRow>({
      name: this.modelKey,
      orderBy: ['createdAt', 'desc'],
      page: 1,
      pageSize: limit,
    });
    return result.list.map((row) => this.rowToRecord(row));
  }

  /** 读取活跃任务 */
  async listActive(): Promise<ChannelOrchestrationTaskRecord[]> {
    const all = await this.listAll();
    return all.filter((task) => ACTIVE_STATUSES.has(task.status));
  }

  /** 按目标线程读取活跃任务 */
  async listActiveByTargetThread(
    threadId: string,
  ): Promise<ChannelOrchestrationTaskRecord[]> {
    const active = await this.listActive();
    return active.filter((task) => task.targetThreadId === threadId);
  }

  /** 将其他运行时的活跃任务标记为中断 */
  async interruptForeignRuntime(
    runtimeId: string,
    now: number,
  ): Promise<ChannelOrchestrationTaskRecord[]> {
    const active = await this.listActive();
    const foreign = active.filter(
      (task) => task.runtimeId !== '' && task.runtimeId !== runtimeId,
    );
    for (const task of foreign) {
      await this.update(task.id, {
        status: 'interrupted',
        completedAt: now,
        updatedAt: now,
        error: '应用重启，任务中断',
      });
    }
    return foreign.map((task) => ({
      ...task,
      status: 'interrupted',
      completedAt: now,
      updatedAt: now,
      error: '应用重启，任务中断',
    }));
  }
}

/** 默认单例 */
export const channelTaskStore = new ChannelTaskStore();

