// info Web Browser 会话同步端点处理器
// info 提供浏览器会话的保存、加载、列表和删除功能
// info 会话包含所有打开的标签页及其状态快照

import { v4 as uuidV4 } from 'uuid';
import { MemorySyncStorage, type ISyncStorage } from './sync/storage';
import { NotFoundError, ValidationError } from './sync/errorHandler';
import { validateRequestBody } from './sync/schemas';
import { z } from 'zod';

// info 会话标签页快照
interface SessionTabSnapshot {
  // info 标签页 ID
  id: string;
  // info 标签页 URL
  url: string;
  // info 标签页标题
  title: string;
  // info 标签页图标
  favicon?: string;
  // info 标签页排序位置
  position: number;
  // info 是否固定
  pinned: boolean;
  // info 是否静音
  muted: boolean;
}

// info 浏览器会话接口
interface WebBrowserSession {
  // info 会话 ID
  id: string;
  // info 会话名称
  name: string;
  // info 标签页快照列表
  tabs: SessionTabSnapshot[];
  // info 创建时间
  createdAt: number;
  // info 最后修改时间
  updatedAt: number;
}

// info 会话保存请求校验
const sessionSaveSchema = z.object({
  // info 会话 ID（可选，新建时不传）
  id: z.string().optional(),
  // info 会话名称
  name: z.string().min(1, '会话名称不能为空').max(200, '会话名称不能超过 200 字符'),
  // info 标签页快照列表
  tabs: z.array(
    z.object({
      id: z.string(),
      url: z.string().min(1),
      title: z.string(),
      favicon: z.string().optional(),
      position: z.number().int().nonnegative(),
      pinned: z.boolean(),
      muted: z.boolean(),
    }),
  ),
});

// info 会话查询请求校验
const sessionQuerySchema = z.object({
  // info 搜索关键词
  query: z.string().optional(),
  // info 返回条数限制
  limit: z.number().int().min(1).max(50).optional().default(20),
  // info 分页偏移
  offset: z.number().int().nonnegative().optional().default(0),
});

// info 会话加载请求校验
const sessionLoadSchema = z.object({
  // info 会话 ID
  id: z.string().min(1, '会话 ID 不能为空'),
});

// info 会话删除请求校验
const sessionDeleteSchema = z.object({
  // info 会话 ID
  id: z.string().min(1, '会话 ID 不能为空'),
});

// info 会话存储实例
const sessionStorage: ISyncStorage<WebBrowserSession> = new MemorySyncStorage();

// info 保存浏览器会话（创建或更新）
export async function webBrowserSessionSaveHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ session: WebBrowserSession }> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, sessionSaveSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { id, name, tabs } = validation.data;
  const now = Date.now();

  if (id) {
    // info 更新已有会话
    const existing = await sessionStorage.read(id);
    if (!existing) {
      throw new NotFoundError('浏览器会话', id);
    }

    const updated = await sessionStorage.update(id, {
      name,
      tabs,
      updatedAt: now,
    } as Partial<WebBrowserSession>);

    return { session: updated?.data ?? existing.data };
  }

  // info 创建新会话
  const newId = uuidV4();
  const sessionData: WebBrowserSession = {
    id: newId,
    name,
    tabs,
    createdAt: now,
    updatedAt: now,
  };

  await sessionStorage.create(newId, sessionData);

  return { session: sessionData };
}

// info 加载浏览器会话
export async function webBrowserSessionLoadHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ session: WebBrowserSession }> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, sessionLoadSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { id } = validation.data;
  const entry = await sessionStorage.read(id);

  if (!entry) {
    throw new NotFoundError('浏览器会话', id);
  }

  return { session: entry.data };
}

// info 查询会话列表
export async function webBrowserSessionListHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ sessions: WebBrowserSession[]; total: number; limit: number; offset: number }> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, sessionQuerySchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { query, limit, offset } = validation.data;

  // info 查询所有会话
  let entries = await sessionStorage.list();

  // info 按更新时间降序排列
  entries.sort((a, b) => b.data.updatedAt - a.data.updatedAt);

  // info 关键词搜索
  if (query) {
    const lowerQuery = query.toLowerCase();
    entries = entries.filter((e) => e.data.name.toLowerCase().includes(lowerQuery));
  }

  const total = entries.length;

  // info 分页
  const paginated = entries.slice(offset, offset + limit);

  return {
    sessions: paginated.map((e) => e.data),
    total,
    limit,
    offset,
  };
}

// info 删除浏览器会话
export async function webBrowserSessionDeleteHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ deleted: boolean; id: string }> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, sessionDeleteSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { id } = validation.data;
  const deleted = await sessionStorage.delete(id);

  if (!deleted) {
    throw new NotFoundError('浏览器会话', id);
  }

  return { deleted: true, id };
}

// info 清空会话存储（测试用）
export async function clearWebBrowserSessions(): Promise<void> {
  await sessionStorage.clear();
}