/**
 * knowledgeMountStore — 知识库项目/会话挂载表存储
 *
 * 表名：AI_KNOWLEDGE_MOUNT_STORE；唯一键 (targetKind,targetId,knowledgeBaseId)。
 * 负责挂载行 CRUD；挂载解析与业务校验由 knowledgeMountService 承担。
 */
import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import type {
  AIKnowledgeMount,
  KnowledgeMountTargetKind,
} from '../../types/ai/knowledgeType';

// info 数据库行形状（SQLite 布尔存 0/1、可空字段）
interface KnowledgeMountRow {
  id: string;
  targetKind: KnowledgeMountTargetKind;
  targetId: string;
  knowledgeBaseId: number;
  enabled: number | boolean;
  recallEnabled: number | boolean;
  writeMode: AIKnowledgeMount['writeMode'];
  extractionInstructions: string | null;
  createdAt: number;
  updatedAt: number;
}

// info 挂载可更新字段集合
export type KnowledgeMountPatch = Partial<
  Pick<
    AIKnowledgeMount,
    'enabled' | 'recallEnabled' | 'writeMode' | 'extractionInstructions'
  >
>;

// info 将数据库行转为挂载实体（布尔归一、缺省值兜底）
function normalizeMountRow(row: KnowledgeMountRow): AIKnowledgeMount {
  return {
    id: row.id,
    targetKind: row.targetKind,
    targetId: row.targetId,
    knowledgeBaseId: row.knowledgeBaseId,
    enabled: Boolean(row.enabled),
    recallEnabled: Boolean(row.recallEnabled),
    writeMode: row.writeMode,
    extractionInstructions: row.extractionInstructions ?? '',
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// info 知识库挂载存储类
class KnowledgeMountStoreClass extends ListModel {
  modelKey = StoreStorageKey.AIKnowledgeMountStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  // info 建表：挂载唯一键与目标查询索引
  async init(): Promise<void> {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.string('id').primary();
        table.string('targetKind').notNullable();
        table.string('targetId').notNullable();
        table.integer('knowledgeBaseId').notNullable();
        table.integer('enabled').notNullable().defaultTo(1);
        table.integer('recallEnabled').notNullable().defaultTo(1);
        table.string('writeMode').notNullable().defaultTo('audit');
        table.text('extractionInstructions').notNullable().defaultTo('');
        table.integer('createdAt').notNullable();
        table.integer('updatedAt').notNullable();
        table.unique(['targetKind', 'targetId', 'knowledgeBaseId']);
        table.index(['targetKind', 'targetId'], 'idx_knowledge_mount_target');
        table.index(['knowledgeBaseId'], 'idx_knowledge_mount_base');
      },
    });
  }

  // info 列出全部挂载行（按创建时间与 ID 稳定排序）
  public async listKnowledgeMounts(): Promise<AIKnowledgeMount[]> {
    const result = await this.querySql<KnowledgeMountRow>({
      name: this.modelKey,
      orderBy: ['createdAt', 'asc'],
      page: 1,
      pageSize: 10000,
    });
    return result.list.map(normalizeMountRow);
  }

  // info 按 ID 查询挂载
  public async getKnowledgeMountById(id: string): Promise<AIKnowledgeMount | undefined> {
    const result = await this.querySql<KnowledgeMountRow>({
      name: this.modelKey,
      where: ['id', '=', id],
      page: 1,
      pageSize: 1,
    });
    const row = result.list[0];
    return row ? normalizeMountRow(row) : undefined;
  }

  // info 新建挂载行
  public async createKnowledgeMount(mount: AIKnowledgeMount): Promise<void> {
    await this.insertSql({
      name: this.modelKey,
      data: {
        ...mount,
        enabled: mount.enabled ? 1 : 0,
        recallEnabled: mount.recallEnabled ? 1 : 0,
      },
    });
  }

  // info 更新挂载可变字段与更新时间
  public async updateKnowledgeMount(
    id: string,
    patch: KnowledgeMountPatch & { targetKind?: KnowledgeMountTargetKind; targetId?: string; knowledgeBaseId?: number },
  ): Promise<void> {
    const data: Record<string, unknown> = {
      ...patch,
      updatedAt: +new Date(),
    };
    // info 布尔字段转 0/1 落库
    if (patch.enabled !== undefined) {
      data.enabled = patch.enabled ? 1 : 0;
    }
    if (patch.recallEnabled !== undefined) {
      data.recallEnabled = patch.recallEnabled ? 1 : 0;
    }
    await this.updateSql({
      name: this.modelKey,
      where: ['id', '=', id],
      data,
    });
  }

  // info 删除单个挂载
  public async deleteKnowledgeMount(id: string): Promise<void> {
    await this.deleteSql({
      name: this.modelKey,
      where: ['id', '=', id],
    });
  }

  // info 按知识库级联删除全部挂载
  public async deleteKnowledgeMountsByBaseId(baseId: number): Promise<void> {
    await this.deleteSql({
      name: this.modelKey,
      where: ['knowledgeBaseId', '=', baseId],
    });
  }
}

// info 挂载存储单例
export const KnowledgeMountStore = new KnowledgeMountStoreClass();
