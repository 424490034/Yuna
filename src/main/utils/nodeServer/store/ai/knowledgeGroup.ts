import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

// info 知识库分组模型
export interface KnowledgeGroup {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

class KnowledgeGroupStoreClass extends ListModel {
  modelKey = StoreStorageKey.AIKnowledgeGroupStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  async init() {
    // info 分组表创建
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.string('id').primary();
        table.string('name').notNullable();
        table.integer('createdAt').notNullable();
        table.integer('updatedAt').notNullable();
      },
    });
  }

  // info 创建分组
  public async createGroup(name: string): Promise<KnowledgeGroup> {
    const now = +new Date();
    const group: KnowledgeGroup = {
      id: this.getId(),
      name,
      createdAt: now,
      updatedAt: now,
    };
    await this.insertSql({
      name: this.modelKey,
      data: group,
    });
    return group;
  }

  // info 重命名分组
  public async renameGroup(id: string, name: string): Promise<void> {
    await this.updateSql({
      name: this.modelKey,
      where: ['id', '=', id],
      data: {
        name,
        updatedAt: +new Date(),
      },
    });
  }

  // info 删除分组
  public async deleteGroup(id: string): Promise<void> {
    await this.deleteSql({
      name: this.modelKey,
      where: ['id', '=', id],
    });
  }

  // info 获取分组列表
  public async getGroupList(): Promise<KnowledgeGroup[]> {
    const result = await this.querySql<KnowledgeGroup>({
      name: this.modelKey,
      orderBy: ['updatedAt', 'desc'],
      page: 1,
      pageSize: 1000,
    });
    return result.list;
  }

  // info 获取单个分组
  public async getGroupById(id: string): Promise<KnowledgeGroup | undefined> {
    const result = await this.querySql<KnowledgeGroup>({
      name: this.modelKey,
      where: ['id', '=', id],
      page: 1,
      pageSize: 1,
    });
    return result.list[0];
  }
}

export const KnowledgeGroupStore = new KnowledgeGroupStoreClass();