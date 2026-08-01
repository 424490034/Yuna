// info Web Browser 下载历史同步端点处理器
// info 提供下载历史的记录、查询和删除功能

import { v4 as uuidV4 } from 'uuid';
import { MemorySyncStorage, type ISyncStorage } from './sync/storage';
import { NotFoundError, ValidationError } from './sync/errorHandler';
import { validateRequestBody } from './sync/schemas';
import { z } from 'zod';

// info 下载状态枚举
type DownloadStatus = 'completed' | 'failed' | 'cancelled' | 'in_progress';

// info 下载历史条目接口
interface WebBrowserDownloadEntry {
  // info 下载条目 ID
  id: string;
  // info 下载 URL
  url: string;
  // info 文件名
  filename: string;
  // info 文件大小（字节）
  fileSize: number;
  // info MIME 类型
  mimeType: string;
  // info 保存路径
  savePath: string;
  // info 下载状态
  status: DownloadStatus;
  // info 下载开始时间
  startedAt: number;
  // info 下载完成时间
  completedAt?: number;
  // info 下载进度（0-100）
  progress: number;
  // info 来源页面 URL
  sourceUrl?: string;
}

// info 下载记录保存请求校验
const downloadSaveSchema = z.object({
  // info 下载 URL
  url: z.string().min(1, '下载 URL 不能为空'),
  // info 文件名
  filename: z.string().min(1, '文件名不能为空'),
  // info 文件大小
  fileSize: z.number().int().nonnegative().optional().default(0),
  // info MIME 类型
  mimeType: z.string().optional().default(''),
  // info 保存路径
  savePath: z.string().optional().default(''),
  // info 下载状态
  status: z.enum(['completed', 'failed', 'cancelled', 'in_progress']).optional().default('completed'),
  // info 下载进度
  progress: z.number().int().min(0).max(100).optional().default(100),
  // info 来源页面 URL
  sourceUrl: z.string().optional(),
});

// info 下载历史查询请求校验
const downloadQuerySchema = z.object({
  // info 搜索关键词
  query: z.string().optional(),
  // info 过滤状态
  status: z.enum(['completed', 'failed', 'cancelled', 'in_progress']).optional(),
  // info 返回条数限制
  limit: z.number().int().min(1).max(100).optional().default(50),
  // info 分页偏移
  offset: z.number().int().nonnegative().optional().default(0),
});

// info 下载记录删除请求校验
const downloadDeleteSchema = z.object({
  // info 下载条目 ID
  id: z.string().optional(),
  // info 是否清空所有下载历史
  clearAll: z.boolean().optional(),
});

// info 下载历史存储实例
const downloadStorage: ISyncStorage<WebBrowserDownloadEntry> = new MemorySyncStorage();

// info 记录下载历史
export async function webBrowserDownloadSaveHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ entry: WebBrowserDownloadEntry }> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, downloadSaveSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { url, filename, fileSize, mimeType, savePath, status, progress, sourceUrl } = validation.data;
  const now = Date.now();

  // info 创建新记录
  const newId = uuidV4();
  const entryData: WebBrowserDownloadEntry = {
    id: newId,
    url,
    filename,
    fileSize,
    mimeType,
    savePath,
    status,
    progress,
    sourceUrl,
    startedAt: now,
    completedAt: status === 'completed' ? now : undefined,
  };

  await downloadStorage.create(newId, entryData);

  return { entry: entryData };
}

// info 查询下载历史
export async function webBrowserDownloadQueryHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ entries: WebBrowserDownloadEntry[]; total: number; limit: number; offset: number }> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, downloadQuerySchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { query, status, limit, offset } = validation.data;

  // info 查询所有下载记录
  let entries = await downloadStorage.list();

  // info 按开始时间降序排列
  entries.sort((a, b) => b.data.startedAt - a.data.startedAt);

  // info 状态过滤
  if (status) {
    entries = entries.filter((e) => e.data.status === status);
  }

  // info 关键词搜索
  if (query) {
    const lowerQuery = query.toLowerCase();
    entries = entries.filter(
      (e) =>
        e.data.filename.toLowerCase().includes(lowerQuery) ||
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

// info 删除下载历史
export async function webBrowserDownloadDeleteHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ deleted: boolean; id?: string; count?: number }> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, downloadDeleteSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { id, clearAll } = validation.data;

  if (clearAll) {
    // info 清空所有下载历史
    const entries = await downloadStorage.list();
    for (const entry of entries) {
      await downloadStorage.delete(entry.id);
    }
    return { deleted: true, count: entries.length };
  }

  if (id) {
    // info 删除单条下载记录
    const deleted = await downloadStorage.delete(id);
    if (!deleted) {
      throw new NotFoundError('下载记录', id);
    }
    return { deleted: true, id };
  }

  throw new ValidationError([{ field: 'id', message: '必须提供 id 或 clearAll' }]);
}

// info 清空下载存储（测试用）
export async function clearWebBrowserDownloads(): Promise<void> {
  await downloadStorage.clear();
}