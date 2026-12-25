import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import {
  AIKnowledgeModel,
  AIKnowledgeItem,
  AIKnowledgeChunk,
} from '../../types/ai/knowledgeType';
import type {
  KnowledgeSearchMode,
  KnowledgeStatus,
  ChunkStrategy,
  KnowledgeWritebackPolicy,
} from '../../types/ai/knowledgeType';
import type { ILifecycle } from '../../../../../shared/types/lifecycle';
import { aiLogger } from '../../../logger';

// info 早期的相似度阈值默认值：与余弦相似度量纲不符，会把相关结果一并误杀
const LEGACY_DEFAULT_THRESHOLD = 0.5;

// info 知识库新建时的 RAG 默认值
// info threshold 为 0 表示不做阈值过滤（仅向量模式按相似度过滤，见 KnowledgeSearchService）
const RAG_DEFAULTS = {
  chunkSize: 1024,
  chunkOverlap: 200,
  chunkStrategy: 'structured' as const,
  threshold: 0,
  documentCount: 10,
  searchMode: 'hybrid' as const,
  hybridAlpha: 0.7,
  fileProcessorId: 'auto' as const,
  status: 'completed' as const,
};

// info 创建知识库的入参类型（RAG 字段可选，由存储层填充默认值）
export type CreateKnowledgeData = {
  name: string;
  description?: string;
  rootPath: string;
  chunkSize?: number;
  chunkOverlap?: number;
  chunkStrategy?: ChunkStrategy;
  chunkSeparator?: string;
  embeddingModelId?: string;
  dimensions?: number;
  rerankModelId?: string;
  threshold?: number;
  documentCount?: number;
  searchMode?: KnowledgeSearchMode;
  hybridAlpha?: number;
  fileProcessorId?: string;
  status?: KnowledgeStatus;
  error?: string;
  groupId?: string;
  /** 知识回写补充要求 */
  extractionInstructions?: string;
  /** 每库专用回写模型 provider（与 writebackModel 成对） */
  writebackProvider?: string;
  /** 每库专用回写模型 ID（与 writebackProvider 成对） */
  writebackModel?: string;
  /** 库级回写策略覆盖 */
  writebackPolicy?: KnowledgeWritebackPolicy;
};

class AIKnowledgeStoreClass extends ListModel implements ILifecycle {
  modelKey = StoreStorageKey.AIKnowledgeStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  // info 生命周期：销毁资源，清理注册的回调
  async destroy(): Promise<void> {
    // info AIKnowledgeStore 使用 KnexDatabase 全局连接，由主进程统一管理关闭
    // info 此处仅清理实例级状态，无需关闭数据库连接
  }

