import { v4 as uuidV4 } from 'uuid';
import { BasicsModel } from '../../../nodeServer/store/basicsModel';
import type { PersistenceBackend } from './PersistenceBackend';
import type { Topic, TopicStatus, PersistentMessage, PersistentMessagePart } from './types';
import { aiLogger } from '../../../logger';
// info 落盘裁剪默认开启：超长字符串叶子裁剪、签名块原子保全
import {
  prepareContentForPersistence,
  prepareForPersistence,
  prepareMessageForPersistence,
} from '../persistTruncationCore';

// info Topic 表行结构（permissions 序列化为 JSON 文本）
interface TopicRow {
  // info Topic 唯一标识（UUID）
  id: string;
  // info 关联 assistantId
  assistantId: string;
  // info Feature 类型
  featureType: string;
  // info 标题（可空）
  title: string | null;
  // info 标题是否手动编辑（SQLite 0/1，兼容旧表不存在此列）
  isNameManuallyEdited?: number;
  // info 生命周期状态
  status: TopicStatus;
  // info 权限控制（JSON 字符串）
  permissions: string;
  // info 创建时间
  createdAt: number;
  // info 更新时间
  updatedAt: number;
  // info 排序键
  orderKey: string;
}

// info PersistentMessage 表行结构（parts/tokenUsage 序列化为 JSON 文本）
interface MessageRow {
  // info 消息唯一标识（UUID）
  id: string;
  // info 所属 Topic ID
  topicId: string;
  // info 父消息 ID（树形分支，可空）
  parentId: string | null;
  // info 兄弟分组 ID（多模型并行，可空）
  siblingsGroupId: string | null;
  // info 是否活跃分支（1 活跃，0 非活跃，默认 1）
  isActiveBranch: number;
  // info 角色
  role: string;
  // info 文本内容
  content: string;
  // info 附件 parts（JSON 字符串，可空）
  parts: string | null;
  // info 消息状态
  status: string;
  // info 模型 ID（可空）
  modelId: string | null;
  // info 创建时间
  createdAt: number;
  // info Token 用量（JSON 字符串，可空）
  tokenUsage: string | null;
  // info 首 Token 时间（可空）
  firstTokenAt: number | null;
  // info 完成时间（可空）
  completedAt: number | null;
  // info 消息 schema 版本（旧表默认 1，用于迁移判断）
  schemaVersion: number | null;
  // info 被压缩覆盖的时间戳（null=未被压缩；打标不删行）
  compactedAt: number | null;
}

// info 表名常量（使用字符串表名，避免改动 StoreStorageKey 枚举）
const TOPIC_TABLE = 'ai_topic_store';
const MESSAGE_TABLE = 'ai_persistent_message_store';

// info 全量加载用的分页上限（会话消息数远小于此值）
const LOAD_ALL_PAGE_SIZE = 100000;

// info 基于 SQLite（Knex）的 PersistenceBackend 实现
// info 替代 MemoryBackend 的内存 Map，Topic + PersistentMessage 落库持久化
// info 复用 BasicsModel 的 insertSql/querySql/updateSql/deleteSql/getSqlById/create
// info 不依赖 registerSqlCreate + invokeAll（SqliteBackend 在 KnexDatabase.connect 之后懒加载，注册的建表函数不会被执行），改为首次使用前主动建表
export class SqliteBackend extends BasicsModel implements PersistenceBackend {
  // info 标识是否已确保表存在（避免重复建表）
  private tablesEnsured = false;

