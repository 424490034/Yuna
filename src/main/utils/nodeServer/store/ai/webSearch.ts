import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

// WebSearch 配置存储结构
export interface WebSearchStoreConfig {
  /** 启用联网搜索 */
  enabled: boolean;
  /** 默认搜索提供商 ID */
  defaultSearchProvider: string;
  /** 默认抓取提供商 ID */
  defaultFetchProvider: string;
  /** 各提供商的 API Key 和 Base URL 配置 */
  providers: WebSearchProviderConfig[];
}

export interface WebSearchProviderConfig {
  id: string;
  name: string;
  type: 'search' | 'fetch';
  apiKey: string;
  baseUrl: string;
  enabled: boolean;
}

// 数据库行结构
interface WebSearchConfigRow {
  // 自增主键（固定为 1，单行模式）
  id: number;
  // 配置 JSON 文本
  config: string;
  // 创建时间戳
  createTime: number;
  // 更新时间戳
  updateTime: number;
}

const DEFAULT_CONFIG: WebSearchStoreConfig = {
  enabled: true,
  defaultSearchProvider: 'jina',
  defaultFetchProvider: 'jina-reader',
  providers: [
    { id: 'jina', name: 'Jina AI', type: 'search', apiKey: '', baseUrl: 'https://s.jina.ai', enabled: true },
    { id: 'tavily', name: 'Tavily', type: 'search', apiKey: '', baseUrl: 'https://api.tavily.com', enabled: false },
    { id: 'exa', name: 'Exa', type: 'search', apiKey: '', baseUrl: 'https://api.exa.ai', enabled: false },
    { id: 'jina-reader', name: 'Jina Reader', type: 'fetch', apiKey: '', baseUrl: 'https://r.jina.ai', enabled: true },
  ],
};

/**
 * WebSearch 配置 SQLite 存储
 * 使用单行模式（id=1）存储整个配置对象
 */
class WebSearchConfigStoreClass extends ListModel {
  modelKey = StoreStorageKey.WebSearchConfigStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  private async init(): Promise<void> {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.increments('id').primary();
        table.text('config').notNullable();
        table.integer('createTime').nullable();
        table.integer('updateTime').nullable();
      },
    });
  }

  /** 获取配置 */
  async getConfig(): Promise<WebSearchStoreConfig> {
    const result = await this.querySql<WebSearchConfigRow>({
      name: this.modelKey,
      where: ['id', 1],
      page: 1,
      pageSize: 1,
    });
    if (result.list.length === 0) {
      return { ...DEFAULT_CONFIG, providers: DEFAULT_CONFIG.providers.map((p) => ({ ...p })) };
    }
    return JSON.parse(result.list[0].config) as WebSearchStoreConfig;
  }

  /** 保存配置 */
  async saveConfig(config: WebSearchStoreConfig): Promise<void> {
    const now = +new Date();
    const configJson = JSON.stringify(config);

    const existing = await this.querySql<WebSearchConfigRow>({
      name: this.modelKey,
      where: ['id', 1],
      page: 1,
      pageSize: 1,
    });

    if (existing.list.length === 0) {
      await this.insertSql({
        name: this.modelKey,
        data: { id: 1, config: configJson, createTime: now, updateTime: now },
      });
    } else {
      await this.updateSql({
        name: this.modelKey,
        where: ['id', 1],
        data: { config: configJson, updateTime: now },
      });
    }
  }
}

export const WebSearchConfigStore = new WebSearchConfigStoreClass();