  async init() {
    // info 知识库主表创建/迁移
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('name').nullable();
        table.string('description').nullable();
        table.string('rootPath').notNullable();
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();

        // info RAG 分块配置
        table.integer('chunkSize').notNullable().defaultTo(1024);
        table.integer('chunkOverlap').notNullable().defaultTo(200);
        table.string('chunkStrategy').notNullable().defaultTo('structured');
        table.string('chunkSeparator').nullable();

        // info RAG 嵌入配置
        table.string('embeddingModelId').nullable();
        table.integer('dimensions').nullable();

        // info RAG 检索配置
        table.string('rerankModelId').nullable();
        table.float('threshold').notNullable().defaultTo(0);
        table.integer('documentCount').notNullable().defaultTo(10);
        table.string('searchMode').notNullable().defaultTo('hybrid');
        table.float('hybridAlpha').notNullable().defaultTo(0.7);

        // info 知识库状态
        table.string('status').notNullable().defaultTo('completed');
        table.string('error').nullable();
        table.string('groupId').nullable();

        // info 文件处理器配置
        table.string('fileProcessorId').notNullable().defaultTo('auto');
        // info 知识回写相关可选列（缺省跟随全局/会话）
        table.text('extractionInstructions').nullable();
        table.string('writebackProvider').nullable();
        table.string('writebackModel').nullable();
        table.string('writebackPolicy').nullable();
      },
      // info 存量数据库迁移：补齐 RAG 字段
      columns: [
        {
          name: this.modelKey,
          columnName: 'chunkSize',
          type: 'integer',
          definition: (table) => {
            table.integer('chunkSize').notNullable().defaultTo(1024);
          },
        },
        {
          name: this.modelKey,
          columnName: 'chunkOverlap',
          type: 'integer',
          definition: (table) => {
            table.integer('chunkOverlap').notNullable().defaultTo(200);
          },
        },
        {
          name: this.modelKey,
          columnName: 'embeddingModelId',
          type: 'string',
          definition: (table) => {
            table.string('embeddingModelId').nullable();
          },
        },
        {
          name: this.modelKey,
          columnName: 'dimensions',
          type: 'integer',
          definition: (table) => {
            table.integer('dimensions').nullable();
          },
        },
        {
          name: this.modelKey,
          columnName: 'rerankModelId',
          type: 'string',
          definition: (table) => {
            table.string('rerankModelId').nullable();
          },
        },
        {
          name: this.modelKey,
          columnName: 'threshold',
          type: 'float',
          definition: (table) => {
            table.float('threshold').notNullable().defaultTo(0);
          },
        },
        {
          name: this.modelKey,
          columnName: 'documentCount',
          type: 'integer',
          definition: (table) => {
            table.integer('documentCount').notNullable().defaultTo(10);
          },
        },
        {
          name: this.modelKey,
          columnName: 'searchMode',
          type: 'string',
          definition: (table) => {
            table.string('searchMode').notNullable().defaultTo('hybrid');
          },
        },
        {
          name: this.modelKey,
          columnName: 'hybridAlpha',
          type: 'float',
          definition: (table) => {
            table.float('hybridAlpha').notNullable().defaultTo(0.7);
          },
        },
        {
          name: this.modelKey,
          columnName: 'status',
          type: 'string',
          definition: (table) => {
            table.string('status').notNullable().defaultTo('completed');
          },
        },
        {
          name: this.modelKey,
          columnName: 'error',
          type: 'string',
          definition: (table) => {
            table.string('error').nullable();
          },
        },
        {
          name: this.modelKey,
          columnName: 'chunkStrategy',
          type: 'string',
          definition: (table) => {
            table.string('chunkStrategy').notNullable().defaultTo('structured');
          },
        },
        {
          name: this.modelKey,
          columnName: 'chunkSeparator',
          type: 'string',
          definition: (table) => {
            table.string('chunkSeparator').nullable();
          },
        },
        {
          name: this.modelKey,
          columnName: 'groupId',
          type: 'string',
          definition: (table) => {
            table.string('groupId').nullable();
          },
        },
        {
          name: this.modelKey,
          columnName: 'fileProcessorId',
          type: 'string',
          definition: (table) => {
            table.string('fileProcessorId').notNullable().defaultTo('auto');
          },
        },
        {
          name: this.modelKey,
          columnName: 'extractionInstructions',
          type: 'text',
          definition: (table) => {
            table.text('extractionInstructions').nullable();
          },
        },
        {
          name: this.modelKey,
          columnName: 'writebackProvider',
          type: 'string',
          definition: (table) => {
            table.string('writebackProvider').nullable();
          },
        },
        {
          name: this.modelKey,
          columnName: 'writebackModel',
          type: 'string',
          definition: (table) => {
            table.string('writebackModel').nullable();
          },
        },
        {
          name: this.modelKey,
          columnName: 'writebackPolicy',
          type: 'string',
          definition: (table) => {
            table.string('writebackPolicy').nullable();
          },
        },
      ],
      // info 存量数据库迁移：清理旧目录索引机制遗留的字段
      dropColumns: ['menuPath', 'menuUpdate'],
    });

    // info 存量数据迁移：把历史默认阈值改为新默认值（仅一次）
    await this.migrateLegacyRagDefaults();

    // info 知识项表创建
    await this.create({
      name: StoreStorageKey.AIKnowledgeItemStore,
      callback: (table) => {
        table.string('id').primary();
        table.integer('baseId').notNullable();
        table.string('type').notNullable();
        table.string('path').notNullable();
        table.string('name').notNullable();
        table.string('status').notNullable().defaultTo('idle');
        table.string('error').nullable();
        table.string('errorCode').nullable();
        table.string('source').notNullable().defaultTo('file');
        table.text('data').nullable();
        table.integer('chunkCount').notNullable().defaultTo(0);
        table.integer('createdAt').notNullable();
        table.integer('updatedAt').notNullable();
        table.index(['baseId'], 'idx_knowledge_item_base_id');
        table.index(['status'], 'idx_knowledge_item_status');
      },
      // info 存量数据库迁移：补齐后续版本新增的列（已存在列自动跳过）
      columns: [
        {
          name: StoreStorageKey.AIKnowledgeItemStore,
          columnName: 'data',
          definition: (table) => {
            table.text('data').nullable();
          },
        },
        {
          name: StoreStorageKey.AIKnowledgeItemStore,
          columnName: 'source',
          definition: (table) => {
            table.string('source').notNullable().defaultTo('file');
          },
        },
        {
          name: StoreStorageKey.AIKnowledgeItemStore,
          columnName: 'type',
          definition: (table) => {
            table.string('type').notNullable().defaultTo('file');
          },
        },
        {
          name: StoreStorageKey.AIKnowledgeItemStore,
          columnName: 'status',
          definition: (table) => {
            table.string('status').notNullable().defaultTo('idle');
          },
        },
        {
          name: StoreStorageKey.AIKnowledgeItemStore,
          columnName: 'error',
          definition: (table) => {
            table.string('error').nullable();
          },
        },
        {
          name: StoreStorageKey.AIKnowledgeItemStore,
          columnName: 'errorCode',
          definition: (table) => {
            table.string('errorCode').nullable();
          },
        },
        {
          name: StoreStorageKey.AIKnowledgeItemStore,
          columnName: 'updatedAt',
          definition: (table) => {
            table.integer('updatedAt').notNullable().defaultTo(0);
          },
        },
      ],
    });

    // info 知识块表创建
    await this.create({
      name: StoreStorageKey.AIKnowledgeChunkStore,
      callback: (table) => {
        table.string('id').primary();
        table.string('itemId').notNullable();
        table.text('content').notNullable();
        table.integer('tokenCount').notNullable().defaultTo(0);
        table.integer('chunkIndex').notNullable();
        table.text('metadata').notNullable();
        table.binary('vector').nullable();
        table.index(['itemId'], 'idx_knowledge_chunk_item_id');
        table.index(['itemId', 'chunkIndex'], 'idx_knowledge_chunk_item_chunk');
      },
    });

    // info 幂等性表创建
    await this.createIdempotencyTable();
  }

  // info 创建知识库
  public async createKnowledge(data: CreateKnowledgeData) {
    const createTime = +new Date();
    const insertData = {
      ...RAG_DEFAULTS,
      ...data,
      createTime,
      updateTime: createTime,
    };

    const result = await this.insertSql({
      name: this.modelKey,
      data: insertData,
    });

    const id = Array.isArray(result) ? result[0] : result;

    return { ...insertData, id: id as number };
  }

  // info 更新知识库
  public async updateKnowledge(id: number, data: Partial<AIKnowledgeModel>) {
    const updateTime = +new Date();
    await this.updateSql({
      name: this.modelKey,
      id,
      data: {
        ...data,
        updateTime,
      },
    });
  }

  // info 删除知识库
  public async deleteKnowledge(id: number) {
    // info 级联删除关联的知识项和知识块
    const items = await this.getItemsByBaseId(id);
    for (const item of items) {
      await this.deleteChunksByItemId(item.id);
    }
    await this.deleteSql({
      name: StoreStorageKey.AIKnowledgeItemStore,
      where: ['baseId', '=', id],
    });

    // info 级联清理该知识库的挂载行（避免悬空挂载）
    await this.deleteSql({
      name: StoreStorageKey.AIKnowledgeMountStore,
      where: ['knowledgeBaseId', '=', id],
    });

    await this.deleteSql({
      name: this.modelKey,
      id,
    });
  }

  // info 一次性迁移历史默认阈值：只改「仍是历史默认值 0.5」的库，用户自定义的其他阈值保持不变
  // info 迁移标记写入 electron-store，失败时不写标记以便下次启动重试
  private async migrateLegacyRagDefaults(): Promise<void> {
    if (this.hasStore(StoreStorageKey.AIKnowledgeRagDefaultsMigrated)) {
      return;
    }

    try {
      const result = await this.querySql<AIKnowledgeModel>({
        name: this.modelKey,
        where: ['threshold', '=', LEGACY_DEFAULT_THRESHOLD],
        page: 1,
        pageSize: 10000,
      });

      for (const base of result.list) {
        await this.updateSql({
          name: this.modelKey,
          id: base.id,
          data: { threshold: RAG_DEFAULTS.threshold },
        });
      }

      this.setStore(StoreStorageKey.AIKnowledgeRagDefaultsMigrated, true);
      aiLogger.info(
        `[AIKnowledgeStore] 相似度阈值默认值迁移完成: ${result.list.length} 个知识库`,
      );
    } catch (error) {
      aiLogger.warn(
        `[AIKnowledgeStore] 相似度阈值默认值迁移失败: ${String(error)}`,
      );
    }
  }

  // info 获取知识库列表
  public async getKnowledgeList(
    page: number = 1,
    pageSize: number = 20,
    name?: string,
    groupId?: string,
  ) {
    const where: (string | number | boolean | number[])[] | undefined = name
      ? ['name', 'like', `%${name}%`]
      : undefined;

    // info 当有 groupId 筛选时，使用 andWhere 组合条件
    const andWhere: (string | number | boolean | number[])[][] | undefined =
      groupId !== undefined
        ? [['groupId', '=', groupId]]
        : undefined;

    const result = await this.querySql<AIKnowledgeModel>({
      name: this.modelKey,
      orderBy: ['updateTime', 'desc'],
      page,
      pageSize,
      where,
      andWhere,
    });
    return result;
  }

  // info 获取单个知识库详情
  public async getKnowledgeDetail(id: number) {
    return await this.getSqlById<AIKnowledgeModel>({
      name: this.modelKey,
      id,
    });
  }

  // info 根据分组 ID 查询知识库列表
  public async getKnowledgeBasesByGroupId(
    groupId: string,
  ): Promise<AIKnowledgeModel[]> {
    const result = await this.querySql<AIKnowledgeModel>({
      name: this.modelKey,
      where: ['groupId', '=', groupId],
      orderBy: ['updateTime', 'desc'],
      page: 1,
      pageSize: 1000,
    });
    return result.list;
  }

  // info 创建知识项
  public async createItem(
    data: Omit<AIKnowledgeItem, 'id'>,
  ): Promise<AIKnowledgeItem> {
    const item: AIKnowledgeItem = {
      ...data,
      id: this.getId(),
    };
    await this.insertSql({
      name: StoreStorageKey.AIKnowledgeItemStore,
      data: item,
    });
    return item;
  }

  // info 批量创建知识项
  public async createItems(
    items: Omit<AIKnowledgeItem, 'id'>[],
  ): Promise<AIKnowledgeItem[]> {
    const withIds = items.map((item) => ({
      ...item,
      id: this.getId(),
    }));
    if (withIds.length > 0) {
      await this.insertSql({
        name: StoreStorageKey.AIKnowledgeItemStore,
        data: withIds,
      });
    }
    return withIds;
  }

  // info 更新知识项
  public async updateItem(id: string, data: Partial<AIKnowledgeItem>) {
    await this.updateSql({
      name: StoreStorageKey.AIKnowledgeItemStore,
      where: ['id', '=', id],
      data: {
        ...data,
        updatedAt: +new Date(),
      },
    });
  }

  // info 删除知识项及其关联的块
  public async deleteItem(id: string) {
    await this.deleteChunksByItemId(id);
    await this.deleteSql({
      name: StoreStorageKey.AIKnowledgeItemStore,
      where: ['id', '=', id],
    });
  }

  // info 根据知识库 ID 获取知识项列表
  public async getItemsByBaseId(baseId: number): Promise<AIKnowledgeItem[]> {
    const result = await this.querySql<AIKnowledgeItem>({
      name: StoreStorageKey.AIKnowledgeItemStore,
      where: ['baseId', '=', baseId],
      page: 1,
      pageSize: 10000,
    });
    return result.list;
  }

  // info 按知识库 ID + 关键词分页搜索知识项（IDE composer 文档选择器使用）
  public async searchItemsByBaseId(
    baseId: number,
    keyword: string | undefined,
    page: number = 1,
    pageSize: number = 20,
  ) {
    const kw = (keyword ?? '').trim();
    const andWhere: (string | number | boolean | (string | number)[])[][] | undefined =
      kw ? [['name', 'like', `%${kw}%`]] : undefined;
    return await this.querySql<AIKnowledgeItem>({
      name: StoreStorageKey.AIKnowledgeItemStore,
      where: ['baseId', '=', baseId],
      andWhere,
      orderBy: ['name', 'asc'],
      page,
      pageSize,
    });
  }

  // info 获取单个知识项
  public async getItemById(id: string): Promise<AIKnowledgeItem | undefined> {
    const result = await this.querySql<AIKnowledgeItem>({
      name: StoreStorageKey.AIKnowledgeItemStore,
      where: ['id', '=', id],
      page: 1,
      pageSize: 1,
    });
    return result.list[0];
  }

  // info 批量创建知识块
  public async createChunks(
    chunks: Omit<AIKnowledgeChunk, 'id'>[],
  ): Promise<AIKnowledgeChunk[]> {
    const withIds = chunks.map((chunk) => ({
      ...chunk,
      id: this.getId(),
    }));
    if (withIds.length > 0) {
      await this.insertSql({
        name: StoreStorageKey.AIKnowledgeChunkStore,
        data: withIds,
      });
    }
    return withIds;
  }

  // info 根据知识项 ID 删除知识块
  public async deleteChunksByItemId(itemId: string) {
    await this.deleteSql({
      name: StoreStorageKey.AIKnowledgeChunkStore,
      where: ['itemId', '=', itemId],
    });
  }

  // info 根据知识项 ID 获取知识块列表
  public async getChunksByItemId(itemId: string): Promise<AIKnowledgeChunk[]> {
    const result = await this.querySql<AIKnowledgeChunk>({
      name: StoreStorageKey.AIKnowledgeChunkStore,
      where: ['itemId', '=', itemId],
      orderBy: ['chunkIndex', 'asc'],
      page: 1,
      pageSize: 10000,
    });
    return result.list;
  }

  // info 根据知识项 ID 分页获取知识块列表（后端分页）
  public async getChunksByItemIdPaginated(
    itemId: string,
    page: number = 1,
    pageSize: number = 10,
  ) {
    const result = await this.querySql<AIKnowledgeChunk>({
      name: StoreStorageKey.AIKnowledgeChunkStore,
      where: ['itemId', '=', itemId],
      orderBy: ['chunkIndex', 'asc'],
      page,
      pageSize,
    });
    return result;
  }

  // info 根据知识库 ID 获取所有知识块（用于向量搜索）
  public async getAllChunksByBaseId(
    baseId: number,
  ): Promise<AIKnowledgeChunk[]> {
    const chunkTable = StoreStorageKey.AIKnowledgeChunkStore;
    const itemTable = StoreStorageKey.AIKnowledgeItemStore;

    const result = await this.querySql<AIKnowledgeChunk>({
      name: chunkTable,
      select: [`${chunkTable}.*`],
      join: [[itemTable, `${chunkTable}.itemId`, `${itemTable}.id`]],
      andWhere: [[`${itemTable}.baseId`, '=', baseId]],
      page: 1,
      pageSize: 100000,
    });
    return result.list;
  }

  // info 幂等性表创建
  private async createIdempotencyTable() {
    await this.create({
      name: StoreStorageKey.AIKnowledgeIdempotencyStore,
      callback: (table) => {
        table.string('key').primary();
        table.integer('created_at').notNullable();
        table.integer('expires_at').notNullable();
      },
    });
  }

  // info 检查幂等性 key 是否已处理且未过期
  // info 返回 true 表示 key 已存在且未过期，false 表示可继续处理
  public async checkIdempotency(key: string): Promise<boolean> {
    const result = await this.querySql<{ key: string }>({
      name: StoreStorageKey.AIKnowledgeIdempotencyStore,
      where: ['key', '=', key],
      andWhere: [['expires_at', '>', Date.now()]],
      page: 1,
      pageSize: 1,
    });
    return result.list.length > 0;
  }

  // info 保存幂等性 key（默认 1 小时过期）
  // info 使用 INSERT OR IGNORE 避免并发竞态
  public async saveIdempotency(key: string, ttlMs = 3600000): Promise<void> {
    const now = Date.now();
    await this.insertSql({
      name: StoreStorageKey.AIKnowledgeIdempotencyStore,
      onConflict: 'key',
      data: {
        key,
        created_at: now,
        expires_at: now + ttlMs,
      },
    });
  }

  // info 根据 chunk ID 批量查询知识块（仅查询匹配的 chunk）
  public async getChunksByUnitIds(unitIds: string[]): Promise<AIKnowledgeChunk[]> {
    if (unitIds.length === 0) return [];
    const result = await this.querySql<AIKnowledgeChunk>({
      name: StoreStorageKey.AIKnowledgeChunkStore,
      where: ['id', 'in', unitIds] as unknown as (string | number | boolean | number[])[],
      page: 1,
      pageSize: 10000,
    });
    return result.list;
  }

  // info 根据 ID 列表批量查询知识项
  public async getItemsByIds(ids: string[]): Promise<AIKnowledgeItem[]> {
    if (ids.length === 0) return [];
    const result = await this.querySql<AIKnowledgeItem>({
      name: StoreStorageKey.AIKnowledgeItemStore,
      where: ['id', 'in', ids] as unknown as (string | number | boolean | number[])[],
      page: 1,
      pageSize: 10000,
    });
    return result.list;
  }

  // info 获取单个知识块
  public async getChunkById(id: string): Promise<AIKnowledgeChunk | undefined> {
    const result = await this.querySql<AIKnowledgeChunk>({
      name: StoreStorageKey.AIKnowledgeChunkStore,
      where: ['id', '=', id],
      page: 1,
      pageSize: 1,
    });
    return result.list[0];
  }
}

export const AIKnowledgeStore = new AIKnowledgeStoreClass();