  // info 主动确保 Topic + PersistentMessage 表存在
  // info 不依赖 registerSqlCreate + invokeAll（时序不一致），每次第一次请求前检查并创建
  // info 关键：tablesEnsured 只在 create 成功后才置为 true，失败时保持 false 以便下次重试
  // info 否则一旦迁移失败被吞错，后续调用直接 return，列永远不会补齐，导致 INSERT 报 "no column named xxx"
  private async ensureTables(): Promise<void> {
    if (this.tablesEnsured) return;

    // info Topic 表创建/迁移（含 isNameManuallyEdited 列迁移声明，旧表自动补列）
    try {
      await this.create({
        name: TOPIC_TABLE,
        callback: (table) => {
          table.string('id').primary();
          table.string('assistantId').notNullable();
          table.string('featureType').notNullable();
          table.string('title').nullable();
          table.integer('isNameManuallyEdited').nullable().defaultTo(0);
          table.string('status').notNullable();
          table.text('permissions').notNullable();
          table.integer('createdAt').notNullable();
          table.integer('updatedAt').notNullable();
          table.string('orderKey').notNullable();
        },
        // info 列迁移声明：旧表通过此定义自动补齐后续新增列，避免 "no column named xxx" 错误
        columns: [
          {
            // info 迁移用表名标识（与表名一致）
            name: TOPIC_TABLE,
            // info 标题是否手动编辑列
            columnName: 'isNameManuallyEdited',
            // info 列类型用于与既有列比对
            type: 'integer',
            // info 允许为空
            nullable: true,
            // info 列定义：旧表补列时的实际建列语句
            definition: (table) => {
              table.integer('isNameManuallyEdited').nullable().defaultTo(0);
            },
          },
        ],
      });
    } catch (err) {
      // info 迁移失败不吞错：记录日志且不标记 tablesEnsured，下次调用自动重试
      // info 不吞错是为了避免"列迁移失败 → tablesEnsured=true → 后续不再重试 → INSERT 永久失败"的死循环
      aiLogger.error('[SqliteBackend] Topic 表创建/迁移失败:', err);
      return;
    }

    // info PersistentMessage 表创建/迁移
    try {
      await this.create({
        name: MESSAGE_TABLE,
        callback: (table) => {
          table.string('id').primary();
          table.string('topicId').notNullable();
          table.string('parentId').nullable();
          table.string('siblingsGroupId').nullable();
          table.integer('isActiveBranch').notNullable().defaultTo(1);
          table.string('role').notNullable();
          table.text('content').notNullable();
          table.text('parts').nullable();
          table.string('status').notNullable();
          table.string('modelId').nullable();
          table.integer('createdAt').notNullable();
          table.text('tokenUsage').nullable();
          table.integer('firstTokenAt').nullable();
          table.integer('completedAt').nullable();
          table.integer('schemaVersion').nullable().defaultTo(1);
          table.integer('compactedAt').nullable();
        },
        // info 列迁移声明：后续新增列时在此 columns 数组追加声明，旧表自动补齐，避免 "no column named xxx"
        columns: [
          {
            // info 迁移用表名标识（与表名一致）
            name: MESSAGE_TABLE,
            // info schema 版本列
            columnName: 'schemaVersion',
            // info 列类型用于与既有列比对
            type: 'integer',
            // info 允许为空
            nullable: true,
            // info 列定义：旧表补列时的实际建列语句
            definition: (table) => {
              table.integer('schemaVersion').nullable().defaultTo(1);
            },
          },
          {
            // info 迁移用表名标识（与表名一致）
            name: MESSAGE_TABLE,
            // info 模型 ID 列（用于消息流图节点标签显示）
            columnName: 'modelId',
            // info 列类型用于与既有列比对
            type: 'string',
            // info 允许为空
            nullable: true,
            // info 列定义：旧表补列时的实际建列语句
            definition: (table) => {
              table.string('modelId').nullable();
            },
          },
          {
            // info 迁移用表名标识（与表名一致）
            name: MESSAGE_TABLE,
            // info 是否活跃分支列
            columnName: 'isActiveBranch',
            // info 列类型用于与既有列比对
            type: 'integer',
            // info 不允许为空
            nullable: false,
            // info 列定义：旧表补列时的实际建列语句
            definition: (table) => {
              table.integer('isActiveBranch').notNullable().defaultTo(1);
            },
          },
          {
            // info 迁移用表名标识（与表名一致）
            name: MESSAGE_TABLE,
            // info 被压缩覆盖时间戳列（打标不删行）
            columnName: 'compactedAt',
            // info 列类型用于与既有列比对
            type: 'integer',
            // info 允许为空
            nullable: true,
            // info 列定义：旧表补列时的实际建列语句
            definition: (table) => {
              table.integer('compactedAt').nullable();
            },
          },
        ],
      });
    } catch (err) {
      // info 同 Topic 表：迁移失败不吞错，不标记 tablesEnsured，下次重试
      aiLogger.error('[SqliteBackend] Message 表创建/迁移失败:', err);
      return;
    }

    // info 两张表均成功才标记为已就绪，确保后续 insertSql/querySql 不会因列缺失而失败
    this.tablesEnsured = true;
    aiLogger.info('[SqliteBackend] 表已就绪');
  }

