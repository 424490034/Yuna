// info Prompt 管理系统 SQLite 持久层
// info 参照 Cherry Studio Prompt 设计:标题/内容/排序键/时间戳
// info 使用 fractional-indexing 排序策略(orderKey)

import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

// info Prompt 数据行
interface PromptRow {
  id: number;
  // info UUID
  promptId: string;
  // info 标题(最大 256 字符)
  title: string;
  // info 内容(最大 100000 字符,支持 ${variable} 占位符)
  content: string;
  // info 排序键(分数索引,用于全表排序)
  orderKey: string;
  // info 创建时间戳(毫秒)
  createTime: number;
  // info 更新时间戳(毫秒)
  updateTime: number;
}

// info Prompt 对外接口
export interface Prompt {
  id: string;
  title: string;
  content: string;
  orderKey: string;
  createdAt: string;
  updatedAt: string;
}

// info 生成排序键(基于当前时间戳)
function generateOrderKey(): string {
  const now = Date.now();
  return now.toString(36).padStart(10, '0');
}

// info Prompt 存储类
class PromptStoreClass extends ListModel {
  modelKey = StoreStorageKey.PromptStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  private async init(): Promise<void> {
    // info 调用基类 create 方法建表
    await (this as unknown as { create: (opts: { name: string; callback: (table: import('knex').Knex.CreateTableBuilder) => void }) => Promise<void> }).create({
      name: this.modelKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('promptId').notNullable();
        table.string('title').notNullable();
        table.text('content').notNullable();
        table.string('orderKey').notNullable();
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
    });
  }

  private rowToPrompt(row: PromptRow): Prompt {
    return {
      id: row.promptId,
      title: row.title,
      content: row.content,
      orderKey: row.orderKey,
      createdAt: new Date(row.createTime).toISOString(),
      updatedAt: new Date(row.updateTime).toISOString(),
    };
  }

  // info 列表(支持搜索,按 orderKey 升序)
  async list(search?: string): Promise<Prompt[]> {
    const result = await this.querySql<PromptRow>({
      name: this.modelKey,
      orderBy: ['orderKey', 'asc'],
      page: 1,
      pageSize: 10000,
    });
    let list = result.list.map((r) => this.rowToPrompt(r));
    if (search?.trim()) {
      const keyword = search.trim().toLowerCase();
      list = list.filter(
        (p) => p.title.toLowerCase().includes(keyword) || p.content.toLowerCase().includes(keyword),
      );
    }
    return list;
  }

  // info 按 ID 获取
  async getById(promptId: string): Promise<Prompt | null> {
    const result = await this.querySql<PromptRow>({
      name: this.modelKey,
      where: ['promptId', promptId],
      page: 1,
      pageSize: 1,
    });
    return result.list.length > 0 ? this.rowToPrompt(result.list[0]) : null;
  }

  // info 创建 Prompt
  async createPrompt(promptId: string, title: string, content: string): Promise<Prompt> {
    const now = Date.now();
    const orderKey = generateOrderKey();
    await this.insertSql({
      name: this.modelKey,
      data: {
        promptId,
        title,
        content,
        orderKey,
        createTime: now,
        updateTime: now,
      },
    });
    return {
      id: promptId,
      title,
      content,
      orderKey,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    };
  }

  // info 更新 Prompt(部分更新)
  async update(promptId: string, patch: { title?: string; content?: string }): Promise<Prompt | null> {
    const existing = await this.getById(promptId);
    if (!existing) return null;

    const now = Date.now();
    const data: Record<string, unknown> = { updateTime: now };
    if (patch.title !== undefined) data.title = patch.title;
    if (patch.content !== undefined) data.content = patch.content;

    await this.updateSql({
      name: this.modelKey,
      where: ['promptId', promptId],
      data,
    });

    return {
      ...existing,
      ...patch,
      updatedAt: new Date(now).toISOString(),
    };
  }

  // info 删除 Prompt
  async delete(promptId: string): Promise<boolean> {
    return this.deleteSql({ name: this.modelKey, where: ['promptId', promptId] });
  }
}

// info 全局单例
export const PromptStore = new PromptStoreClass();