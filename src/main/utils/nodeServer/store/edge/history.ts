import { StoreStorageKey } from '../../../../consts';
import type { EdgeHistoryModel } from '../../types/edge/history';
import { ListModel } from '../listModel';

const MAX_HISTORY_COUNT = 2000;

const normalizeHistoryUrl = (url: string): string => {
  try {
    const urlObj = new URL(url);
    urlObj.hash = '';

    return urlObj.toString().replace(/\/$/, '');
  } catch {
    return url.trim().replace(/\/$/, '');
  }
};

const createHistoryId = (normalizedUrl: string): string => {
  return `history-${Buffer.from(normalizedUrl).toString('base64url')}`;
};

const isRecordableUrl = (url: string): boolean => {
  try {
    const urlObj = new URL(url);

    return ['http:', 'https:'].includes(urlObj.protocol);
  } catch {
    return false;
  }
};

class EdgeHistoryStoreClass extends ListModel {
  // info Edge历史记录表名
  modelKey = StoreStorageKey.EdgeHistoryStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  // info 初始化Edge历史记录表
  async init() {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.string('id').primary();
        table.text('url').notNullable();
        table.text('normalizedUrl').notNullable().unique();
        table.string('title').notNullable();
        table.text('favicon').nullable();
        table.integer('visitCount').notNullable();
        table.integer('firstVisitedAt').notNullable();
        table.integer('lastVisitedAt').notNullable();
        table.integer('createTime').notNullable();
        table.integer('updateTime').notNullable();
        table.index(['lastVisitedAt'], 'idx_edge_history_last_visited');
        table.index(['normalizedUrl'], 'idx_edge_history_normalized_url');
      },
    });
  }

  // info 查询历史记录
  async queryHistory(params: { page: number; pageSize: number; keyword?: string }) {
    const result = await this.querySql<EdgeHistoryModel>({
      name: this.modelKey,
      page: params.page,
      pageSize: params.pageSize,
      orderBy: ['lastVisitedAt', 'desc'],
    });
    const keyword = params.keyword?.trim().toLowerCase();

    if (!keyword) {
      return result;
    }

    const all = await this.querySql<EdgeHistoryModel>({
      name: this.modelKey,
      page: 1,
      pageSize: MAX_HISTORY_COUNT,
      orderBy: ['lastVisitedAt', 'desc'],
    });
    const filtered = all.list.filter((item) => {
      return [item.title, item.url, item.normalizedUrl].some((value) =>
        value.toLowerCase().includes(keyword),
      );
    });

    return {
      list: this.paginate({
        list: filtered,
        page: params.page,
        pageSize: params.pageSize,
      }),
      page: params.page,
      pageSize: params.pageSize,
      total: filtered.length,
    };
  }

  // info 写入或更新历史记录
  async recordVisit(params: {
    url: string;
    title?: string;
    favicon?: string;
    visitedAt?: number;
  }): Promise<EdgeHistoryModel> {
    if (!isRecordableUrl(params.url)) {
      throw new Error('URL不需要记录');
    }

    const now = Date.now();
    const visitedAt = params.visitedAt || now;
    const normalizedUrl = normalizeHistoryUrl(params.url);
    const existed = await this.getSqlById<EdgeHistoryModel>({
      name: this.modelKey,
      where: ['normalizedUrl', '=', normalizedUrl],
    });

    if (existed) {
      await this.updateSql<Partial<EdgeHistoryModel>>({
        name: this.modelKey,
        id: existed.id,
        data: {
          url: params.url,
          title: params.title?.trim() || existed.title,
          favicon: params.favicon || existed.favicon,
          visitCount: existed.visitCount + 1,
          lastVisitedAt: visitedAt,
          updateTime: now,
        },
      });
      const updated = await this.getSqlById<EdgeHistoryModel>({
        name: this.modelKey,
        id: existed.id,
      });

      if (!updated) {
        throw new Error('历史记录更新失败');
      }

      return updated;
    }

    const id = createHistoryId(normalizedUrl);
    const data: EdgeHistoryModel = {
      id,
      url: params.url,
      normalizedUrl,
      title: params.title?.trim() || params.url,
      favicon: params.favicon,
      visitCount: 1,
      firstVisitedAt: visitedAt,
      lastVisitedAt: visitedAt,
      createTime: now,
      updateTime: now,
    };

    await this.insertSql<EdgeHistoryModel>({
      name: this.modelKey,
      data,
    });
    await this.trimHistory();

    return data;
  }

  // info 删除单条历史记录
  async deleteHistory(historyId: string): Promise<boolean> {
    await this.deleteSql({
      name: this.modelKey,
      where: ['id', '=', historyId],
    });

    return true;
  }

  // info 清空历史记录
  async clearHistory(): Promise<boolean> {
    await this.truncateSql(this.modelKey);

    return true;
  }

  // info 裁剪超出容量的旧历史记录
  private async trimHistory() {
    const result = await this.querySql<EdgeHistoryModel>({
      name: this.modelKey,
      page: 1,
      pageSize: MAX_HISTORY_COUNT + 100,
      orderBy: ['lastVisitedAt', 'desc'],
    });

    if (result.total <= MAX_HISTORY_COUNT) {
      return;
    }

    const expiredItems = result.list.slice(MAX_HISTORY_COUNT);

    for (const item of expiredItems) {
      await this.deleteSql({
        name: this.modelKey,
        where: ['id', '=', item.id],
      });
    }
  }
}

export const EdgeHistoryStore = new EdgeHistoryStoreClass();
