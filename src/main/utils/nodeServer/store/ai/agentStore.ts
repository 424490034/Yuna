// info Agent / 渠道 / 渠道任务订阅 统一 SQLite 持久层
// info 参照 McpServerStoreClass 模式，继承 ListModel
// info 建表经 registerSqlCreate 注册，KnexDatabase.connect() 时统一执行（含老库补列迁移）
import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import { v4 as uuidV4 } from 'uuid';

// info agent 表 DB 原始行（JSON 列为文本存储）
interface AgentDbRow {
  // info 主键（自定义 id 或 uuid）
  id: string;
  // info 名称
  name: string;
  // info 描述
  description: string;
  // info 系统提示词
  instructions: string;
  // info 主模型
  model: string | null;
  // info 规划模型
  planModel: string | null;
  // info 小模型
  smallModel: string | null;
  // info MCP 服务列表（JSON 文本）
  mcps: string;
  // info 禁用工具列表（JSON 文本）
  disabledTools: string;
  // info 完整配置（JSON 文本）
  configuration: string;
  // info 创建时间戳（毫秒）
  createdAt: number;
  // info 更新时间戳（毫秒）
  updatedAt: number;
}

// info agent_channel 表 DB 原始行
interface AgentChannelDbRow {
  // info 主键
  id: string;
  // info 渠道类型（telegram/feishu/qq/wechat/discord/slack）
  type: string;
  // info 渠道名称
  name: string;
  // info 关联 Agent ID（可空）
  agentId: string | null;
  // info 关联会话 ID（可空）
  sessionId: string | null;
  // info 工作区配置（JSON 文本）
  workspace: string;
  // info 渠道配置（JSON 文本）
  config: string;
  // info 是否启用（0/1）
  isActive: number;
  // info 活跃会话 ID 列表（JSON 文本）
  activeChatIds: string;
  // info 权限模式（可空）
  permissionMode: string | null;
  // info 创建时间戳（毫秒）
  createdAt: number;
  // info 更新时间戳（毫秒）
  updatedAt: number;
}

// info agent_channel_task 表 DB 原始行
interface AgentChannelTaskDbRow {
  // info 渠道 ID
  channelId: string;
  // info 任务 ID
  taskId: string;
}

// info Agent 行（对外类型）
export interface AgentRow {
  // info 主键
  id: string;
  // info 名称
  name: string;
  // info 描述
  description: string;
  // info 系统提示词
  instructions: string;
  // info 主模型
  model: string | null;
  // info 规划模型
  planModel: string | null;
  // info 小模型
  smallModel: string | null;
  // info MCP 服务列表
  mcps: string[];
  // info 禁用工具列表
  disabledTools: string[];
  // info 完整配置
  configuration: Record<string, unknown>;
  // info 创建时间戳（毫秒）
  createdAt: number;
  // info 更新时间戳（毫秒）
  updatedAt: number;
}

// info Agent 插入行（id 不传时自动生成 uuid，时间戳自动填充）
export interface InsertAgentRow {
  // info 主键（可选，不传自动生成）
  id?: string;
  // info 名称
  name: string;
  // info 描述（默认空串）
  description?: string;
  // info 系统提示词（默认空串）
  instructions?: string;
  // info 主模型
  model?: string | null;
  // info 规划模型
  planModel?: string | null;
  // info 小模型
  smallModel?: string | null;
  // info MCP 服务列表（默认 []）
  mcps?: string[];
  // info 禁用工具列表（默认 []）
  disabledTools?: string[];
  // info 完整配置（默认 {}）
  configuration?: Record<string, unknown>;
  // info 创建时间戳（自动填充）
  createdAt?: number;
  // info 更新时间戳（自动填充）
  updatedAt?: number;
}

