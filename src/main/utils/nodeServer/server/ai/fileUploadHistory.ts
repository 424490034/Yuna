// info File Upload 文件上传历史同步端点处理器
// info 提供文件上传历史的记录、查询、删除功能，支持上传状态追踪

import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { MemorySyncStorage } from './sync/storage';
import { validateRequestBody } from './sync/schemas';
import { ValidationError, NotFoundError } from './sync/errorHandler';

// info 文件上传状态
type UploadStatus = 'pending' | 'uploading' | 'completed' | 'failed' | 'cancelled';

// info 文件上传历史条目接口
export interface FileUploadHistoryEntry {
  // info 上传条目 ID
  id: string;
  // info 文件名
  filename: string;
  // info 文件大小（字节）
  fileSize: number;
  // info MIME 类型
  mimeType: string;
  // info 文件路径
  filePath: string;
  // info 上传状态
  status: UploadStatus;
  // info 上传进度（0-100）
  progress: number;
  // info 上传耗时（毫秒）
  durationMs?: number;
  // info 错误信息
  errorMessage?: string;
  // info 话题 ID（关联的对话）
  topicId?: string;
  // info 上传开始时间
  startedAt: number;
  // info 上传完成时间
  completedAt?: number;
}

// info 文件上传历史保存校验 schema
const saveSchema = z.object({
  filename: z.string().min(1, '文件名不能为空'),
  fileSize: z.number().int().min(0).default(0),
  mimeType: z.string().default('application/octet-stream'),
  filePath: z.string().default(''),
  status: z.enum(['pending', 'uploading', 'completed', 'failed', 'cancelled']).default('completed'),
  progress: z.number().int().min(0).max(100).default(100),
  durationMs: z.number().int().min(0).optional(),
  errorMessage: z.string().optional(),
  topicId: z.string().optional(),
});

// info 文件上传历史查询校验 schema
const querySchema = z.object({
  query: z.string().optional(),
  status: z.enum(['pending', 'uploading', 'completed', 'failed', 'cancelled']).optional(),
  topicId: z.string().optional(),
  limit: z.number().int().min(1).max(100).default(20),
  offset: z.number().int().min(0).default(0),
});

// info 文件上传历史删除校验 schema
const deleteSchema = z.object({
  id: z.string().min(1, '条目 ID 不能为空').optional(),
  clearAll: z.boolean().optional(),
});

// info 文件上传历史存储实例
const fileUploadStorage = new MemorySyncStorage<FileUploadHistoryEntry>();

// info 记录文件上传
export async function fileUploadHistorySaveHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ entry: FileUploadHistoryEntry }> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, saveSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const data = validation.data;
  const now = Date.now();
  const id = uuidv4();

  const entry: FileUploadHistoryEntry = {
    id,
    filename: data.filename,
    fileSize: data.fileSize,
    mimeType: data.mimeType,
    filePath: data.filePath,
    status: data.status,
    progress: data.progress,
    durationMs: data.durationMs,
    errorMessage: data.errorMessage,
    topicId: data.topicId,
    startedAt: now,
    completedAt: data.status === 'completed' || data.status === 'failed' ? now : undefined,
  };

  await fileUploadStorage.create(id, entry);

  return { entry };
}

// info 查询文件上传历史
export async function fileUploadHistoryQueryHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{
  entries: FileUploadHistoryEntry[];
  total: number;
  limit: number;
  offset: number;
}> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, querySchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { query, status, topicId, limit, offset } = validation.data;

  // info 获取所有条目并按时间倒序排序
  let entries = await fileUploadStorage.list({
    orderBy: 'createdAt',
    orderDirection: 'desc',
  });

  // info 过滤
  if (query) {
    const lowerQuery = query.toLowerCase();
    entries = entries.filter(
      (e) =>
        e.data.filename.toLowerCase().includes(lowerQuery) ||
        e.data.mimeType.toLowerCase().includes(lowerQuery),
    );
  }

  if (status) {
    entries = entries.filter((e) => e.data.status === status);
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

// info 删除文件上传历史
export async function fileUploadHistoryDeleteHandler({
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

  // info 清空所有上传历史
  if (clearAll) {
    const allEntries = await fileUploadStorage.list();
    const count = allEntries.length;
    await fileUploadStorage.clear();
    return { deleted: true, count };
  }

  // info 删除单条记录
  if (id) {
    const exists = await fileUploadStorage.exists(id);
    if (!exists) {
      throw new NotFoundError('文件上传历史', id);
    }
    await fileUploadStorage.delete(id);
    return { deleted: true, id };
  }

  throw new ValidationError([{ field: 'id', message: '必须提供 id 或 clearAll' }]);
}

// info 清空文件上传历史（测试用）
export async function clearFileUploadHistory(): Promise<void> {
  await fileUploadStorage.clear();
}