  // info 生成唯一 ID（时间戳 + UUID，与 MemoryBackend 风格一致）
  private generateId(): string {
    return `${Date.now()}-${uuidV4()}`;
  }

  // info TopicRow → Topic（反序列化 permissions JSON）
  // info isNameManuallyEdited 兼容旧表无此列的情况（默认 false）
  private rowToTopic(row: TopicRow): Topic {
    return {
      id: row.id,
      assistantId: row.assistantId,
      featureType: row.featureType,
      title: row.title ?? undefined,
      isNameManuallyEdited: row.isNameManuallyEdited === 1,
      status: row.status,
      permissions: JSON.parse(row.permissions),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      orderKey: row.orderKey,
    };
  }

  // info MessageRow → PersistentMessage（反序列化 parts/tokenUsage JSON）
  private rowToMessage(row: MessageRow): PersistentMessage {
    return {
      id: row.id,
      topicId: row.topicId,
      parentId: row.parentId ?? undefined,
      siblingsGroupId: row.siblingsGroupId ?? undefined,
      isActiveBranch: row.isActiveBranch,
      role: row.role as PersistentMessage['role'],
      content: row.content,
      parts: row.parts ? JSON.parse(row.parts) : undefined,
      status: row.status as PersistentMessage['status'],
      modelId: row.modelId ?? undefined,
      createdAt: row.createdAt,
      tokenUsage: row.tokenUsage ? JSON.parse(row.tokenUsage) : undefined,
      firstTokenAt: row.firstTokenAt ?? undefined,
      completedAt: row.completedAt ?? undefined,
      schemaVersion: row.schemaVersion ?? undefined,
      compactedAt: row.compactedAt ?? undefined,
    };
  }

