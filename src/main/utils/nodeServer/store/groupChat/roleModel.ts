import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

/* 角色SQL数据类型 */
interface GroupRoleSql {
  /* 自增主键 */
  id: number;
  /* 角色唯一ID */
  roleId: string;
  /* 角色名称 */
  name: string;
  /* 角色描述 */
  description: string | null;
  /* 角色标签Role */
  role: string;
  /* 角色目标Goal */
  goal: string;
  /* 角色背景Backstory */
  backstory: string;
  /* 能力标签JSON数组 */
  capabilities: string | null;
  /* 图标emoji */
  icon: string | null;
  /* 系统提示词模板 */
  systemPromptTemplate: string | null;
  /* 输入模板 */
  inputTemplate: string | null;
  /* 输出模板 */
  outputTemplate: string | null;
  /* 推荐模型层级 */
  recommendedModelTier: string | null;
  /* 是否内置 */
  isBuiltin: boolean;
  /* 是否模板 */
  isTemplate: boolean;
  /* 创建时间 */
  createTime: number;
  /* 更新时间 */
  updateTime: number;
}

/* 创建角色SQL参数 */
interface CreateRoleSql {
  /* 角色唯一ID */
  roleId: string;
  /* 角色名称 */
  name: string;
  /* 角色描述 */
  description: string | null;
  /* 角色标签Role */
  role: string;
  /* 角色目标Goal */
  goal: string;
  /* 角色背景Backstory */
  backstory: string;
  /* 能力标签JSON数组 */
  capabilities: string | null;
  /* 图标emoji */
  icon: string | null;
  /* 系统提示词模板 */
  systemPromptTemplate: string | null;
  /* 输入模板 */
  inputTemplate: string | null;
  /* 输出模板 */
  outputTemplate: string | null;
  /* 推荐模型层级 */
  recommendedModelTier: string | null;
  /* 是否内置 */
  isBuiltin: boolean;
  /* 是否模板 */
  isTemplate: boolean;
  /* 创建时间 */
  createTime: number;
  /* 更新时间 */
  updateTime: number;
}

/* 绑定关系SQL数据类型 */
interface GroupRoleBindingSql {
  /* 自增主键 */
  id: number;
  /* 绑定唯一ID */
  bindingId: string;
  /* 房间ID */
  roomId: string;
  /* Agent ID */
  agentId: string;
  /* Agent名称 */
  agentName: string | null;
  /* 角色ID */
  roleId: string;
  /* 绑定时间 */
  boundAt: number;
  /* 是否为协调者 */
  isCoordinator: boolean;
  /* 自定义系统提示词 */
  customSystemPrompt: string | null;
  /* 创建时间 */
  createTime: number;
  /* 更新时间 */
  updateTime: number;
}

/* 创建绑定SQL参数 */
interface CreateBindingSql {
  /* 绑定唯一ID */
  bindingId: string;
  /* 房间ID */
  roomId: string;
  /* Agent ID */
  agentId: string;
  /* Agent名称 */
  agentName: string | null;
  /* 角色ID */
  roleId: string;
  /* 绑定时间 */
  boundAt: number;
  /* 是否为协调者 */
  isCoordinator: boolean;
  /* 自定义系统提示词 */
  customSystemPrompt: string | null;
  /* 创建时间 */
  createTime: number;
  /* 更新时间 */
  updateTime: number;
}

class RoleModelClass extends ListModel {
  /* 角色主表名 */
  modelKey = StoreStorageKey.GroupChatRoleStore;
  /* 绑定关系表名 */
  modelBindingKey = StoreStorageKey.GroupChatRoleBindingStore;

