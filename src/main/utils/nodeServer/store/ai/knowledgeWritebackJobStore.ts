/**
 * knowledgeWritebackJobStore — 知识回写提取任务（outbox）存储
 *
 * 表名：AI_KNOWLEDGE_WRITEBACK_JOB_STORE；唯一键 (threadId, assistantMessageId)。
 * 负责任务入队、查询与认领/更新；重试调度策略由回写服务承担。
 */
import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import type {
  AIKnowledgeWritebackJob,
  KnowledgeWritebackJobStatus,
} from '../../types/ai/knowledgeType';

// info 任务可更新字段集合
export type WritebackJobPatch = Partial<
  Pick<
    AIKnowledgeWritebackJob,
    | 'status'
    | 'attempts'
    | 'nextRetryAt'
    | 'leaseUntil'
    | 'lastError'
    | 'resultJson'
    | 'provider'
    | 'modelId'
  >
>;

// info 任务查询过滤条件
export interface WritebackJobListFilter {
  /** 按会话过滤 */
  threadId?: string;
  /** 按助手消息过滤 */
  assistantMessageId?: string;
  /** 返回上限（默认 50，最大 200） */
  limit?: number;
}

// info 知识回写任务存储类
class KnowledgeWritebackJobStoreClass extends ListModel {
  modelKey = StoreStorageKey.AIKnowledgeWritebackJobStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  // info 建表：线程+消息唯一键与状态调度索引
  async init(): Promise<void> {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.string('id').primary();
        table.string('threadId').notNullable();
        table.string('assistantMessageId').notNullable();
        table.string('userMessageId').notNullable().defaultTo('');
        table.text('userText').notNullable().defaultTo('');
        table.text('assistantText').notNullable().defaultTo('');
        table.string('provider').notNullable().defaultTo('');
        table.string('modelId').notNullable().defaultTo('');
        table.string('workspaceRoot').notNullable().defaultTo('');
        table.string('status').notNullable().defaultTo('queued');
        table.integer('attempts').notNullable().defaultTo(0);
        table.integer('maxAttempts').notNullable().defaultTo(5);
        table.integer('nextRetryAt').notNullable().defaultTo(0);
        table.integer('leaseUntil').notNullable().defaultTo(0);
        table.text('lastError').notNullable().defaultTo('');
        table.text('resultJson').notNullable().defaultTo('');
        table.integer('createdAt').notNullable();
        table.integer('updatedAt').notNullable();
        table.unique(['threadId', 'assistantMessageId']);
        table.index(['status'], 'idx_knowledge_wb_job_status');
        table.index(['threadId'], 'idx_knowledge_wb_job_thread');
      },
    });
  }

  // info 新建任务（唯一键冲突由调用方/数据库拒绝）
  public async createWritebackJob(job: AIKnowledgeWritebackJob): Promise<void> {
    await this.insertSql({ name: this.modelKey, data: job });
  }

  // info 按 ID 查询任务
  public async getWritebackJob(id: string): Promise<AIKnowledgeWritebackJob | undefined> {
    const result = await this.querySql<AIKnowledgeWritebackJob>({
      name: this.modelKey,
      where: ['id', '=', id],
      page: 1,
      pageSize: 1,
    });
    return result.list[0];
  }

  // info 按线程+助手消息查询任务（幂等键）
  public async getWritebackJobByTurn(
    threadId: string,
    assistantMessageId: string,
  ): Promise<AIKnowledgeWritebackJob | undefined> {
    const result = await this.querySql<AIKnowledgeWritebackJob>({
      name: this.modelKey,
      where: ['threadId', '=', threadId],
      andWhere: [['assistantMessageId', '=', assistantMessageId]],
      page: 1,
      pageSize: 1,
    });
    return result.list[0];
  }

  // info 更新任务字段
  public async updateWritebackJob(id: string, patch: WritebackJobPatch): Promise<void> {
    await this.updateSql({
      name: this.modelKey,
      where: ['id', '=', id],
      data: { ...patch, updatedAt: +new Date() },
    });
  }

  // info 列出待调度或租约过期的开放任务（queued/running）
  public async listOpenWritebackJobs(limit = 100): Promise<AIKnowledgeWritebackJob[]> {
    const result = await this.querySql<AIKnowledgeWritebackJob>({
      name: this.modelKey,
      where: ['status', 'in', ['queued', 'running']],
      orderBy: ['createdAt', 'asc'],
      page: 1,
      pageSize: Math.max(1, Math.min(limit, 1000)),
    });
    return result.list;
  }

  // info 列出任务（按时间倒序，用于 UI 查询）
  public async listWritebackJobs(
    filter: WritebackJobListFilter = {},
  ): Promise<AIKnowledgeWritebackJob[]> {
    const andWhere: Array<Array<string | number | boolean | (string | number)[]>> = [];
    if (filter.assistantMessageId) {
      andWhere.push(['assistantMessageId', '=', filter.assistantMessageId]);
    }
    const result = await this.querySql<AIKnowledgeWritebackJob>({
      name: this.modelKey,
      ...(filter.threadId ? { where: ['threadId', '=', filter.threadId] } : {}),
      ...(andWhere.length > 0 ? { andWhere } : {}),
      orderBy: ['createdAt', 'desc'],
      page: 1,
      pageSize: Math.max(1, Math.min(filter.limit ?? 50, 200)),
    });
    return result.list;
  }

  // info 条件认领单个任务（仅 queued 或租约过期的 running 可被认领，置为 running）
  public async claimWritebackJob(id: string, now: number, leaseMs: number): Promise<boolean> {
    const claimed = await this.updateSql({
      name: this.modelKey,
      where: ['id', '=', id],
      andWhere: [
        ['status', 'in', ['queued', 'running']],
        ['nextRetryAt', '<=', now],
        ['leaseUntil', '<=', now],
      ],
      data: {
        status: 'running',
        leaseUntil: now + leaseMs,
        updatedAt: now,
      },
    });
    return claimed === true;
  }

  // info 统计某状态任务数量（测试/诊断用）
  public async countWritebackJobsByStatus(status: KnowledgeWritebackJobStatus): Promise<number> {
    const result = await this.querySql<{ id: string }>({
      name: this.modelKey,
      where: ['status', '=', status],
      page: 1,
      pageSize: 100000,
    });
    return result.list.length;
  }
}

// info 回写任务存储单例
export const KnowledgeWritebackJobStore = new KnowledgeWritebackJobStoreClass();
