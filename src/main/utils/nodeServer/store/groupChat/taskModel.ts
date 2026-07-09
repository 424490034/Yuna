import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

/* 任务SQL数据类型 */
interface TaskSql {
  /* 自增主键 */
  id: number;
  /* 任务唯一ID */
  taskId: string;
  /* 房间ID */
  roomId: string;
  /* 任务标题 */
  title: string;
  /* 任务描述 */
  description: string;
  /* 任务状态 */
  status: string;
  /* 优先级 */
  priority: string;
  /* 创建者 */
  createdBy: string;
  /* 协调者Agent ID */
  coordinatorAgentId: string | null;
  /* 拆解消息ID */
  decompositionMessageId: string | null;
  /* 依赖关系JSON */
  dependencies: string | null;
  /* 创建时间 */
  createTime: number;
  /* 更新时间 */
  updateTime: number;
  /* 完成时间 */
  completedAt: number | null;
}

/* 子任务SQL数据类型 */
interface SubTaskSql {
  /* 自增主键 */
  id: number;
  /* 子任务唯一ID */
  subTaskId: string;
  /* 父任务ID */
  parentTaskId: string;
  /* 子任务标题 */
  title: string;
  /* 子任务描述 */
  description: string;
  /* 分配的Agent ID */
  assignedAgentId: string | null;
  /* 分配的角色ID */
  assignedRoleId: string | null;
  /* 子任务状态 */
  status: string;
  /* 优先级 */
  priority: string;
  /* 排序序号 */
  orderNum: number;
  /* 预估耗时(ms) */
  estimatedDurationMs: number | null;
  /* 实际耗时(ms) */
  actualDurationMs: number | null;
  /* 结果摘要 */
  resultSummary: string | null;
  /* 创建时间 */
  createTime: number;
  /* 开始时间 */
  startedAt: number | null;
  /* 完成时间 */
  completedAt: number | null;
  /* 依赖的前置子任务ID列表（JSON数组，参照LangGraph的边定义） */
  dependencies: string | null;
}

/* 创建任务SQL参数 */
interface CreateTaskSql {
  /* 任务唯一ID */
  taskId: string;
  /* 房间ID */
  roomId: string;
  /* 任务标题 */
  title: string;
  /* 任务描述 */
  description: string;
  /* 任务状态 */
  status: string;
  /* 优先级 */
  priority: string;
  /* 创建者 */
  createdBy: string;
  /* 协调者Agent ID */
  coordinatorAgentId: string | null;
  /* 拆解消息ID */
  decompositionMessageId: string | null;
  /* 依赖关系JSON */
  dependencies: string | null;
  /* 创建时间 */
  createTime: number;
  /* 更新时间 */
  updateTime: number;
  /* 完成时间 */
  completedAt: number | null;
}

/* 创建子任务SQL参数 */
interface CreateSubTaskSql {
  /* 子任务唯一ID */
  subTaskId: string;
  /* 父任务ID */
  parentTaskId: string;
  /* 子任务标题 */
  title: string;
  /* 子任务描述 */
  description: string;
  /* 分配的Agent ID */
  assignedAgentId: string | null;
  /* 分配的角色ID */
  assignedRoleId: string | null;
  /* 子任务状态 */
  status: string;
  /* 优先级 */
  priority: string;
  /* 排序序号 */
  orderNum: number;
  /* 预估耗时(ms) */
  estimatedDurationMs: number | null;
  /* 实际耗时(ms) */
  actualDurationMs: number | null;
  /* 结果摘要 */
  resultSummary: string | null;
  /* 创建时间 */
  createTime: number;
  /* 开始时间 */
  startedAt: number | null;
  /* 完成时间 */
  completedAt: number | null;
}