  constructor() {
    super();
    /* 注册建表函数 */
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  /* 初始化建表 */
  async init() {
    /* 角色主表创建 */
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        /* 自增主键 */
        table.increments('id').primary();
        /* 角色唯一ID */
        table.string('roleId').notNullable().unique();
        /* 角色名称 */
        table.string('name').notNullable();
        /* 角色描述 */
        table.string('description').nullable();
        /* 角色标签Role */
        table.text('role').notNullable();
        /* 角色目标Goal */
        table.text('goal').notNullable();
        /* 角色背景Backstory */
        table.text('backstory').notNullable();
        /* 能力标签JSON数组 */
        table.text('capabilities').nullable();
        /* 图标emoji */
        table.string('icon').nullable();
        /* 系统提示词模板 */
        table.text('systemPromptTemplate').nullable();
        /* 输入模板 */
        table.text('inputTemplate').nullable();
        /* 输出模板 */
        table.text('outputTemplate').nullable();
        /* 推荐模型层级 */
        table.string('recommendedModelTier').nullable();
        /* 是否内置 */
        table.boolean('isBuiltin').notNullable().defaultTo(false);
        /* 是否模板 */
        table.boolean('isTemplate').notNullable().defaultTo(false);
        /* 创建时间 */
        table.integer('createTime').notNullable();
        /* 更新时间 */
        table.integer('updateTime').notNullable();
      },
    });

    /* 绑定关系表创建 */
    await this.create({
      name: this.modelBindingKey,
      callback: (table) => {
        /* 自增主键 */
        table.increments('id').primary();
        /* 绑定唯一ID */
        table.string('bindingId').notNullable().unique();
        /* 房间ID */
        table.string('roomId').notNullable();
        /* Agent ID */
        table.string('agentId').notNullable();
        /* Agent名称 */
        table.string('agentName').nullable();
        /* 角色ID */
        table.string('roleId').notNullable();
        /* 绑定时间 */
        table.integer('boundAt').notNullable();
        /* 是否为协调者 */
        table.boolean('isCoordinator').notNullable().defaultTo(false);
        /* 自定义系统提示词 */
        table.text('customSystemPrompt').nullable();
        /* 创建时间 */
        table.integer('createTime').notNullable();
        /* 更新时间 */
        table.integer('updateTime').notNullable();
        /* 复合唯一索引：同一房间内Agent唯一 */
        table.unique(['roomId', 'agentId']);
      },
    });
  }

  /* 创建角色 */
  public async createRole(data: CreateRoleSql) {
    return await this.insertSql<CreateRoleSql>({ name: this.modelKey, data });
  }

  /* 查询角色列表 */
  public async queryRoles() {
    return await this.querySql<GroupRoleSql>({
      name: this.modelKey as StoreStorageKey,
      pageSize: 100,
      page: 1,
      orderBy: ['createTime', 'asc'],
    });
  }

  /* 根据roleId查询角色 */
  public async queryRoleById(roleId: string) {
    const result = await this.querySql<GroupRoleSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['roleId', roleId],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }

  /* 按角色类型查询（匹配role字段） */
  public async queryRoleByType(roomId: string, roleType: string) {
    const result = await this.querySql<GroupRoleSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['roomId', roomId],
      andWhere: [['role', roleType]],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }

  /* 更新角色 */
  public async updateRole(roleId: string, data: Partial<Omit<GroupRoleSql, 'id' | 'roleId'>>) {
    const record = await this.queryRoleById(roleId);
    if (!record) return false;
    return await this.updateSql({
      name: this.modelKey as StoreStorageKey,
      data,
      id: record.id,
    });
  }

  /* 删除角色 */
  public async deleteRole(roleId: string) {
    const record = await this.queryRoleById(roleId);
    if (!record) return false;
    return await this.deleteSql({
      name: this.modelKey as StoreStorageKey,
      id: record.id,
    });
  }

  /* 创建绑定 */
  public async createBinding(data: CreateBindingSql) {
    return await this.insertSql<CreateBindingSql>({ name: this.modelBindingKey, data });
  }

  /* 查询房间绑定列表 */
  public async queryBindingsByRoomId(roomId: string) {
    return await this.querySql<GroupRoleBindingSql>({
      name: this.modelBindingKey as StoreStorageKey,
      where: ['roomId', roomId],
      pageSize: 100,
      page: 1,
      orderBy: ['boundAt', 'asc'],
    });
  }

  /* 根据bindingId查询绑定 */
  public async queryBindingById(bindingId: string) {
    const result = await this.querySql<GroupRoleBindingSql>({
      name: this.modelBindingKey as StoreStorageKey,
      where: ['bindingId', bindingId],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }

  /* 根据roomId和agentId查询绑定 */
  public async queryBindingByRoomAndAgent(roomId: string, agentId: string) {
    const result = await this.querySql<GroupRoleBindingSql>({
      name: this.modelBindingKey as StoreStorageKey,
      where: ['roomId', roomId],
      andWhere: [['agentId', agentId]],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }

  /* 根据角色ID查询绑定 */
  public async queryBindingByRoleId(roleId: string) {
    const result = await this.querySql<GroupRoleBindingSql>({
      name: this.modelBindingKey as StoreStorageKey,
      where: ['roleId', roleId],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }

  /* 根据角色ID查询绑定列表（一个角色可能绑定到多个房间的Agent） */
  public async queryBindingsByRoleId(roleId: string) {
    return await this.querySql<GroupRoleBindingSql>({
      name: this.modelBindingKey as StoreStorageKey,
      where: ['roleId', roleId],
      pageSize: 100,
      page: 1,
      orderBy: ['boundAt', 'asc'],
    });
  }

  /* 查询房间内协调者绑定 */
  public async queryCoordinatorBinding(roomId: string) {
    const result = await this.querySql<GroupRoleBindingSql>({
      name: this.modelBindingKey as StoreStorageKey,
      where: ['roomId', roomId],
      andWhere: [['isCoordinator', true]],
      pageSize: 1,
      page: 1,
    });
    return result.list[0] ?? null;
  }

  /* 更新绑定 */
  public async updateBinding(bindingId: string, data: Partial<Omit<GroupRoleBindingSql, 'id' | 'bindingId'>>) {
    const record = await this.queryBindingById(bindingId);
    if (!record) return false;
    return await this.updateSql({
      name: this.modelBindingKey as StoreStorageKey,
      data,
      id: record.id,
    });
  }

  /* 删除绑定 */
  public async deleteBinding(bindingId: string) {
    const record = await this.queryBindingById(bindingId);
    if (!record) return false;
    return await this.deleteSql({
      name: this.modelBindingKey as StoreStorageKey,
      id: record.id,
    });
  }

  /* 查询角色关联的绑定数量 */
  public async countBindingsByRoleId(roleId: string) {
    const result = await this.querySql<GroupRoleBindingSql>({
      name: this.modelBindingKey as StoreStorageKey,
      where: ['roleId', roleId],
      pageSize: 1,
      page: 1,
    });
    return result.total;
  }

  /* 查询模板角色列表（参照ChatDev roster.py角色分配 + CrewAI Agent模板） */
  public async queryTemplates() {
    return await this.querySql<GroupRoleSql>({
      name: this.modelKey as StoreStorageKey,
      where: ['isTemplate', 1],
      pageSize: 100,
      page: 1,
      orderBy: ['createTime', 'asc'],
    });
  }

  /* 确保内置模板已写入数据库（参照ChatDev roster.py + CrewAI内置Agent） */
  public async ensureBuiltinTemplates(
    templates: Array<Omit<CreateRoleSql, 'createTime' | 'updateTime'>>,
  ) {
    const existing = await this.queryTemplates();
    const existingIds = new Set(existing.list.map((t) => t.roleId));
    const now = Date.now();
    const added: string[] = [];
    for (const tpl of templates) {
      if (existingIds.has(tpl.roleId)) continue;
      await this.createRole({ ...tpl, createTime: now, updateTime: now });
      added.push(tpl.roleId);
    }
    return added;
  }
}

/* 默认导出单例模式 */
export const RoleModel = new RoleModelClass();
export type { GroupRoleSql, CreateRoleSql, GroupRoleBindingSql, CreateBindingSql };
