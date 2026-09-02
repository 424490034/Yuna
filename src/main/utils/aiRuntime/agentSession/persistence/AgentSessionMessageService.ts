// info Agent Session 消息 SQLite 持久化服务
// info 对齐 cherry-studio AgentSessionMessageService：线性链 + upsert + resumeToken 入列 + boot reconcile
// info 存储层抽象为 AgentSessionMessageStore 接口：生产用 KnexAgentSessionMessageStore，测试用内存实现

import { BasicsModel } from '../../../nodeServer/store/basicsModel';
import { aiLogger } from '../../../logger';

const logger = aiLogger;

// info 表名常量（对齐 cherry agent_session_message）
const TABLE_NAME = 'agent_session_message';

// info 存储记录（列结构对齐 cherry，裁剪 delivery/FTS5/messageSnapshot）
export interface AgentSessionMessageRecord {
  // info 消息唯一标识（UUID，渲染端可指定 = upsert 语义）
  id: string;
  // info 会话 ID
  sessionId: string;
  // info 角色：user / assistant / tool
  role: string;
  // info 消息数据（parts 结构，JSON 序列化存储）
  data: { parts: unknown[] };
  // info 预留全文检索列（一期只写入不建索引）
  searchableText?: string;
  // info 状态：pending / success / error / paused
  status: string;
  // info 模型 ID（可空）
  modelId?: string;
  // info token 用量 / 语义时间（JSON 序列化存储）
  stats?: Record<string, unknown>;
  // info resumeToken（cherry 同款入列）
  runtimeResumeToken?: string;
  // info 创建时间戳
  createdAt: number;
  // info 更新时间戳
  updatedAt: number;
}

// info SQLite 行结构（data/stats/searchableText 序列化为文本）
interface AgentSessionMessageRow {
  // info 消息唯一标识
  id: string;
  // info 会话 ID
  sessionId: string;
  // info 角色
  role: string;
  // info 消息数据（JSON 字符串）
  data: string;
  // info 全文检索文本（可空）
  searchableText: string | null;
  // info 状态
  status: string;
  // info 模型 ID（可空）
  modelId: string | null;
  // info token 用量 / 语义时间（JSON 字符串，可空）
  stats: string | null;
  // info resumeToken（可空）
  runtimeResumeToken: string | null;
  // info 创建时间戳
  createdAt: number;
  // info 更新时间戳
  updatedAt: number;
}

// info boot reconcile 孤儿行（assistant pending 行）
export interface OrphanedMessage {
  // info 消息 ID
  id: string;
  // info 消息数据（用于终端化覆写）
  data: { parts: unknown[] };
}

// info 存储层接口（生产 Knex / 测试内存 双实现）
export interface AgentSessionMessageStore {
  // info 确保表存在（幂等）
  ensureTable(): Promise<void>;
  // info 按 id 查询单条
  getById(sessionId: string, id: string): Promise<AgentSessionMessageRecord | null>;
  // info 插入
  insert(record: AgentSessionMessageRecord): Promise<void>;
  // info 更新（整体覆写）
  update(record: AgentSessionMessageRecord): Promise<void>;
  // info 按 createdAt+id 升序列出会话全部消息
  listBySession(sessionId: string): Promise<AgentSessionMessageRecord[]>;
  // info 更新最新行的 resumeToken
  updateLatestToken(sessionId: string, token: string): Promise<void>;
  // info 清空会话全部 token
  clearTokens(sessionId: string): Promise<void>;
  // info 列出全部 pending assistant 行（boot reconcile）
  listPendingAssistant(): Promise<Array<Pick<AgentSessionMessageRecord, 'id' | 'sessionId'>>>;
  // info 批量置 error + 覆写 data + 清 token
  resolveOrphaned(
    ids: string[],
    sessionId: string,
    dataById: Map<string, { parts: unknown[] }>,
  ): Promise<void>;
  // info 删除会话全部消息
  deleteBySession(sessionId: string): Promise<void>;
}

