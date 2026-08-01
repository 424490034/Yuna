// info Web Search 搜索历史同步端点处理器
// info 提供搜索历史的记录、查询、删除功能，支持搜索历史管理

import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { MemorySyncStorage } from './sync/storage';
import { validateRequestBody } from './sync/schemas';
import { ValidationError, NotFoundError } from './sync/errorHandler';

// info 搜索历史条目接口
export interface WebSearchHistoryEntry {
  // info 历史条目 ID
  id: string;
  // info 搜索关键词
  query: string;
  // info 搜索提供者 ID
  providerId?: string;
  // info 搜索结果数量
  resultCount: number;
  // info 搜索状态
  status: 'completed' | 'failed' | 'timeout';
  // info 搜索耗时（毫秒）
  durationMs?: number;
  // info 搜索时间戳
  searchedAt: number;
  // info 话题 ID（关联的对话）
  topicId?: string;
}

// info 搜索历史保存校验 schema
const saveSchema = z.object({
  query: z.string().min(1, '搜索关键词不能为空'),
  providerId: z.string().optional(),
  resultCount: z.number().int().min(0).default(0),
  status: z.enum(['completed', 'failed', 'timeout']).default('completed'),
  durationMs: z.number().int().min(0).optional(),
  topicId: z.string().optional(),
});

// info 搜索历史查询校验 schema
const querySchema = z.object({
  query: z.string().optional(),
  topicId: z.string().optional(),
  limit: z.number().int().min(1).max(100).default(20),
  offset: z.number().int().min(0).default(0),
});

// info 搜索历史删除校验 schema
const deleteSchema = z.object({
  id: z.string().min(1, '条目 ID 不能为空').optional(),
  clearAll: z.boolean().optional(),
});

// info 搜索历史存储实例
const searchHistoryStorage = new MemorySyncStorage<WebSearchHistoryEntry>();

// info 记录搜索历史
export async function webSearchHistorySaveHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ entry: WebSearchHistoryEntry }> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, saveSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const data = validation.data;
  const now = Date.now();
  const id = uuidv4();

  const entry: WebSearchHistoryEntry = {
    id,
    query: data.query,
    providerId: data.providerId,
    resultCount: data.resultCount,
    status: data.status,
    durationMs: data.durationMs,
    searchedAt: now,
    topicId: data.topicId,
  };

  await searchHistoryStorage.create(id, entry);

  return { entry };
}

// info 查询搜索历史
export async function webSearchHistoryQueryHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{
  entries: WebSearchHistoryEntry[];
  total: number;
  limit: number;
  offset: number;
}> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, querySchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { query, topicId, limit, offset } = validation.data;

  // info 获取所有条目并按时间倒序排序
  let entries = await searchHistoryStorage.list({
    orderBy: 'createdAt',
    orderDirection: 'desc',
  });

  // info 过滤
  if (query) {
    const lowerQuery = query.toLowerCase();
    entries = entries.filter(
      (e) =>
        e.data.query.toLowerCase().includes(lowerQuery) ||
        (e.data.providerId && e.data.providerId.toLowerCase().includes(lowerQuery)),
    );
  }

  if (topicId) {
    entries = entries.filter((e) => e.data.topicId === topicId);
  }

  const total = entries.length;
  const paginated = entries.slice(offset, offset + limit);

  return {
    entries: paginated.map((e) => e.data),
    total,
    limit,
    offset,
  };
}

// info 删除搜索历史
export async function webSearchHistoryDeleteHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ deleted: boolean; id?: string; count?: number }> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, deleteSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { id, clearAll } = validation.data;

  // info 清空所有搜索历史
  if (clearAll) {
    const allEntries = await searchHistoryStorage.list();
    const count = allEntries.length;
    await searchHistoryStorage.clear();
    return { deleted: true, count };
  }

  // info 删除单条记录
  if (id) {
    const exists = await searchHistoryStorage.exists(id);
    if (!exists) {
      throw new NotFoundError('搜索历史', id);
    }
    await searchHistoryStorage.delete(id);
    return { deleted: true, id };
  }

  throw new ValidationError([{ field: 'id', message: '必须提供 id 或 clearAll' }]);
}

// info 清空搜索历史（测试用）
export async function clearWebSearchHistory(): Promise<void> {
  await searchHistoryStorage.clear();
}