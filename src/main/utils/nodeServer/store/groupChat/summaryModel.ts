import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

/* 汇总执行SQL数据类型 */
interface SummarySql {
  /* 自增主键 */
  id: number;
  /* 汇总唯一ID */
  summaryId: string;
  /* 任务ID */
  taskId: string;
  /* 房间ID */
  roomId: string;
  /* 当前阶段 */
  phase: string;
  /* 架构师角色ID */
  architectRoleId: string | null;
  /* 产品经理角色ID */
  pmRoleId: string | null;
  /* 架构师Agent ID */
  architectAgentId: string | null;
  /* 产品经理Agent ID */
  pmAgentId: string | null;
  /* 汇总开始时间 */
  startedAt: number | null;
  /* 架构师汇总完成时间 */
  architectCompletedAt: number | null;
  /* 产品经理报告完成时间 */
  pmCompletedAt: number | null;
  /* 汇总失败原因 */
  failureReason: string | null;
  /* 重试次数 */
  retryCount: number;
  /* 创建时间 */
  createTime: number;
  /* 更新时间 */
  updateTime: number;
  /* 架构师汇总内容（参照ChatDev的aggregate_results） */
  architectSummary: string | null;
  /* 交付报告内容（参照agentUniverse的Express阶段） */
  deliveryReport: string | null;
}

/* 创建汇总SQL参数 */
interface CreateSummarySql {
  summaryId: string;
  taskId: string;
  roomId: string;
  phase: string;
  architectRoleId: string | null;
  pmRoleId: string | null;
  architectAgentId: string | null;
  pmAgentId: string | null;
  startedAt: number | null;
  architectCompletedAt: number | null;
  pmCompletedAt: number | null;
  failureReason: string | null;
  retryCount: number;
  createTime: number;
  updateTime: number;
}

class SummaryModelClass extends ListModel {
  /* 汇总表名 */
  modelKey = StoreStorageKey.GroupChatSummaryStore;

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
        table.string('summaryId').notNullable().unique();
        table.string('taskId').notNullable();
        table.string('roomId').notNullable();
        table.string('phase').notNullable().defaultTo('idle');
        table.string('architectRoleId').nullable();
        table.string('pmRoleId').nullable();
        table.string('architectAgentId').nullable();
        table.string('pmAgentId').nullable();
        table.integer('startedAt').nullable();
        table.integer('architectCompletedAt').nullable();
        table.integer('pmCompletedAt').nullable();
        table.text('failureReason').nullable();
        table.integer('retryCount').notNullable().defaultTo(0);
        table.integer('createTime').notNullable();
        table.integer('updateTime').notNullable();
        table.index(['taskId']);
        table.index(['roomId', 'phase']);
      },
    });
  }

  /* 创建汇总记录 */
  public async createSummary(data: CreateSummarySql) {
    return await this.insertSql<CreateSummarySql>({ name: this.modelKey, data });
  }

  /* 根据taskId查询汇总 */
  public async queryByTaskId(taskId: string) {
    const result = await this.querySql<SummarySql>({
      name: this.modelKey as StoreStorageKey,
      where: ['taskId', taskId],
      pageSize: 1,
      page: 1,
      orderBy: ['createTime', 'desc'],
    });
    return result.list[0] ?? null;
  }

  /* 更新汇总阶段 */
  public async updatePhase(summaryId: string, phase: string, extra: Record<string, unknown> = {}) {
    const record = await this.queryBySummaryId(summaryId);
    if (!record) return false;
    return await this.updateSql({
      name: this.modelKey as StoreStorageKey,
      data: { phase, updateTime: Date.now(), ...extra },
      id: record.id,
    });
  }

  /* 根据summaryId查询 */
  public async queryBySummaryId(summaryId: string) {
    const result = await this.querySql<SummarySql>({
      name: this.modelKey as StoreStorageKey,
      where: ['summaryId', summaryId],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }
}

export const SummaryModel = new SummaryModelClass();
export type { SummarySql, CreateSummarySql };