  // info 创建 Topic
  async createTopic(
    topic: Omit<Topic, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<Topic> {
    await this.ensureTables();
    const id = this.generateId();
    const now = Date.now();
    const row: TopicRow = {
      id,
      assistantId: topic.assistantId,
      featureType: topic.featureType,
      title: topic.title ?? null,
      isNameManuallyEdited: topic.isNameManuallyEdited ? 1 : 0,
      status: topic.status,
      permissions: JSON.stringify(topic.permissions),
      createdAt: now,
      updatedAt: now,
      orderKey: topic.orderKey,
    };
    await this.insertSql<TopicRow>({ name: TOPIC_TABLE, data: row });
    aiLogger.info(`[SqliteBackend] Topic 创建: id=${id}, featureType=${topic.featureType}`);
    return this.rowToTopic(row);
  }

  // info 获取 Topic（表不存在静默返回 null，避免初始化时序问题）
  async getTopic(topicId: string): Promise<Topic | null> {
    await this.ensureTables();
    try {
      const row = await this.getSqlById<TopicRow>({ name: TOPIC_TABLE, id: topicId });
      return row ? this.rowToTopic(row) : null;
    } catch {
      return null;
    }
  }

  // info 列出 Topic（按 featureType 过滤，默认排除已删除，按 orderKey 降序）
  // info 建表未完成时静默返回空列表（初始化时序安全）
  async listTopics(
    featureType: string,
    filter?: { status?: TopicStatus },
  ): Promise<Topic[]> {
    await this.ensureTables();
    try {
      const result = await this.querySql<TopicRow>({
        name: TOPIC_TABLE,
        where: ['featureType', featureType],
        orderBy: ['orderKey', 'desc'],
        page: 1,
        pageSize: LOAD_ALL_PAGE_SIZE,
      });

      const statusFilter = filter?.status;
      const rows = statusFilter
        ? result.list.filter((r) => r.status === statusFilter)
        : result.list.filter((r) => r.status !== 'deleted');

      return rows.map((r) => this.rowToTopic(r));
    } catch {
      return [];
    }
  }

  // info 更新 Topic（title/status/orderKey/isNameManuallyEdited）
  async updateTopic(
    topicId: string,
    patch: Partial<Pick<Topic, 'title' | 'status' | 'orderKey' | 'isNameManuallyEdited'>>,
  ): Promise<void> {
    await this.ensureTables();
    const data: Partial<TopicRow> = { updatedAt: Date.now() };
    if (patch.title !== undefined) data.title = patch.title;
    if (patch.status !== undefined) data.status = patch.status;
    if (patch.orderKey !== undefined) data.orderKey = patch.orderKey;
    if (patch.isNameManuallyEdited !== undefined) data.isNameManuallyEdited = patch.isNameManuallyEdited ? 1 : 0;
    await this.updateSql<Partial<TopicRow>>({ name: TOPIC_TABLE, id: topicId, data });
  }

  // info 删除 Topic（物理删除 Topic + 关联消息，事务保证原子性）
  async deleteTopic(topicId: string): Promise<void> {
    await this.ensureTables();
    await this.transaction(async (trx) => {
      await trx(MESSAGE_TABLE).where({ topicId }).del();
      await trx(TOPIC_TABLE).where({ id: topicId }).del();
    });
    aiLogger.info(`[SqliteBackend] Topic 已删除: id=${topicId}`);
  }

  // info 创建消息（msg.id 可选：渲染端透传 clientMessageId 时优先采用，冲突时回退生成 ID）
  async createMessage(
    msg: Omit<PersistentMessage, 'id' | 'createdAt'> & { id?: string; createdAt?: number },
  ): Promise<PersistentMessage> {
    await this.ensureTables();
    let id = msg.id ?? this.generateId();
    if (msg.id) {
      const existing = await this.getMessage(msg.id);
      if (existing) {
        aiLogger.warn(`[SqliteBackend] clientMessageId 冲突，回退生成 ID: ${msg.id}`);
        id = this.generateId();
      }
    }
    const now = msg.createdAt ?? Date.now();
    // info 落盘前裁剪正文与 parts：超长字符串截断，签名/图片块原子保全
    const prepared = prepareMessageForPersistence({ content: msg.content, parts: msg.parts });
    const row: MessageRow = {
      id,
      topicId: msg.topicId,
      parentId: msg.parentId ?? null,
      siblingsGroupId: msg.siblingsGroupId ?? null,
      isActiveBranch: msg.isActiveBranch ?? 1,
      role: msg.role,
      content: prepared.content,
      parts: prepared.parts ? JSON.stringify(prepared.parts) : null,
      status: msg.status,
      modelId: msg.modelId ?? null,
      createdAt: now,
      tokenUsage: msg.tokenUsage ? JSON.stringify(msg.tokenUsage) : null,
      firstTokenAt: msg.firstTokenAt ?? null,
      completedAt: msg.completedAt ?? null,
      schemaVersion: msg.schemaVersion ?? null,
      compactedAt: msg.compactedAt ?? null,
    };
    await this.insertSql<MessageRow>({ name: MESSAGE_TABLE, data: row });
    return this.rowToMessage(row);
  }

  // info 更新消息（content/status/modelId/parts/tokenUsage/firstTokenAt/completedAt/schemaVersion/siblingsGroupId/isActiveBranch）
  async updateMessage(
    messageId: string,
    patch: Partial<
      Pick<
        PersistentMessage,
        'content' | 'status' | 'modelId' | 'parts' | 'tokenUsage' | 'firstTokenAt' | 'completedAt' | 'schemaVersion' | 'siblingsGroupId' | 'isActiveBranch'
      >
    >,
  ): Promise<void> {
    await this.ensureTables();
    const data: Partial<MessageRow> = {};
    if (patch.content !== undefined) data.content = prepareContentForPersistence(patch.content);
    if (patch.status !== undefined) data.status = patch.status;
    if (patch.modelId !== undefined) data.modelId = patch.modelId;
    if (patch.parts !== undefined) data.parts = JSON.stringify(prepareForPersistence(patch.parts));
    if (patch.tokenUsage !== undefined) data.tokenUsage = JSON.stringify(patch.tokenUsage);
    if (patch.firstTokenAt !== undefined) data.firstTokenAt = patch.firstTokenAt;
    if (patch.completedAt !== undefined) data.completedAt = patch.completedAt;
    if (patch.schemaVersion !== undefined) data.schemaVersion = patch.schemaVersion;
    if (patch.siblingsGroupId !== undefined) data.siblingsGroupId = patch.siblingsGroupId;
    if (patch.isActiveBranch !== undefined) data.isActiveBranch = patch.isActiveBranch;
    await this.updateSql<Partial<MessageRow>>({ name: MESSAGE_TABLE, id: messageId, data });
  }

  // info 获取消息
  async getMessage(messageId: string): Promise<PersistentMessage | null> {
    await this.ensureTables();
    const row = await this.getSqlById<MessageRow>({ name: MESSAGE_TABLE, id: messageId });
    return row ? this.rowToMessage(row) : null;
  }

  async deleteMessage(messageId: string): Promise<void> {
    await this.ensureTables();
    const target = await this.getMessage(messageId);
    if (!target) return;
    const allRows = await this.listMessages(target.topicId);
    const childIds = allRows
      .filter((r) => r.parentId === messageId)
      .map((r) => r.id);
    await this.transaction(async (trx) => {
      for (const childId of childIds) {
        await trx<MessageRow>(MESSAGE_TABLE)
          .where({ id: childId })
          .update({ parentId: target.parentId ?? null });
      }
      await trx<MessageRow>(MESSAGE_TABLE).where({ id: messageId }).del();
    });
  }

  // info 列出消息（按 topicId 过滤，可选 parentId/siblingsGroupId 过滤，按 createdAt 升序）
  async listMessages(
    topicId: string,
    filter?: { parentId?: string; siblingsGroupId?: string },
  ): Promise<PersistentMessage[]> {
    await this.ensureTables();
    try {
      const result = await this.querySql<MessageRow>({
        name: MESSAGE_TABLE,
        where: ['topicId', topicId],
        orderBy: ['createdAt', 'asc'],
        page: 1,
        pageSize: LOAD_ALL_PAGE_SIZE,
      });

      let rows = result.list;
      if (filter?.parentId) {
        rows = rows.filter((r) => r.parentId === filter.parentId);
      }
      if (filter?.siblingsGroupId) {
        rows = rows.filter((r) => r.siblingsGroupId === filter.siblingsGroupId);
      }

      return rows.map((r) => this.rowToMessage(r));
    } catch {
      return [];
    }
  }

  // info 查找所有 pending 状态消息（崩溃恢复用）
  async findPendingMessages(): Promise<string[]> {
    await this.ensureTables();
    try {
      const result = await this.querySql<MessageRow>({
        name: MESSAGE_TABLE,
        where: ['status', 'pending'],
        page: 1,
        pageSize: LOAD_ALL_PAGE_SIZE,
      });
      return result.list.map((m) => m.id);
    } catch {
      return [];
    }
  }

  // info 标记消息为 error 状态（崩溃恢复用）
  async markMessagesError(messageIds: string[]): Promise<void> {
    await this.ensureTables();
    for (const id of messageIds) {
      try {
        await this.updateSql<Partial<MessageRow>>({
          name: MESSAGE_TABLE,
          id,
          data: { status: 'error' },
        });
      } catch {
        // info 单条失败不影响其他
      }
    }
    if (messageIds.length > 0) {
      aiLogger.info(`[SqliteBackend] 崩溃恢复: ${messageIds.length} 条 pending 消息已标记为 error`);
    }
  }

  // info 标记消息已被压缩覆盖（打标不删行，原文仍可回看）
  async markMessagesCompacted(messageIds: string[], at: number): Promise<void> {
    await this.ensureTables();
    if (messageIds.length === 0) {
      return;
    }
    // info 单条失败不影响其他（与 markMessagesError 相同容错）
    for (const id of messageIds) {
      try {
        await this.updateSql<Partial<MessageRow>>({
          name: MESSAGE_TABLE,
          id,
          data: { compactedAt: at },
        });
      } catch {
        // info 单条失败不影响其他
      }
    }
    aiLogger.info(`[SqliteBackend] 压缩打标: ${messageIds.length} 条消息已标记为被压缩覆盖`);
  }

  // info 创建兄弟分支消息（事务保证原子性）
  // info 以 sourceId 为父消息，新建一条同一父节点下的分支消息
  async createSibling(
    sourceId: string,
    options?: { content?: string; parts?: PersistentMessagePart[] },
  ): Promise<PersistentMessage> {
    await this.ensureTables();
    const source = await this.getMessage(sourceId);
    if (!source) throw new Error(`Message ${sourceId} not found`);

    // info 分配/继承 siblingsGroupId
    let siblingsGroupId = source.siblingsGroupId;
    if (!siblingsGroupId || siblingsGroupId === '0') {
      siblingsGroupId = Date.now().toString();
    }

    // info 创建新消息（继承源消息的 role、topicId、parentId）
    const id = this.generateId();
    const now = Date.now();
    // info 落盘前裁剪正文与 parts，与 createMessage 同口径
    const prepared = prepareMessageForPersistence({
      content: options?.content ?? source.content,
      parts: options?.parts ?? source.parts,
    });
    const row: MessageRow = {
      id,
      topicId: source.topicId,
      parentId: source.parentId ?? null,
      siblingsGroupId,
      isActiveBranch: 1,
      role: source.role,
      content: prepared.content,
      parts: prepared.parts ? JSON.stringify(prepared.parts) : null,
      status: 'pending',
      modelId: source.modelId ?? null,
      createdAt: now,
      tokenUsage: null,
      firstTokenAt: null,
      completedAt: null,
      schemaVersion: null,
      compactedAt: null,
    };

    // info 事务：插入新消息 + 回填源消息 siblingsGroupId + 源行及其子孙行标记为非活跃
    // info 级联停用子孙行（fork 语义）：保证活跃路径唯一，历史取数不混入旧分支
    const allRows = await this.listMessages(source.topicId);
    const childrenByParent = new Map<string, string[]>();
    for (const r of allRows) {
      if (r.parentId) {
        const arr = childrenByParent.get(r.parentId) ?? [];
        arr.push(r.id);
        childrenByParent.set(r.parentId, arr);
      }
    }
    const descendantIds: string[] = [];
    const queue = [sourceId];
    while (queue.length > 0) {
      const pid = queue.shift() as string;
      for (const childId of childrenByParent.get(pid) ?? []) {
        if (!descendantIds.includes(childId)) {
          descendantIds.push(childId);
          queue.push(childId);
        }
      }
    }

    await this.transaction(async (trx) => {
      await trx<MessageRow>(MESSAGE_TABLE).insert(row);
      if (!source.siblingsGroupId || source.siblingsGroupId === '0') {
        await trx<MessageRow>(MESSAGE_TABLE)
          .where({ id: sourceId })
          .update({ siblingsGroupId });
      }
      await trx<MessageRow>(MESSAGE_TABLE)
        .where({ id: sourceId })
        .update({ isActiveBranch: 0 });
      if (descendantIds.length > 0) {
        await trx<MessageRow>(MESSAGE_TABLE)
          .whereIn('id', descendantIds)
          .update({ isActiveBranch: 0 });
      }
    });

    return this.rowToMessage(row);
  }

  // info 设置活跃分支（事务保证原子性）
  // info 将指定 topic 下的某个节点设为当前活跃分支路径，返回该路径上的所有消息
  async setActiveBranch(topicId: string, nodeId: string): Promise<PersistentMessage[]> {
    await this.ensureTables();

    // info 查询从 nodeId 到根的路径
    const path: PersistentMessage[] = [];
    let currentId: string | null = nodeId;
    while (currentId) {
      const msg = await this.getMessage(currentId);
      if (!msg) break;
      path.unshift(msg);
      currentId = msg.parentId ?? null;
    }

    const pathIds = path.map((m) => m.id);

    // info 事务：先全部置 0，再批量将路径上的消息置 1
    await this.transaction(async (trx) => {
      await trx<MessageRow>(MESSAGE_TABLE)
        .where({ topicId })
        .update({ isActiveBranch: 0 });

      if (pathIds.length > 0) {
        // info 批量更新，避免逐条 UPDATE 的 N 次数据库往返
        await trx<MessageRow>(MESSAGE_TABLE)
          .whereIn('id', pathIds)
          .update({ isActiveBranch: 1 });
      }
    });

    return path;
  }

  // info 按兄弟分组 ID 列出消息
  // info 查询同一 siblingsGroupId 下的所有消息，按 createdAt 升序排列
  async listMessagesBySiblingsGroupId(siblingsGroupId: string): Promise<PersistentMessage[]> {
    await this.ensureTables();
    try {
      const result = await this.querySql<MessageRow>({
        name: MESSAGE_TABLE,
        where: ['siblingsGroupId', siblingsGroupId],
        orderBy: ['createdAt', 'asc'],
        page: 1,
        pageSize: LOAD_ALL_PAGE_SIZE,
      });
      return result.list.map((r) => this.rowToMessage(r));
    } catch {
      return [];
    }
  }
}