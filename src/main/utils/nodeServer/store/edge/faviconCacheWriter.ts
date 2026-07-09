import type {
  EdgeFaviconCacheModel,
} from '../../types/edge/faviconCache';
import { extractDomain, normalizePageUrl } from '../../utils/urlNormalize';

// info Favicon缓存存储操作接口(供 saveFavicon/markFetchError 使用)
export interface FaviconCacheStoreOps {
  // info 数据库表名
  modelKey: string;
  // info 按条件查询单条记录
  getSqlById<T>(data: { name: string; id?: string; where?: (string | number)[] }): Promise<T | undefined>;
  // info 更新记录
  updateSql<T>(data: { name: string; id: string; data: Partial<T> }): Promise<boolean>;
  // info 插入记录
  insertSql<T>(data: { name: string; data: T }): Promise<number[] | number | undefined>;
}

// info 生成 Favicon 缓存记录ID
const createFaviconId = (normalizedUrl: string): string => {
  return `favicon-${Buffer.from(normalizedUrl).toString('base64url')}`;
};

// info 保存Favicon参数接口
interface SaveFaviconParams {
  // info 存储操作实例
  store: FaviconCacheStoreOps;
  // info 页面URL
  pageUrl: string;
  // info 图标原始URL
  faviconUrl?: string;
  // info base64编码数据
  data?: string;
  // info MIME类型
  mimeType?: string;
  // info 图标宽度
  width?: number;
  // info 图标高度
  height?: number;
  // info 原始字节数
  byteSize?: number;
  // info 错误信息
  error?: string;
}

// info 标记抓取失败参数接口
interface MarkFetchErrorParams {
  // info 存储操作实例
  store: FaviconCacheStoreOps;
  // info 页面URL
  pageUrl: string;
  // info 错误信息
  error: string;
}

// info 保存或更新 Favicon 缓存(upsert)
export async function saveFavicon(
  saveParams: SaveFaviconParams,
): Promise<EdgeFaviconCacheModel> {
  const { store, pageUrl, faviconUrl, data, mimeType, width, height, byteSize, error } = saveParams;
  const now = Date.now();
  const normalizedUrl = normalizePageUrl(pageUrl);
  const domain = extractDomain(normalizedUrl);
  const existed = await store.getSqlById<EdgeFaviconCacheModel>({
    name: store.modelKey,
    where: ['pageUrl', '=', normalizedUrl],
  });

  if (existed) {
    const updates: Partial<EdgeFaviconCacheModel> = {
      faviconUrl: faviconUrl ?? existed.faviconUrl,
      data: data ?? existed.data,
      mimeType: mimeType ?? existed.mimeType,
      width: width ?? existed.width,
      height: height ?? existed.height,
      byteSize: byteSize ?? existed.byteSize,
      lastFetchAt: now,
      fetchCount: existed.fetchCount + 1,
      lastError: error,
      updateTime: now,
    };

    await store.updateSql<Partial<EdgeFaviconCacheModel>>({
      name: store.modelKey,
      id: existed.id,
      data: updates,
    });

    const updated = await store.getSqlById<EdgeFaviconCacheModel>({
      name: store.modelKey,
      id: existed.id,
    });

    if (!updated) {
      throw new Error('Favicon缓存更新后查询失败');
    }

    return updated;
  }

  const newRecord: EdgeFaviconCacheModel = {
    id: createFaviconId(normalizedUrl),
    pageUrl: normalizedUrl,
    pageDomain: domain,
    faviconUrl,
    data,
    mimeType,
    width,
    height,
    byteSize,
    lastAccessAt: now,
    fetchCount: 1,
    lastFetchAt: now,
    lastError: error,
    createTime: now,
    updateTime: now,
  };

  await store.insertSql<EdgeFaviconCacheModel>({
    name: store.modelKey,
    data: newRecord,
  });

  return newRecord;
}

// info 标记抓取失败(仅更新错误信息,不覆盖已有数据)
export async function markFetchError(
  markParams: MarkFetchErrorParams,
): Promise<void> {
  const { store, pageUrl, error } = markParams;
  const now = Date.now();
  const normalizedUrl = normalizePageUrl(pageUrl);
  const domain = extractDomain(normalizedUrl);
  const existed = await store.getSqlById<EdgeFaviconCacheModel>({
    name: store.modelKey,
    where: ['pageUrl', '=', normalizedUrl],
  });

  if (existed) {
    await store.updateSql<Partial<EdgeFaviconCacheModel>>({
      name: store.modelKey,
      id: existed.id,
      data: {
        lastError: error,
        lastFetchAt: now,
        fetchCount: existed.fetchCount + 1,
        updateTime: now,
      },
    });

    return;
  }

  await store.insertSql<EdgeFaviconCacheModel>({
    name: store.modelKey,
    data: {
      id: createFaviconId(normalizedUrl),
      pageUrl: normalizedUrl,
      pageDomain: domain,
      lastError: error,
      lastAccessAt: now,
      fetchCount: 1,
      lastFetchAt: now,
      createTime: now,
      updateTime: now,
    },
  });
}
