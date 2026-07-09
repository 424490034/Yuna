import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

/* 工作流归档SQL数据类型 */
interface WorkflowRecordSql {
  /* 自增主键 */
  id: number;
  /* 记录ID */
  recordId: string;
  /* 房间ID */
  roomId: string;
  /* 任务ID */
  taskId: string;
  /* 编排ID */
  orchestrationId: string | null;
  /* 输入描述 */
  input: string;
  /* 节点输出JSON */
  nodeOutputs: string;
  /* 汇总ID */
  summaryId: string | null;
  /* 验收动作 */
  acceptanceAction: string | null;
  /* 归档时间 */
  archivedAt: number;
  /* 数据创建时间 */
  createTime: number;
  /* 数据更新时间 */
  updateTime: number;
}

/* 创建工作流归档SQL参数 */
interface CreateWorkflowRecordSql {
  recordId: string;
  roomId: string;
  taskId: string;
  orchestrationId: string | null;
  input: string;
  nodeOutputs: string;
  summaryId: string | null;
  acceptanceAction: string | null;
  archivedAt: number;
  createTime: number;
  updateTime: number;
}

/* 工作流归档模型 */
class WorkflowRecordModelClass extends ListModel {
  /* 工作流归档表名 */
  modelKey = StoreStorageKey.GroupChatWorkflowRecordStore;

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
        table.string('recordId').notNullable().unique();
        table.string('roomId').notNullable();
        table.string('taskId').notNullable();
        table.string('orchestrationId').nullable();
        table.text('input').notNullable();
        table.text('nodeOutputs').notNullable();
        table.string('summaryId').nullable();
        table.string('acceptanceAction').nullable();
        table.integer('archivedAt').notNullable();
        table.integer('createTime').notNullable();
        table.integer('updateTime').notNullable();
        table.index(['roomId', 'archivedAt']);
        table.index(['taskId']);
      },
    });
  }

  /* 创建或更新工作流归档 */
  public async upsertRecord(data: CreateWorkflowRecordSql) {
    const existing = await this.queryByRecordId(data.recordId);
    if (existing) {
      return await this.updateSql({
        name: this.modelKey as StoreStorageKey,
        data: { ...data, updateTime: Date.now() },
        id: existing.id,
      });
    }
    return await this.insertSql<CreateWorkflowRecordSql>({
      name: this.modelKey,
      data,
    });
  }

  /* 根据记录ID查询 */
  public async queryByRecordId(recordId: string) {
    const result = await this.querySql<WorkflowRecordSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['recordId', recordId],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }

  /* 查询房间工作流归档列表 */
  public async queryByRoomId(roomId: string, page: number, pageSize: number) {
    return await this.querySql<WorkflowRecordSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
      pageSize,
      page,
      orderBy: ['archivedAt', 'desc'],
    });
  }

  /* 查询任务最新工作流归档 */
  public async queryLatestByTaskId(taskId: string) {
    const result = await this.querySql<WorkflowRecordSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['taskId', taskId],
      pageSize: 1,
      page: 1,
      orderBy: ['archivedAt', 'desc'],
    });
    return result.list[0] ?? null;
  }
}

export const WorkflowRecordModel = new WorkflowRecordModelClass();
export type { WorkflowRecordSql, CreateWorkflowRecordSql };
