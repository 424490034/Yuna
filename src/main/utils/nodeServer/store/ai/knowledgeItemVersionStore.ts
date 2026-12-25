/**
 * knowledgeItemVersionStore — AI 沉淀 note 知识项版本表存储
 *
 * 表名：AI_KNOWLEDGE_ITEM_VERSION_STORE；唯一键 (itemId, version)。
 * 保存每次 create/append/revise 的完整正文快照，用于审核差异与冲突校验依据。
 */
import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import type { AIKnowledgeItemVersion } from '../../types/ai/knowledgeType';

// info 知识项版本存储类
class KnowledgeItemVersionStoreClass extends ListModel {
  modelKey = StoreStorageKey.AIKnowledgeItemVersionStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  // info 建表：知识项+版本唯一键与知识项查询索引
  async init(): Promise<void> {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.string('id').primary();
        table.integer('baseId').notNullable();
        table.string('itemId').notNullable();
        table.integer('version').notNullable();
        table.text('content').notNullable();
        table.string('contentHash').notNullable();
        table.string('changeKind').notNullable();
        table.string('sourceThreadId').nullable();
        table.string('sourceAssistantMessageId').nullable();
        table.integer('createdAt').notNullable();
        table.unique(['itemId', 'version']);
        table.index(['itemId', 'version'], 'idx_knowledge_item_version_item');
        table.index(['baseId'], 'idx_knowledge_item_version_base');
      },
    });
  }

  // info 新建版本记录
  public async createItemVersion(row: AIKnowledgeItemVersion): Promise<void> {
    await this.insertSql({ name: this.modelKey, data: row });
  }

  // info 按知识项查询全部版本（版本号升序）
  public async listItemVersions(itemId: string): Promise<AIKnowledgeItemVersion[]> {
    const result = await this.querySql<AIKnowledgeItemVersion>({
      name: this.modelKey,
      where: ['itemId', '=', itemId],
      orderBy: ['version', 'asc'],
      page: 1,
      pageSize: 1000,
    });
    return result.list;
  }

  // info 查询知识项最新版本
  public async getLatestItemVersion(itemId: string): Promise<AIKnowledgeItemVersion | undefined> {
    const result = await this.querySql<AIKnowledgeItemVersion>({
      name: this.modelKey,
      where: ['itemId', '=', itemId],
      orderBy: ['version', 'desc'],
      page: 1,
      pageSize: 1,
    });
    return result.list[0];
  }
}

// info 知识项版本存储单例
export const KnowledgeItemVersionStore = new KnowledgeItemVersionStoreClass();
