import { StoreStorageKey } from '../../../../consts';
import type {
  EdgeFaviconCacheData,
  EdgeFaviconCacheModel,
  EdgeFaviconCleanupRequest,
  EdgeFaviconCleanupResponse,
  EdgeFaviconQueryBatchResponse,
  EdgeFaviconStatsResponse,
  EdgeFaviconTaskQueueStats,
} from '../../types/edge/faviconCache';
import { ListModel } from '../listModel';
import { FAVICON_BATCH_QUERY_LIMIT } from '../../services/edge/favicon/faviconConstants';
import { cleanupLRU, stats } from './faviconCacheMaintenance';
import { saveFavicon, markFetchError } from './faviconCacheWriter';
import type { FaviconCacheStoreOps } from './faviconCacheWriter';
import { normalizePageUrl } from '../../utils/urlNormalize';

// info 将数据库模型转换为前端返回数据
const toCacheData = (record: EdgeFaviconCacheModel): EdgeFaviconCacheData | null => {
  if (!record.data || !record.mimeType) {
    return null;
  }

  return {
    pageUrl: record.pageUrl,
    dataUrl: `data:${record.mimeType};base64,${record.data}`,
    mimeType: record.mimeType,
    width: record.width,
    height: record.height,
  };
};

class EdgeFaviconCacheStoreClass extends ListModel {
  // info Edge Favicon缓存表名
  modelKey = StoreStorageKey.EdgeFaviconCacheStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  // info 初始化 Edge Favicon 缓存表
  async init() {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.string('id').primary();
        table.text('pageUrl').notNullable();
        table.string('pageDomain').notNullable();
        table.text('faviconUrl').nullable();
        table.text('data').nullable();
        table.string('mimeType').nullable();
        table.integer('width').nullable();
        table.integer('height').nullable();
        table.integer('byteSize').nullable();
        table.integer('lastAccessAt').notNullable();
        table.integer('fetchCount').notNullable();
        table.integer('lastFetchAt').nullable();
        table.text('lastError').nullable();
        table.integer('createTime').notNullable();
        table.integer('updateTime').notNullable();
        table.unique(['pageUrl'], 'idx_edge_favicon_page_url_unique');
        table.index(['pageDomain'], 'idx_edge_favicon_domain');
        table.index(['lastAccessAt'], 'idx_edge_favicon_last_access');
      },
    });
  }

  // info 按页面URL查询单条缓存
  async getByPageUrl(params: {
    pageUrl: string;
    touch?: boolean;
  }): Promise<EdgeFaviconCacheData | null> {
    const normalizedUrl = normalizePageUrl(params.pageUrl);
    const record = await this.getSqlById<EdgeFaviconCacheModel>({
      name: this.modelKey,
      where: ['pageUrl', '=', normalizedUrl],
    });

    if (!record) {
      return null;
    }

    // info 异步更新访问时间,不阻塞查询
    if (params.touch !== false) {
      this.updateAccess(record.id).catch(() => {
        // info 更新失败忽略,不影响主流程
      });
    }

    return toCacheData(record);
  }

  // info 批量查询缓存
  async getBatch(params: {
    pageUrls: string[];
    touch?: boolean;
  }): Promise<EdgeFaviconQueryBatchResponse> {
    const urls = params.pageUrls.slice(0, FAVICON_BATCH_QUERY_LIMIT);
    const normalizedToOriginal = new Map<string, string>();
    const normalizedSet = new Set<string>();

    urls.forEach((url) => {
      const normalized = normalizePageUrl(url);
      normalizedToOriginal.set(normalized, url);
      normalizedSet.add(normalized);
    });

    if (normalizedSet.size === 0) {
      return { items: {}, hitCount: 0, missCount: 0 };
    }

    // info 通过事务调用 knex 原生 whereIn 批量查询(避开 querySql 类型限制)
    const allRecords = await this.transaction<Array<EdgeFaviconCacheModel>>(
      async (trx) => {
        return await trx(this.modelKey)
          .select('*')
          .whereIn('pageUrl', Array.from(normalizedSet));
      },
    );

    const recordMap = new Map<string, EdgeFaviconCacheModel>();
    allRecords.forEach((record) => {
      recordMap.set(record.pageUrl, record);
    });

    const items: Record<string, EdgeFaviconCacheData | null> = {};
    let hitCount = 0;
    let missCount = 0;
    const touchIds: string[] = [];

    normalizedToOriginal.forEach((originalUrl, normalizedUrl) => {
      const record = recordMap.get(normalizedUrl);
      if (record) {
        items[originalUrl] = toCacheData(record);
        if (items[originalUrl]) {
          hitCount += 1;
          if (params.touch !== false) {
            touchIds.push(record.id);
          }
        } else {
          missCount += 1;
        }
      } else {
        items[originalUrl] = null;
        missCount += 1;
      }
    });

    // info 异步批量更新访问时间
    if (touchIds.length > 0) {
      Promise.all(touchIds.map((id) => this.updateAccess(id))).catch(() => {
        // info 批量更新失败忽略
      });
    }

    return { items, hitCount, missCount };
  }

  // info 更新访问时间(LRU 依据)
  async updateAccess(recordId: string): Promise<void> {
    await this.updateSql<Partial<EdgeFaviconCacheModel>>({
      name: this.modelKey,
      id: recordId,
      data: {
        lastAccessAt: Date.now(),
      },
    });
  }

  // info 保存或更新 Favicon 缓存(委托给 faviconCacheWriter 模块)
  async saveFavicon(params: {
    pageUrl: string;
    faviconUrl?: string;
    data?: string;
    mimeType?: string;
    width?: number;
    height?: number;
    byteSize?: number;
    error?: string;
  }): Promise<EdgeFaviconCacheModel> {
    return await saveFavicon({ store: this as unknown as FaviconCacheStoreOps, ...params });
  }

  // info 标记抓取失败(委托给 faviconCacheWriter 模块)
  async markFetchError(params: { pageUrl: string; error: string }): Promise<void> {
    await markFetchError({ store: this as unknown as FaviconCacheStoreOps, ...params });
  }

  // info LRU 清理(委托给 faviconCacheMaintenance 模块)
  async cleanupLRU(params: EdgeFaviconCleanupRequest): Promise<EdgeFaviconCleanupResponse> {
    return await this.transaction(async (trx) => {
      return await cleanupLRU({ trx, modelKey: this.modelKey, params });
    });
  }

  // info 缓存统计(委托给 faviconCacheMaintenance 模块)
  async stats(queueStats: EdgeFaviconTaskQueueStats): Promise<EdgeFaviconStatsResponse> {
    return await this.transaction(async (trx) => {
      return await stats({ trx, modelKey: this.modelKey, queueStats });
    });
  }

  // info 按域名查询(分页限制,避免大量数据加载)
  async getByDomain(domain: string): Promise<EdgeFaviconCacheModel[]> {
    const result = await this.querySql<EdgeFaviconCacheModel>({
      name: this.modelKey,
      page: 1,
      pageSize: 500,
      where: ['pageDomain', '=', domain],
    });

    return result.list;
  }
}

export const EdgeFaviconCacheStore = new EdgeFaviconCacheStoreClass();