// info 渠道行（对外类型）
export interface AgentChannelRow {
  // info 主键
  id: string;
  // info 渠道类型
  type: string;
  // info 渠道名称
  name: string;
  // info 关联 Agent ID（可空）
  agentId: string | null;
  // info 关联会话 ID（可空）
  sessionId: string | null;
  // info 工作区配置
  workspace: Record<string, unknown>;
  // info 渠道配置
  config: Record<string, unknown>;
  // info 是否启用
  isActive: boolean;
  // info 活跃会话 ID 列表
  activeChatIds: string[];
  // info 权限模式（可空）
  permissionMode: string | null;
  // info 创建时间戳（毫秒）
  createdAt: number;
  // info 更新时间戳（毫秒）
  updatedAt: number;
}

// info 创建渠道输入
export interface CreateChannelInput {
  // info 渠道类型
  type: string;
  // info 渠道名称
  name: string;
  // info 渠道配置
  config: Record<string, unknown>;
  // info 关联 Agent ID（可空）
  agentId?: string;
  // info 关联会话 ID（可空）
  sessionId?: string;
  // info 工作区配置（默认 {}）
  workspace?: Record<string, unknown>;
  // info 是否启用（默认 true）
  isActive?: boolean;
  // info 活跃会话 ID 列表（默认 []）
  activeChatIds?: string[];
  // info 权限模式（可空）
  permissionMode?: string;
}

// info 渠道列表过滤条件
export interface ChannelListFilters {
  // info 按 Agent ID 过滤
  agentId?: string;
  // info 按渠道类型过滤
  type?: string;
}

