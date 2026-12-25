/**
 * knowledgeWritebackCandidateStore — 知识回写候选审核表存储
 *
 * 表名：AI_KNOWLEDGE_WRITEBACK_CANDIDATE_STORE；唯一键 (jobId, dedupeKey)。
 * 负责候选创建、查询、审核状态更新；应用与冲突判定由回写服务承担。
 */
import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import type {
  AIKnowledgeWritebackCandidate,
  KnowledgeWritebackCandidateStatus,
} from '../../types/ai/knowledgeType';

// info 候选可更新字段集合
export type WritebackCandidatePatch = Partial<
  Pick<
    AIKnowledgeWritebackCandidate,
    | 'status'
    | 'reviewNote'
    | 'reviewedAt'
    | 'appliedItemId'
    | 'markdown'
    | 'title'
    | 'oldText'
    | 'action'
    | 'targetItemId'
    | 'baseVersion'
    | 'baseHash'
  >
>;

// info 候选查询过滤条件
export interface WritebackCandidateListFilter {
  /** 按状态过滤 */
  status?: KnowledgeWritebackCandidateStatus;
  /** 按知识库过滤 */
  baseId?: number;
  /** 按会话过滤 */
  threadId?: string;
  /** 返回上限（默认 50，最大 200） */
  limit?: number;
  /** 偏移量（默认 0） */
  offset?: number;
}

// info 候选列表返回（含总数）
export interface WritebackCandidateListResult {
  /** 当前页候选 */
  items: AIKnowledgeWritebackCandidate[];
  /** 满足过滤条件的总数 */
  total: number;
}

// info 知识回写候选存储类
class KnowledgeWritebackCandidateStoreClass extends ListModel {
  modelKey = StoreStorageKey.AIKnowledgeWritebackCandidateStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  // info 建表：任务内去重唯一键与状态/知识库查询索引
  async init(): Promise<void> {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.string('id').primary();
        table.string('jobId').notNullable();
        table.integer('baseId').notNullable();
        table.string('targetItemId').nullable();
        table.string('action').notNullable();
        table.string('title').nullable();
        table.text('markdown').notNullable().defaultTo('');
        table.text('oldText').nullable();
        table.text('reason').notNullable().defaultTo('');
        table.float('confidence').notNullable().defaultTo(0);
        table.string('status').notNullable().defaultTo('pending');
        table.text('reviewNote').notNullable().defaultTo('');
        table.integer('baseVersion').nullable();
        table.string('baseHash').nullable();
        table.string('sourceThreadId').notNullable().defaultTo('');
        table.string('sourceAssistantMessageId').notNullable().defaultTo('');
        table.string('appliedItemId').nullable();
        table.string('dedupeKey').notNullable();
        table.integer('createdAt').notNullable();
        table.integer('reviewedAt').notNullable().defaultTo(0);
        table.unique(['jobId', 'dedupeKey']);
        table.index(['status'], 'idx_knowledge_wb_candidate_status');
        table.index(['baseId'], 'idx_knowledge_wb_candidate_base');
        table.index(['jobId'], 'idx_knowledge_wb_candidate_job');
      },
    });
  }

  // info 新建候选
  public async createWritebackCandidate(row: AIKnowledgeWritebackCandidate): Promise<void> {
    await this.insertSql({ name: this.modelKey, data: row });
  }

  // info 按 ID 查询候选
  public async getWritebackCandidate(id: string): Promise<AIKnowledgeWritebackCandidate | undefined> {
    const result = await this.querySql<AIKnowledgeWritebackCandidate>({
      name: this.modelKey,
      where: ['id', '=', id],
      page: 1,
      pageSize: 1,
    });
    return result.list[0];
  }

  // info 按任务+去重键查询候选
  public async findWritebackCandidateByDedupe(
    jobId: string,
    dedupeKey: string,
  ): Promise<AIKnowledgeWritebackCandidate | undefined> {
    const result = await this.querySql<AIKnowledgeWritebackCandidate>({
      name: this.modelKey,
      where: ['jobId', '=', jobId],
      andWhere: [['dedupeKey', '=', dedupeKey]],
      page: 1,
      pageSize: 1,
    });
    return result.list[0];
  }

  // info 列出某任务下全部候选
  public async listCandidatesByJob(jobId: string): Promise<AIKnowledgeWritebackCandidate[]> {
    const result = await this.querySql<AIKnowledgeWritebackCandidate>({
      name: this.modelKey,
      where: ['jobId', '=', jobId],
      orderBy: ['createdAt', 'asc'],
      page: 1,
      pageSize: 1000,
    });
    return result.list;
  }

  // info 分页查询候选列表（按时间倒序）
  public async listWritebackCandidates(
    filter: WritebackCandidateListFilter = {},
  ): Promise<WritebackCandidateListResult> {
    // info 组装过滤条件
    const andWhere: Array<Array<string | number | boolean | (string | number)[]>> = [];
    if (filter.baseId !== undefined) {
      andWhere.push(['baseId', '=', filter.baseId]);
    }
    if (filter.threadId) {
      andWhere.push(['sourceThreadId', '=', filter.threadId]);
    }
    const baseQuery = {
      name: this.modelKey,
      ...(filter.status ? { where: ['status', '=', filter.status] } : {}),
      ...(andWhere.length > 0 ? { andWhere } : {}),
    };
    const limit = Math.max(1, Math.min(filter.limit ?? 50, 200));
    const offset = Math.max(0, Math.floor(filter.offset ?? 0));
    // info 先查全量再切片保证总数准确（候选数量级小，有界）
    const all = await this.querySql<AIKnowledgeWritebackCandidate>({
      ...baseQuery,
      orderBy: ['createdAt', 'desc'],
      page: 1,
      pageSize: 10000,
    });
    return { items: all.list.slice(offset, offset + limit), total: all.list.length };
  }

  // info 更新候选字段
  public async updateWritebackCandidate(
    id: string,
    patch: WritebackCandidatePatch,
  ): Promise<void> {
    await this.updateSql({
      name: this.modelKey,
      where: ['id', '=', id],
      data: patch,
    });
  }
}

// info 回写候选存储单例
export const KnowledgeWritebackCandidateStore = new KnowledgeWritebackCandidateStoreClass();
