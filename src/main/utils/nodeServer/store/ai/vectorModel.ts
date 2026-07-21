// info 向量模型配置存储：管理在线向量模型（Embedding/Rerank）的 CRUD
// info 协议类型
export type VectorModelProtocol = 'openai-compatible' | 'cohere' | 'custom';

// info 向量模型用途
export type VectorModelPurpose = 'embedding' | 'rerank' | 'both';

// info 向量模型配置
export interface VectorModelConfig {
  id: number;
  name: string; // 显示名称，如 "OpenAI Embedding"
  provider: string; // 提供商，如 "openai"
  modelId: string; // 实际模型 ID，如 "text-embedding-3-small"
  apiKey: string; // 访问密钥
  baseUrl: string; // API 地址
  protocol: VectorModelProtocol; // 协议
  dimensions: number; // 向量维度
  purpose: VectorModelPurpose; // 用途
  createdAt: number;
  updatedAt: number;
  lastTestAt?: number; // 上次连通性测试时间
  lastTestStatus?: 'success' | 'failed'; // 上次测试结果
}

// info 创建向量模型配置的入参
export type CreateVectorModelData = Omit<
  VectorModelConfig,
  'id' | 'createdAt' | 'updatedAt'
>;

// info 更新向量模型配置的入参
export type UpdateVectorModelData = Partial<
  Omit<VectorModelConfig, 'id' | 'createdAt' | 'updatedAt'>
> & { id: number };

import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

class VectorModelStoreClass extends ListModel {
  modelKey = StoreStorageKey.AIKnowledgeStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  async init() {
    // info 向量模型配置表创建/迁移
    await this.create({
      name: 'ai_vector_model',
      callback: (table) => {
        table.increments('id').primary();
        table.string('name').notNullable(); // 显示名称
        table.string('provider').notNullable(); // 提供商
        table.string('modelId').notNullable(); // 模型 ID
        table.string('apiKey').nullable(); // 访问密钥
        table.string('baseUrl').notNullable(); // API 地址
        table.string('protocol').notNullable().defaultTo('openai-compatible'); // 协议
        table.integer('dimensions').notNullable().defaultTo(768); // 向量维度
        table.string('purpose').notNullable().defaultTo('embedding'); // 用途
        table.integer('createdAt').nullable();
        table.integer('updatedAt').nullable();
        table.integer('lastTestAt').nullable();
        table.string('lastTestStatus').nullable();
      },
      columns: [],
    });
  }

  // info 查询所有向量模型配置
  async queryAll(): Promise<VectorModelConfig[]> {
    const result = await this.querySql<VectorModelConfig>({
      name: 'ai_vector_model',
      page: 1,
      pageSize: 100000,
      orderBy: ['createdAt', 'asc'],
    });
    return result.list || [];
  }

  // info 按 ID 查询
  async queryById(id: number): Promise<VectorModelConfig | undefined> {
    const result = await this.querySql<VectorModelConfig>({
      name: 'ai_vector_model',
      page: 1,
      pageSize: 100000,
    });
    return result.list?.find((item) => item.id === id);
  }

  // info 创建向量模型配置
  async createModel(data: CreateVectorModelData): Promise<VectorModelConfig> {
    const now = Date.now();
    const insertData = {
      ...data,
      createdAt: now,
      updatedAt: now,
    };
    await this.insertSql({
      name: 'ai_vector_model',
      data: insertData,
    });
    // info 重新查询列表获取自动生成的 ID
    const all = await this.queryAll();
    const created = all.find(
      (item) => item.name === data.name && item.createdAt === now,
    );
    return created || ({ ...insertData, id: 0 } as VectorModelConfig);
  }

  // info 更新向量模型配置
  async updateModel(data: UpdateVectorModelData): Promise<void> {
    const { id, ...updateData } = data;
    await this.updateSql({
      name: 'ai_vector_model',
      where: ['id', '=', id],
      data: {
        ...updateData,
        updatedAt: Date.now(),
      },
    });
  }

  // info 删除向量模型配置
  async deleteModel(id: number): Promise<void> {
    await this.deleteSql({
      name: 'ai_vector_model',
      where: ['id', '=', id],
    });
  }

  // info 更新连通性测试结果
  async updateTestResult(
    id: number,
    status: 'success' | 'failed',
  ): Promise<void> {
    await this.updateSql({
      name: 'ai_vector_model',
      where: ['id', '=', id],
      data: {
        lastTestStatus: status,
        lastTestAt: Date.now(),
        updatedAt: Date.now(),
      },
    });
  }
}

export const VectorModelStore = new VectorModelStoreClass();