class TaskModelClass extends ListModel {
  /* 任务主表名 */
  modelKey = StoreStorageKey.GroupChatTaskStore;
  /* 子任务子表名 */
  modelSubTaskKey = StoreStorageKey.GroupChatSubTaskStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  /* 初始化建表 */
  async init() {
    /* 任务主表 */
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('taskId').notNullable().unique();
        table.string('roomId').notNullable();
        table.string('title').notNullable();
        table.text('description').notNullable();
        table.string('status').notNullable().defaultTo('pending');
        table.string('priority').notNullable().defaultTo('medium');
        table.string('createdBy').notNullable().defaultTo('user');
        table.string('coordinatorAgentId').nullable();
        table.string('decompositionMessageId').nullable();
        table.text('dependencies').nullable();
        table.integer('createTime').notNullable();
        table.integer('updateTime').notNullable();
        table.integer('completedAt').nullable();
        table.index(['roomId', 'status']);
      },
    });

    /* 子任务子表 */
    await this.create({
      name: this.modelSubTaskKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('subTaskId').notNullable().unique();
        table.string('parentTaskId').notNullable();
        table.string('title').notNullable();
        table.text('description').notNullable();
        table.string('assignedAgentId').nullable();
        table.string('assignedRoleId').nullable();
        table.string('status').notNullable().defaultTo('pending');
        table.string('priority').notNullable().defaultTo('medium');
        table.integer('orderNum').notNullable().defaultTo(0);
        table.integer('estimatedDurationMs').nullable();
        table.integer('actualDurationMs').nullable();
        table.text('resultSummary').nullable();
        table.integer('createTime').notNullable();
        table.integer('startedAt').nullable();
        table.integer('completedAt').nullable();
        table.index(['parentTaskId', 'orderNum']);
      },
    });
  }

  /* 创建任务 */
  public async createTask(data: CreateTaskSql) {
    return await this.insertSql<CreateTaskSql>({ name: this.modelKey, data });
  }

  /* 创建子任务 */
  public async createSubTask(data: CreateSubTaskSql) {
    return await this.insertSql<CreateSubTaskSql>({ name: this.modelSubTaskKey, data });
  }

  /* 查询任务列表 */
  public async queryTasks(roomId: string, status: string | null, page: number, pageSize: number) {
    const andWhere: Array<[string, string]> = [];
    if (status) {
      andWhere.push(['status', status]);
    }
    return await this.querySql<TaskSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
      andWhere: andWhere.length > 0 ? andWhere : undefined,
      pageSize,
      page,
      orderBy: ['createTime', 'desc'],
    });
  }

  /* 根据taskId查询任务 */
  public async queryTaskById(taskId: string) {
    const result = await this.querySql<TaskSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['taskId', taskId],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }

  /* 查询子任务列表 */
  public async querySubTasksByParentId(parentTaskId: string) {
    return await this.querySql<SubTaskSql>({
      name: this.modelSubTaskKey as StoreStorageKey,
      where: ['parentTaskId', parentTaskId],
      pageSize: 100,
      page: 1,
      orderBy: ['orderNum', 'asc'],
    });
  }

  /* 根据subTaskId查询子任务 */
  public async querySubTaskById(subTaskId: string) {
    const result = await this.querySql<SubTaskSql>({
      name: this.modelSubTaskKey as StoreStorageKey,
      where: ['subTaskId', subTaskId],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }

  /* 按房间和状态查询子任务列表（参照AutoGen的SelectorGroupChat状态快照） */
  public async querySubTasksByStatus(
    roomId: string,
    status: string,
  ): Promise<SubTaskSql[]> {
    /* 先查询该房间下的所有任务ID */
    const tasks = await this.querySql<TaskSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
      pageSize: 100,
      page: 1,
    });
    if (!tasks.list.length) return [];
    /* 再查询这些任务下指定状态的子任务 */
    const allSubTasks: SubTaskSql[] = [];
    for (const task of tasks.list) {
      const subTasks = await this.querySql<SubTaskSql>({
        name: this.modelSubTaskKey as StoreStorageKey,
        where: ['parentTaskId', task.taskId],
        andWhere: [['status', status]],
        pageSize: 100,
        page: 1,
      });
      allSubTasks.push(...subTasks.list);
    }
    return allSubTasks;
  }

  /* 更新任务 */
  public async updateTask(taskId: string, data: Record<string, unknown>) {
    const record = await this.queryTaskById(taskId);
    if (!record) return false;
    return await this.updateSql({
      name: this.modelKey as StoreStorageKey,
      data,
      id: record.id,
    });
  }

  /* 更新子任务 */
  public async updateSubTask(subTaskId: string, data: Record<string, unknown>) {
    const record = await this.querySubTaskById(subTaskId);
    if (!record) return false;
    return await this.updateSql({
      name: this.modelSubTaskKey as StoreStorageKey,
      data,
      id: record.id,
    });
  }

  /* 批量创建子任务 */
  public async batchCreateSubTasks(items: CreateSubTaskSql[]) {
    for (const item of items) {
      await this.createSubTask(item);
    }
    return true;
  }
}

export const TaskModel = new TaskModelClass();
export type { TaskSql, SubTaskSql, CreateTaskSql, CreateSubTaskSql };