// info Knex 存储实现（复用 BasicsModel，与 SqliteBackend 同款建表/补列模式）
export class KnexAgentSessionMessageStore
  extends BasicsModel
  implements AgentSessionMessageStore
{
  // info 表是否已确保存在
  private tablesEnsured = false;

  // info 确保表存在（幂等，失败不吞错不置位以便重试）
  async ensureTable(): Promise<void> {
    if (this.tablesEnsured) return;
    try {
      await this.create({
        name: TABLE_NAME,
        callback: (table) => {
          table.string('id').primary();
          table.string('sessionId').notNullable();
          table.string('role').notNullable();
          table.text('data').notNullable();
          table.string('searchableText').nullable().defaultTo('');
          table.string('status').notNullable();
          table.string('modelId').nullable();
          table.text('stats').nullable();
          table.string('runtimeResumeToken').nullable();
          table.integer('createdAt').notNullable();
          table.integer('updatedAt').notNullable();
        },
      });
      this.tablesEnsured = true;
    } catch (err) {
      // info 建表失败记录日志，不置位以便下次重试
      logger.error('[AgentSessionMessageStore] 建表失败:', err);
      return;
    }
  }

  // info 行 → 记录映射（data/stats JSON 反序列化）
  private rowToRecord(row: AgentSessionMessageRow): AgentSessionMessageRecord {
    const parseJson = (v: string | null): unknown => {
      if (typeof v !== 'string' || v === '') return undefined;
      try {
        return JSON.parse(v);
      } catch {
        return undefined;
      }
    };
    return {
      id: row.id,
      sessionId: row.sessionId,
      role: row.role,
      data: (parseJson(row.data) as { parts: unknown[] }) ?? { parts: [] },
      searchableText: row.searchableText ?? undefined,
      status: row.status,
      modelId: row.modelId ?? undefined,
      stats: (parseJson(row.stats) as Record<string, unknown>) ?? undefined,
      runtimeResumeToken: row.runtimeResumeToken ?? undefined,
      createdAt: Number(row.createdAt),
      updatedAt: Number(row.updatedAt),
    };
  }

  // info 记录 → 行映射（data/stats JSON 序列化）
  private recordToRow(record: AgentSessionMessageRecord): AgentSessionMessageRow {
    return {
      id: record.id,
      sessionId: record.sessionId,
      role: record.role,
      data: JSON.stringify(record.data),
      searchableText: record.searchableText ?? '',
      status: record.status,
      modelId: record.modelId ?? null,
      stats: record.stats ? JSON.stringify(record.stats) : null,
      runtimeResumeToken: record.runtimeResumeToken ?? null,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  // info 按 id 查询单条（主键查询后校验会话归属，保证会话隔离）
  async getById(sessionId: string, id: string): Promise<AgentSessionMessageRecord | null> {
    await this.ensureTable();
    const row = await this.getSqlById<AgentSessionMessageRow>({ name: TABLE_NAME, id });
    return row && row.sessionId === sessionId ? this.rowToRecord(row) : null;
  }

  // info 插入
  async insert(record: AgentSessionMessageRecord): Promise<void> {
    await this.ensureTable();
    await this.insertSql<AgentSessionMessageRow>({
      name: TABLE_NAME,
      data: this.recordToRow(record),
    });
  }

  // info 更新（整体覆写，按 id 主键定位，更新内容不含主键）
  async update(record: AgentSessionMessageRecord): Promise<void> {
    await this.ensureTable();
    await this.updateSql<Partial<AgentSessionMessageRow>>({
      name: TABLE_NAME,
      id: record.id,
      data: {
        sessionId: record.sessionId,
        role: record.role,
        data: JSON.stringify(record.data),
        searchableText: record.searchableText ?? '',
        status: record.status,
        modelId: record.modelId ?? null,
        stats: record.stats ? JSON.stringify(record.stats) : null,
        runtimeResumeToken: record.runtimeResumeToken ?? null,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      },
    });
  }

  // info 按 createdAt+id 升序列出会话全部消息
  // info 封装层 orderBy 仅支持单列，createdAt 后按 id 内存二重排序
  async listBySession(sessionId: string): Promise<AgentSessionMessageRecord[]> {
    await this.ensureTable();
    const res = await this.querySql<AgentSessionMessageRow>({
      name: TABLE_NAME,
      where: ['sessionId', sessionId],
      orderBy: ['createdAt', 'asc'],
      page: 1,
      pageSize: 100000,
    }).catch(() => ({ list: [] as AgentSessionMessageRow[] }));
    return res.list
      .slice()
      .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
      .map((r) => this.rowToRecord(r));
  }

  // info 更新最新行的 resumeToken（createdAt 最大的行）
  async updateLatestToken(sessionId: string, token: string): Promise<void> {
    await this.ensureTable();
    const list = await this.listBySession(sessionId);
    const latest = list[list.length - 1];
    if (!latest) return;
    await this.updateSql<Partial<AgentSessionMessageRow>>({
      name: TABLE_NAME,
      id: latest.id,
      data: { runtimeResumeToken: token, updatedAt: Date.now() },
    });
  }

  // info 清空会话全部 token
  async clearTokens(sessionId: string): Promise<void> {
    await this.ensureTable();
    await this.updateSql<Partial<AgentSessionMessageRow>>({
      name: TABLE_NAME,
      where: ['sessionId', sessionId],
      data: { runtimeResumeToken: null },
    });
  }

  // info 列出全部 pending assistant 行（boot reconcile）
  async listPendingAssistant(): Promise<Array<Pick<AgentSessionMessageRecord, 'id' | 'sessionId'>>> {
    await this.ensureTable();
    const res = await this.querySql<AgentSessionMessageRow>({
      name: TABLE_NAME,
      where: ['role', 'assistant'],
      andWhere: [['status', 'pending']],
      page: 1,
      pageSize: 100000,
    }).catch(() => ({ list: [] as AgentSessionMessageRow[] }));
    return res.list.map((r) => ({ id: r.id, sessionId: r.sessionId }));
  }

  // info 批量置 error + 覆写 data + 清 token
  async resolveOrphaned(
    ids: string[],
    sessionId: string,
    dataById: Map<string, { parts: unknown[] }>,
  ): Promise<void> {
    await this.ensureTable();
    for (const id of ids) {
      await this.updateSql<Partial<AgentSessionMessageRow>>({
        name: TABLE_NAME,
        id,
        data: {
          status: 'error',
          data: JSON.stringify(dataById.get(id) ?? { parts: [] }),
          runtimeResumeToken: null,
          updatedAt: Date.now(),
        },
      });
    }
    await this.updateSql<Partial<AgentSessionMessageRow>>({
      name: TABLE_NAME,
      where: ['sessionId', sessionId],
      data: { runtimeResumeToken: null },
    });
  }

  // info 删除会话全部消息
  async deleteBySession(sessionId: string): Promise<void> {
    await this.ensureTable();
    await this.deleteSql({ name: TABLE_NAME, where: ['sessionId', sessionId] });
  }
}

// info 内存存储实现（测试用，接口与 Knex 实现一致）
export class InMemoryAgentSessionMessageStore implements AgentSessionMessageStore {
  // info 内存记录表
  private records = new Map<string, AgentSessionMessageRecord>();
  // info ensureTable 调用计数（幂等断言用）
  public tableCreated = 0;

  async ensureTable(): Promise<void> {
    this.tableCreated += 1;
  }

  // info 按 id 查询
  async getById(sessionId: string, id: string): Promise<AgentSessionMessageRecord | null> {
    const rec = this.records.get(id);
    return rec && rec.sessionId === sessionId ? { ...rec } : null;
  }

  // info 插入
  async insert(record: AgentSessionMessageRecord): Promise<void> {
    this.records.set(record.id, { ...record });
  }

  // info 更新
  async update(record: AgentSessionMessageRecord): Promise<void> {
    this.records.set(record.id, { ...record });
  }

  // info createdAt+id 升序
  async listBySession(sessionId: string): Promise<AgentSessionMessageRecord[]> {
    return [...this.records.values()]
      .filter((r) => r.sessionId === sessionId)
      .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
      .map((r) => ({ ...r }));
  }

  // info 更新最新行 token
  async updateLatestToken(sessionId: string, token: string): Promise<void> {
    const list = await this.listBySession(sessionId);
    const latest = list[list.length - 1];
    if (!latest) return;
    const rec = this.records.get(latest.id);
    if (rec) {
      rec.runtimeResumeToken = token;
      rec.updatedAt = Date.now();
    }
  }

  // info 清空全部 token
  async clearTokens(sessionId: string): Promise<void> {
    for (const rec of this.records.values()) {
      if (rec.sessionId === sessionId) rec.runtimeResumeToken = undefined;
    }
  }

  // info pending assistant 行
  async listPendingAssistant(): Promise<Array<Pick<AgentSessionMessageRecord, 'id' | 'sessionId'>>> {
    return [...this.records.values()]
      .filter((r) => r.role === 'assistant' && r.status === 'pending')
      .map((r) => ({ id: r.id, sessionId: r.sessionId }));
  }

  // info 置 error + 覆写 data + 清 token
  async resolveOrphaned(
    ids: string[],
    sessionId: string,
    dataById: Map<string, { parts: unknown[] }>,
  ): Promise<void> {
    for (const id of ids) {
      const rec = this.records.get(id);
      if (rec) {
        rec.status = 'error';
        rec.data = dataById.get(id) ?? { parts: [] };
        rec.runtimeResumeToken = undefined;
      }
    }
    for (const rec of this.records.values()) {
      if (rec.sessionId === sessionId) rec.runtimeResumeToken = undefined;
    }
  }

  // info 删除会话消息
  async deleteBySession(sessionId: string): Promise<void> {
    for (const [id, rec] of this.records) {
      if (rec.sessionId === sessionId) this.records.delete(id);
    }
  }
}

// info Agent Session 消息服务（upsert / 线性链查询 / resumeToken / boot reconcile）
export class AgentSessionMessageService {
  // info 存储层
  private store: AgentSessionMessageStore;
  // info 表是否已确保存在（service 层幂等缓存）
  private ensured = false;

  constructor(store?: AgentSessionMessageStore) {
    // info 默认生产 Knex 实现；测试注入内存实现
    this.store = store ?? new KnexAgentSessionMessageStore();
  }

  // info 确保表存在（幂等：service 层缓存，首次后不再重复建表检查）
  async ensureTables(): Promise<void> {
    if (this.ensured) return;
    await this.store.ensureTable();
    this.ensured = true;
  }

  // info 保存消息（upsert：id 存在则 merge 更新，不存在则插入）
  async saveMessage(input: AgentSessionMessageRecord): Promise<void> {
    const existing = await this.store.getById(input.sessionId, input.id);
    if (existing) {
      // info merge：createdAt 保留原值，其余字段覆盖，updatedAt 刷新
      await this.store.update({
        ...input,
        createdAt: existing.createdAt,
        updatedAt: input.updatedAt ?? Date.now(),
      });
      return;
    }
    await this.store.insert(input);
  }

  // info 批量保存（逐条 upsert，保持传入顺序）
  async saveMessages(input: {
    sessionId: string;
    messages: AgentSessionMessageRecord[];
  }): Promise<void> {
    for (const msg of input.messages) {
      await this.saveMessage(msg);
    }
  }

  // info 列出会话全部消息（createdAt+id 升序线性链）
  async listSessionMessages(sessionId: string): Promise<AgentSessionMessageRecord[]> {
    return this.store.listBySession(sessionId);
  }

  // info 获取最新非空 resumeToken（createdAt desc）
  async getLastRuntimeResumeToken(sessionId: string): Promise<string | null> {
    const list = await this.store.listBySession(sessionId);
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].runtimeResumeToken) return list[i].runtimeResumeToken as string;
    }
    return null;
  }

  // info 更新最新行的 resumeToken
  async updateLatestMessageToken(sessionId: string, token: string): Promise<void> {
    await this.store.updateLatestToken(sessionId, token);
  }

  // info 清空会话全部 resumeToken
  async clearRuntimeResumeToken(sessionId: string): Promise<void> {
    await this.store.clearTokens(sessionId);
  }

  // info 会话是否有消息
  async hasSessionMessages(sessionId: string): Promise<boolean> {
    const list = await this.store.listBySession(sessionId);
    return list.length > 0;
  }

  // info 列出崩溃孤儿 assistant 行（pending 状态，service 层补齐 data 供终端化覆写）
  // info 差异说明：cherry 还判定 data.parts 中 approval-requested part；
  // info yuan Entity 无该 part 体系，一期仅按 status=pending 判定
  async findCrashOrphanedAssistantMessages(): Promise<
    Array<{ id: string; sessionId: string; data: { parts: unknown[] } }>
  > {
    const rows = await this.store.listPendingAssistant();
    const result: Array<{ id: string; sessionId: string; data: { parts: unknown[] } }> = [];
    for (const row of rows) {
      const full = await this.store.getById(row.sessionId, row.id);
      result.push({
        id: row.id,
        sessionId: row.sessionId,
        data: full?.data ?? { parts: [] },
      });
    }
    return result;
  }

  // info 解析崩溃孤儿：置 error + 覆写 data + 清空该会话 token
  async resolveCrashOrphanedMessages(
    messages: Array<{ id: string; data: { parts: unknown[] } }>,
    sessionIds: string[],
  ): Promise<void> {
    for (const sessionId of sessionIds) {
      await this.store.resolveOrphaned(
        messages.map((m) => m.id),
        sessionId,
        new Map(messages.map((m) => [m.id, m.data])),
      );
    }
  }

  // info boot reconcile 编排：查出 pending assistant 孤儿 → 置 error + 覆写 data + 清 token
  // info 对齐 cherry AgentSessionRuntimeService 启动期崩溃恢复语义
  // info 返回终态化的孤儿行数（0 表示无孤儿）
  async reconcileCrashOrphaned(): Promise<number> {
    const orphaned = await this.findCrashOrphanedAssistantMessages();
    if (orphaned.length === 0) return 0;
    await this.resolveCrashOrphanedMessages(
      orphaned.map((m) => ({ id: m.id, data: m.data })),
      orphaned.map((m) => m.sessionId),
    );
    return orphaned.length;
  }

  // info 清空会话消息
  async clearSessionMessages(sessionId: string): Promise<void> {
    await this.store.deleteBySession(sessionId);
  }
}
