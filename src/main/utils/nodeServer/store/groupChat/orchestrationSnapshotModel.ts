import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

/* 编排快照SQL数据类型 */
interface OrchestrationSnapshotSql {
  /* 自增主键 */
  id: number;
  /* 快照ID */
  snapshotId: string;
  /* 任务ID */
  taskId: string;
  /* 房间ID */
  roomId: string;
  /* 状态版本 */
  revision: number;
  /* 编排执行记录JSON */
  execution: string;
  /* DAG图快照JSON */
  dag: string | null;
  /* 等待执行队列JSON */
  pendingQueue: string;
  /* 正在运行子任务JSON */
  runningSubTasks: string;
  /* 待处理错误JSON */
  pendingErrors: string;
  /* 可恢复节点ID */
  resumeFromNodeId: string | null;
  /* 最后错误信息 */
  lastError: string | null;
  /* 业务创建时间 */
  createdAt: number;
  /* 业务更新时间 */
  updatedAt: number;
  /* 数据创建时间 */
  createTime: number;
  /* 数据更新时间 */
  updateTime: number;
}

/* 创建编排快照SQL参数 */
interface CreateOrchestrationSnapshotSql {
  snapshotId: string;
  taskId: string;
  roomId: string;
  revision: number;
  execution: string;
  dag: string | null;
  pendingQueue: string;
  runningSubTasks: string;
  pendingErrors: string;
  resumeFromNodeId: string | null;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
  createTime: number;
  updateTime: number;
}

/* 编排快照模型 */
class OrchestrationSnapshotModelClass extends ListModel {
  /* 编排快照表名 */
  modelKey = StoreStorageKey.GroupChatOrchestrationSnapshotStore;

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
        table.string('snapshotId').notNullable().unique();
        table.string('taskId').notNullable();
        table.string('roomId').notNullable();
        table.integer('revision').notNullable();
        table.text('execution').notNullable();
        table.text('dag').nullable();
        table.text('pendingQueue').notNullable();
        table.text('runningSubTasks').notNullable();
        table.text('pendingErrors').notNullable();
        table.string('resumeFromNodeId').nullable();
        table.text('lastError').nullable();
        table.integer('createdAt').notNullable();
        table.integer('updatedAt').notNullable();
        table.integer('createTime').notNullable();
        table.integer('updateTime').notNullable();
        table.index(['taskId', 'revision']);
        table.index(['roomId', 'updatedAt']);
      },
    });
  }

  /* 创建或更新编排快照 */
  public async upsertSnapshot(data: CreateOrchestrationSnapshotSql) {
    const existing = await this.queryBySnapshotId(data.snapshotId);
    if (existing) {
      return await this.updateSql({
        name: this.modelKey as StoreStorageKey,
        data: { ...data, updateTime: Date.now() },
        id: existing.id,
      });
    }
    return await this.insertSql<CreateOrchestrationSnapshotSql>({
      name: this.modelKey,
      data,
    });
  }

  /* 根据快照ID查询 */
  public async queryBySnapshotId(snapshotId: string) {
    const result = await this.querySql<OrchestrationSnapshotSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['snapshotId', snapshotId],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }

  /* 查询任务最新快照 */
  public async queryLatestByTaskId(taskId: string) {
    const result = await this.querySql<OrchestrationSnapshotSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['taskId', taskId],
      pageSize: 1,
      page: 1,
      orderBy: ['revision', 'desc'],
    });
    return result.list[0] ?? null;
  }

  /* 查询房间快照列表 */
  public async queryByRoomId(roomId: string, page: number, pageSize: number) {
    return await this.querySql<OrchestrationSnapshotSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
      pageSize,
      page,
      orderBy: ['updatedAt', 'desc'],
    });
  }
}

export const OrchestrationSnapshotModel = new OrchestrationSnapshotModelClass();
export type { OrchestrationSnapshotSql, CreateOrchestrationSnapshotSql };
