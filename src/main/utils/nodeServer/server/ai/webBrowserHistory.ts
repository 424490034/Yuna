// info Web Browser 浏览历史同步端点处理器
// info 提供浏览历史记录、查询和清理功能

import { v4 as uuidV4 } from 'uuid';
import { MemorySyncStorage, type ISyncStorage } from './sync/storage';
import { NotFoundError, ValidationError } from './sync/errorHandler';
import { validateRequestBody } from './sync/schemas';
import { z } from 'zod';

// info 浏览历史条目接口
interface WebBrowserHistoryEntry {
  // info 历史条目 ID
  id: string;
  // info 页面 URL
  url: string;
  // info 页面标题
  title: string;
  // info 图标 URL
  favicon?: string;
  // info 访问时间戳
  visitedAt: number;
  // info 访问次数
  visitCount: number;
}

// info 历史记录保存请求校验
const historySaveSchema = z.object({
  // info 页面 URL
  url: z.string().min(1, 'URL 不能为空'),
  // info 页面标题
  title: z.string().max(500, '标题不能超过 500 字符'),
  // info 图标 URL
  favicon: z.string().optional(),
});

// info 历史记录查询请求校验
const historyQuerySchema = z.object({
  // info 搜索关键词
  query: z.string().optional(),
  // info 返回条数限制
  limit: z.number().int().min(1).max(100).optional().default(50),
  // info 分页偏移
  offset: z.number().int().nonnegative().optional().default(0),
});

// info 历史记录删除请求校验
const historyDeleteSchema = z.object({
  // info 历史条目 ID
  id: z.string().optional(),
  // info 是否清空所有历史
  clearAll: z.boolean().optional(),
});

// info 历史记录存储实例（TTL 90 天）
const historyStorage: ISyncStorage<WebBrowserHistoryEntry> = new MemorySyncStorage();
const HISTORY_TTL_MS = 90 * 24 * 60 * 60 * 1000;

// info 记录浏览历史
export async function webBrowserHistorySaveHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ entry: WebBrowserHistoryEntry }> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, historySaveSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { url, title, favicon } = validation.data;
  const now = Date.now();

  // info 查找是否已有相同 URL 的历史记录
  const existingEntries = await historyStorage.list();
  const existing = existingEntries.find((e) => e.data.url === url);

  if (existing) {
    // info 更新已有记录：增加访问次数
    const updated = await historyStorage.update(existing.id, {
      title,
      favicon,
      visitedAt: now,
      visitCount: (existing.data.visitCount || 0) + 1,
    } as Partial<WebBrowserHistoryEntry>);

    return { entry: updated?.data ?? existing.data };
  }

  // info 创建新记录
  const newId = uuidV4();
  const entryData: WebBrowserHistoryEntry = {
    id: newId,
    url,
    title,
    favicon,
    visitedAt: now,
    visitCount: 1,
  };

  await historyStorage.create(newId, entryData, HISTORY_TTL_MS);

  return { entry: entryData };
}

// info 查询浏览历史
export async function webBrowserHistoryQueryHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, historyQuerySchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { query, limit, offset } = validation.data;

  // info 查询所有历史记录
  let entries = await historyStorage.list();

  // info 按访问时间降序排列
  entries.sort((a, b) => b.data.visitedAt - a.data.visitedAt);

  // info 关键词搜索
  if (query) {
    const lowerQuery = query.toLowerCase();
    entries = entries.filter(
      (e) =>
        e.data.title.toLowerCase().includes(lowerQuery) ||
        e.data.url.toLowerCase().includes(lowerQuery),
    );
  }

  const total = entries.length;

  // info 分页
  const paginated = entries.slice(offset, offset + limit);

  return {
    entries: paginated.map((e) => e.data),
    total,
    limit,
    offset,
  };
}

// info 删除浏览历史
export async function webBrowserHistoryDeleteHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, historyDeleteSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { id, clearAll } = validation.data;

  if (clearAll) {
    // info 清空所有历史
    const entries = await historyStorage.list();
    for (const entry of entries) {
      await historyStorage.delete(entry.id);
    }
    return { deleted: true, count: entries.length };
  }

  if (id) {
    // info 删除单条历史
    const deleted = await historyStorage.delete(id);
    if (!deleted) {
      throw new NotFoundError('历史记录', id);
    }
    return { deleted: true, id };
  }

  throw new ValidationError([{ field: 'id', message: '必须提供 id 或 clearAll' }]);
}

// info 清空历史存储（测试用）
export async function clearWebBrowserHistory(): Promise<void> {
  await historyStorage.clear();
}