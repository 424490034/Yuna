import { StoreStorageKey } from '../../../../consts';
import {
  DEFAULT_SEARCH_TIMEOUT_SECONDS,
  normalizeSearchTimeoutSeconds,
} from '../../../ai/tools/websearch/timeoutCore';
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
  /** 检索硬超时（秒；1~300，缺省 60） */
  timeoutSeconds?: number;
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

// 默认配置（配置缺失或损坏时的兜底骨架）
export const DEFAULT_WEB_SEARCH_CONFIG: WebSearchStoreConfig = {
  enabled: true,
  defaultSearchProvider: 'jina',
  defaultFetchProvider: 'jina-reader',
  timeoutSeconds: DEFAULT_SEARCH_TIMEOUT_SECONDS,
  providers: [
    { id: 'jina', name: 'Jina AI', type: 'search', apiKey: '', baseUrl: 'https://s.jina.ai', enabled: true },
    { id: 'tavily', name: 'Tavily', type: 'search', apiKey: '', baseUrl: 'https://api.tavily.com', enabled: false },
    { id: 'exa', name: 'Exa', type: 'search', apiKey: '', baseUrl: 'https://api.exa.ai', enabled: false },
    { id: 'jina-reader', name: 'Jina Reader', type: 'fetch', apiKey: '', baseUrl: 'https://r.jina.ai', enabled: true },
  ],
};

// 克隆默认配置（避免调用方修改共享对象）
function createDefaultConfig(): WebSearchStoreConfig {
  return {
    enabled: DEFAULT_WEB_SEARCH_CONFIG.enabled,
    defaultSearchProvider: DEFAULT_WEB_SEARCH_CONFIG.defaultSearchProvider,
    defaultFetchProvider: DEFAULT_WEB_SEARCH_CONFIG.defaultFetchProvider,
    timeoutSeconds: DEFAULT_WEB_SEARCH_CONFIG.timeoutSeconds,
    providers: DEFAULT_WEB_SEARCH_CONFIG.providers.map((provider) => ({ ...provider })),
  };
}

// 判断是否为普通对象（排除 null 与数组）
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 归一化单个 provider 行（结构非法返回 undefined）
function normalizeProvider(raw: unknown): WebSearchProviderConfig | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  if (typeof raw.id !== 'string' || raw.id.trim().length === 0) {
    return undefined;
  }
  return {
    id: raw.id,
    name: typeof raw.name === 'string' && raw.name.length > 0 ? raw.name : raw.id,
    type: raw.type === 'fetch' ? 'fetch' : 'search',
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
    baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl : '',
    enabled: raw.enabled === true,
  };
}

// 归一化库内配置：缺字段补默认值，providers 非数组回退默认
export function normalizeWebSearchConfig(raw: unknown): WebSearchStoreConfig {
  if (!isRecord(raw)) {
    return createDefaultConfig();
  }
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_WEB_SEARCH_CONFIG.enabled,
    defaultSearchProvider:
      typeof raw.defaultSearchProvider === 'string' && raw.defaultSearchProvider.length > 0
        ? raw.defaultSearchProvider
        : DEFAULT_WEB_SEARCH_CONFIG.defaultSearchProvider,
    defaultFetchProvider:
      typeof raw.defaultFetchProvider === 'string' && raw.defaultFetchProvider.length > 0
        ? raw.defaultFetchProvider
        : DEFAULT_WEB_SEARCH_CONFIG.defaultFetchProvider,
    // info 超时字段必须持久保留，缺失/非法回退缺省 60 秒
    timeoutSeconds: normalizeSearchTimeoutSeconds(raw.timeoutSeconds),
    providers: Array.isArray(raw.providers)
      ? raw.providers
          .map((provider) => normalizeProvider(provider))
          .filter((provider): provider is WebSearchProviderConfig => provider !== undefined)
      : createDefaultConfig().providers,
  };
}

// 解析库内配置 JSON 文本（解析失败回退默认配置）
export function parseStoredWebSearchConfig(raw: string): WebSearchStoreConfig {
  try {
    return normalizeWebSearchConfig(JSON.parse(raw) as unknown);
  } catch {
    return createDefaultConfig();
  }
}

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
      return createDefaultConfig();
    }
    return parseStoredWebSearchConfig(result.list[0].config);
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