// info 安全 JSON 解析（解析失败返回兜底值）
function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (raw == null || raw === '') {
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

// info 剔除 undefined 字段（保留 null：null 为显式置空语义，undefined 为跳过语义）
function stripUndefined<T extends Record<string, unknown>>(data: T): Partial<T> {
  const result: Partial<T> = {};
  for (const key of Object.keys(data)) {
    if (data[key] !== undefined) {
      (result as Record<string, unknown>)[key] = data[key];
    }
  }
  return result;
}

// info Agent / 渠道 存储类
class AgentStoreClass extends ListModel {
  // info Agent 主表 key
  agentModelKey = StoreStorageKey.AgentStore;
  // info 渠道主表 key
  channelModelKey = StoreStorageKey.AgentChannelStore;
  // info 渠道任务订阅表 key
  taskModelKey = StoreStorageKey.AgentChannelTaskStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.initAgentTable();
      await this.initChannelTable();
      await this.initChannelTaskTable();
    });
  }

  // info 初始化建表（agent 表）
  private async initAgentTable(): Promise<void> {
    await this.create({
      name: this.agentModelKey,
      callback: (table) => {
        table.string('id').primary();
        table.string('name').notNullable();
        table.text('description').notNullable().defaultTo('');
        table.text('instructions').notNullable().defaultTo('');
        table.text('model').nullable();
        table.text('planModel').nullable();
        table.text('smallModel').nullable();
        table.text('mcps').notNullable().defaultTo('[]');
        table.text('disabledTools').notNullable().defaultTo('[]');
        table.text('configuration').notNullable().defaultTo('{}');
        table.integer('createdAt').notNullable();
        table.integer('updatedAt').notNullable();
        table.index(['name'], 'agent_name_idx');
      },
    });
  }

  // info 初始化建表（agent_channel 表）
  private async initChannelTable(): Promise<void> {
    await this.create({
      name: this.channelModelKey,
      callback: (table) => {
        table.string('id').primary();
        table.string('type').notNullable();
        table.string('name').notNullable();
        table.text('agentId').nullable();
        table.text('sessionId').nullable();
        table.text('workspace').notNullable().defaultTo('{}');
        table.text('config').notNullable();
        table.integer('isActive').notNullable().defaultTo(1);
        table.text('activeChatIds').notNullable().defaultTo('[]');
        table.text('permissionMode').nullable();
        table.integer('createdAt').notNullable();
        table.integer('updatedAt').notNullable();
        table.index(['agentId'], 'agent_channel_agent_id_idx');
        table.index(['type'], 'agent_channel_type_idx');
        table.index(['sessionId'], 'agent_channel_session_id_idx');
      },
    });
  }

  // info 初始化建表（agent_channel_task 表，依赖 agent_channel 先建）
  private async initChannelTaskTable(): Promise<void> {
    await this.create({
      name: this.taskModelKey,
      callback: (table) => {
        table
          .string('channelId')
          .notNullable()
          .references('id')
          .inTable(this.channelModelKey)
          .onDelete('CASCADE');
        table.string('taskId').notNullable();
        table.primary(['channelId', 'taskId']);
        table.index(['channelId'], 'agent_channel_task_channel_id_idx');
        table.index(['taskId'], 'agent_channel_task_task_id_idx');
      },
    });
  }

  // info DB 行 → AgentRow（JSON 文本反序列化）
  private rowToAgent(row: AgentDbRow): AgentRow {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      instructions: row.instructions,
      model: row.model,
      planModel: row.planModel,
      smallModel: row.smallModel,
      mcps: safeJsonParse<string[]>(row.mcps, []),
      disabledTools: safeJsonParse<string[]>(row.disabledTools, []),
      configuration: safeJsonParse<Record<string, unknown>>(row.configuration, {}),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  // info DB 行 → AgentChannelRow
  private rowToChannel(row: AgentChannelDbRow): AgentChannelRow {
    return {
      id: row.id,
      type: row.type,
      name: row.name,
      agentId: row.agentId,
      sessionId: row.sessionId,
      workspace: safeJsonParse<Record<string, unknown>>(row.workspace, {}),
      config: safeJsonParse<Record<string, unknown>>(row.config, {}),
      isActive: row.isActive === 1,
      activeChatIds: safeJsonParse<string[]>(row.activeChatIds, []),
      permissionMode: row.permissionMode,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  // info Agent 插入行 → DB 行（JSON 序列化 + 默认值 + 时间戳）
  private agentToDbRow(
    data: Omit<InsertAgentRow, 'createdAt' | 'updatedAt'>,
    now: number,
  ): AgentDbRow {
    return {
      id: data.id ?? uuidV4(),
      name: data.name,
      description: data.description ?? '',
      instructions: data.instructions ?? '',
      model: data.model ?? null,
      planModel: data.planModel ?? null,
      smallModel: data.smallModel ?? null,
      mcps: JSON.stringify(data.mcps ?? []),
      disabledTools: JSON.stringify(data.disabledTools ?? []),
      configuration: JSON.stringify(data.configuration ?? {}),
      createdAt: now,
      updatedAt: now,
    };
  }

  // info Agent 更新数据 → DB 更新字段（JSON 序列化 + 剔除 undefined）
  private agentUpdateToDb(
    data: Partial<Omit<InsertAgentRow, 'id' | 'createdAt' | 'updatedAt'>>,
    now: number,
  ): Record<string, unknown> {
    const clean = stripUndefined(data as Record<string, unknown>);
    const dbRow: Record<string, unknown> = { updatedAt: now };
    if (clean.name !== undefined) dbRow.name = clean.name;
    if (clean.description !== undefined) dbRow.description = clean.description;
    if (clean.instructions !== undefined) dbRow.instructions = clean.instructions;
    if (clean.model !== undefined) dbRow.model = clean.model;
    if (clean.planModel !== undefined) dbRow.planModel = clean.planModel;
    if (clean.smallModel !== undefined) dbRow.smallModel = clean.smallModel;
    if (clean.mcps !== undefined) dbRow.mcps = JSON.stringify(clean.mcps);
    if (clean.disabledTools !== undefined) {
      dbRow.disabledTools = JSON.stringify(clean.disabledTools);
    }
    if (clean.configuration !== undefined) {
      dbRow.configuration = JSON.stringify(clean.configuration);
    }
    return dbRow;
  }

  // info 渠道更新数据 → DB 更新字段（JSON 序列化 + boolean 转 0/1 + 剔除 undefined）
  private channelUpdateToDb(
    updates: Partial<Omit<AgentChannelRow, 'id' | 'createdAt'>>,
    now: number,
  ): Record<string, unknown> {
    const clean = stripUndefined(updates as Record<string, unknown>);
    const dbRow: Record<string, unknown> = { updatedAt: now };
    if (clean.type !== undefined) dbRow.type = clean.type;
    if (clean.name !== undefined) dbRow.name = clean.name;
    if (clean.agentId !== undefined) dbRow.agentId = clean.agentId;
    if (clean.sessionId !== undefined) dbRow.sessionId = clean.sessionId;
    if (clean.workspace !== undefined) dbRow.workspace = JSON.stringify(clean.workspace);
    if (clean.config !== undefined) dbRow.config = JSON.stringify(clean.config);
    if (clean.isActive !== undefined) dbRow.isActive = clean.isActive ? 1 : 0;
    if (clean.activeChatIds !== undefined) {
      dbRow.activeChatIds = JSON.stringify(clean.activeChatIds);
    }
    if (clean.permissionMode !== undefined) dbRow.permissionMode = clean.permissionMode;
    return dbRow;
  }

  // ──────────────── Agent CRUD ────────────────

  // info 创建 Agent（id 不传时自动生成 uuid）
  async createAgent(
    data: Omit<InsertAgentRow, 'createdAt' | 'updatedAt'>,
  ): Promise<AgentRow> {
    const now = +new Date();
    const dbRow = this.agentToDbRow(data, now);
    await this.insertSql({ name: this.agentModelKey, data: dbRow });
    const created = await this.getAgent(dbRow.id);
    if (!created) {
      throw new Error('创建 Agent 失败：数据库插入未返回数据');
    }
    return created;
  }

  // info 按 ID 获取 Agent（未命中返回 undefined）
  async getAgent(id: string): Promise<AgentRow | undefined> {
    const row = await this.getSqlById<AgentDbRow>({
      name: this.agentModelKey,
      where: ['id', id],
    });
    return row ? this.rowToAgent(row) : undefined;
  }

  // info 查看所有 Agent 列表
  async listAgents(): Promise<AgentRow[]> {
    const result = await this.querySql<AgentDbRow>({
      name: this.agentModelKey,
      page: 1,
      pageSize: 100000,
    });
    return result.list.map((row) => this.rowToAgent(row));
  }

  // info 更新 Agent（返回更新后的完整行，未命中返回 undefined）
  async updateAgent(
    id: string,
    data: Partial<Omit<InsertAgentRow, 'id' | 'createdAt' | 'updatedAt'>>,
  ): Promise<AgentRow | undefined> {
    const now = +new Date();
    const dbRow = this.agentUpdateToDb(data, now);
    const updated = await this.updateSql({
      name: this.agentModelKey,
      where: ['id', id],
      data: dbRow,
    });
    if (!updated) {
      return undefined;
    }
    return this.getAgent(id);
  }

  // info 删除 Agent（返回被删除的行，未命中返回 undefined）
  async deleteAgent(id: string): Promise<AgentRow | undefined> {
    const existing = await this.getAgent(id);
    if (!existing) {
      return undefined;
    }
    await this.deleteSql({ name: this.agentModelKey, where: ['id', id] });
    return existing;
  }

  // ──────────────── 渠道 CRUD ────────────────

  // info 创建渠道（含默认值填充）
  async createChannel(data: CreateChannelInput): Promise<AgentChannelRow> {
    const now = +new Date();
    const dbRow: AgentChannelDbRow = {
      id: uuidV4(),
      type: data.type,
      name: data.name,
      agentId: data.agentId ?? null,
      sessionId: data.sessionId ?? null,
      workspace: JSON.stringify(data.workspace ?? {}),
      config: JSON.stringify(data.config),
      isActive: data.isActive !== false ? 1 : 0,
      activeChatIds: JSON.stringify(data.activeChatIds ?? []),
      permissionMode: data.permissionMode ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await this.insertSql({ name: this.channelModelKey, data: dbRow });
    const created = await this.getChannel(dbRow.id);
    if (!created) {
      throw new Error('创建渠道失败：数据库插入未返回数据');
    }
    return created;
  }

  // info 根据 ID 获取渠道（未命中返回 undefined）
  async getChannel(id: string): Promise<AgentChannelRow | undefined> {
    const row = await this.getSqlById<AgentChannelDbRow>({
      name: this.channelModelKey,
      where: ['id', id],
    });
    return row ? this.rowToChannel(row) : undefined;
  }

  // info 查询渠道列表（支持按 agentId / type 过滤）
  async listChannels(filters?: ChannelListFilters): Promise<AgentChannelRow[]> {
    const andWhere: (string | number | boolean | number[])[][] = [];
    if (filters?.agentId) {
      andWhere.push(['agentId', filters.agentId]);
    }
    if (filters?.type) {
      andWhere.push(['type', filters.type]);
    }
    const result = await this.querySql<AgentChannelDbRow>({
      name: this.channelModelKey,
      andWhere,
      page: 1,
      pageSize: 100000,
    });
    return result.list.map((row) => this.rowToChannel(row));
  }

  // info 更新渠道（返回更新后的完整行，未命中返回 undefined）
  async updateChannel(
    id: string,
    updates: Partial<Omit<AgentChannelRow, 'id' | 'createdAt'>>,
  ): Promise<AgentChannelRow | undefined> {
    const now = +new Date();
    const dbRow = this.channelUpdateToDb(updates, now);
    const updated = await this.updateSql({
      name: this.channelModelKey,
      where: ['id', id],
      data: dbRow,
    });
    if (!updated) {
      return undefined;
    }
    return this.getChannel(id);
  }

  // info 删除渠道（返回被删除的行，未命中返回 undefined）
  async deleteChannel(id: string): Promise<AgentChannelRow | undefined> {
    const existing = await this.getChannel(id);
    if (!existing) {
      return undefined;
    }
    await this.deleteSql({ name: this.channelModelKey, where: ['id', id] });
    return existing;
  }

  // ──────────────── 任务订阅 ────────────────

  // info 订阅任务（已存在时幂等跳过）
  async subscribeToTask(channelId: string, taskId: string): Promise<void> {
    const exists = await this.querySql<AgentChannelTaskDbRow>({
      name: this.taskModelKey,
      select: ['channelId'],
      where: ['channelId', channelId],
      andWhere: [['taskId', taskId]],
      page: 1,
      pageSize: 1,
    });
    if (exists.list.length > 0) {
      return;
    }
    await this.insertSql({
      name: this.taskModelKey,
      data: { channelId, taskId },
    });
  }

  // info 取消订阅任务
  async unsubscribeFromTask(channelId: string, taskId: string): Promise<void> {
    await this.deleteSql({
      name: this.taskModelKey,
      where: ['channelId', channelId],
      andWhere: [['taskId', taskId]],
    });
  }

  // info 替换任务订阅列表（全量替换，事务保证原子性）
  async replaceTaskSubscriptions(
    channelId: string,
    taskIds: string[],
  ): Promise<void> {
    await this.transaction(async (trx) => {
      await trx(this.taskModelKey).where({ channelId }).del();
      if (taskIds.length > 0) {
        await trx(this.taskModelKey).insert(
          taskIds.map((taskId) => ({ channelId, taskId })),
        );
      }
    });
  }

  // info 获取订阅了指定任务的所有渠道
  async getSubscribedChannels(taskId: string): Promise<AgentChannelRow[]> {
    const subs = await this.querySql<AgentChannelTaskDbRow>({
      name: this.taskModelKey,
      select: ['channelId'],
      where: ['taskId', taskId],
      page: 1,
      pageSize: 100000,
    });
    const channelIds = [...new Set(subs.list.map((s) => s.channelId))];
    if (channelIds.length === 0) {
      return [];
    }
    const channels: AgentChannelRow[] = [];
    for (const channelId of channelIds) {
      const channel = await this.getChannel(channelId);
      if (channel) {
        channels.push(channel);
      }
    }
    return channels;
  }

  // info 获取渠道订阅的所有任务 ID
  async getSubscribedTasks(channelId: string): Promise<string[]> {
    const subs = await this.querySql<AgentChannelTaskDbRow>({
      name: this.taskModelKey,
      select: ['taskId'],
      where: ['channelId', channelId],
      page: 1,
      pageSize: 100000,
    });
    return subs.list.map((s) => s.taskId);
  }
}

// info 全局单例
export const agentStore = new AgentStoreClass();
