// info Web Browser Cookie 权限同步端点处理器
// info 提供站点 Cookie 权限的保存、查询和删除功能

import { v4 as uuidV4 } from 'uuid';
import { MemorySyncStorage, type ISyncStorage } from './sync/storage';
import { NotFoundError, ValidationError } from './sync/errorHandler';
import { validateRequestBody } from './sync/schemas';
import { z } from 'zod';

// info Cookie 权限状态
type CookiePermission = 'allow' | 'block' | 'session_only';

// info Cookie 权限条目接口
interface WebBrowserCookieEntry {
  // info 条目 ID
  id: string;
  // info 站点域名
  domain: string;
  // info Cookie 权限
  permission: CookiePermission;
  // info 创建时间
  createdAt: number;
  // info 最后修改时间
  updatedAt: number;
}

// info Cookie 权限保存请求校验
const cookieSaveSchema = z.object({
  // info 条目 ID（可选，新建时不传）
  id: z.string().optional(),
  // info 站点域名
  domain: z.string().min(1, '域名不能为空').max(500, '域名不能超过 500 字符'),
  // info Cookie 权限
  permission: z.enum(['allow', 'block', 'session_only']),
});

// info Cookie 权限查询请求校验
const cookieQuerySchema = z.object({
  // info 搜索关键词
  query: z.string().optional(),
  // info 过滤权限类型
  permission: z.enum(['allow', 'block', 'session_only']).optional(),
  // info 返回条数限制
  limit: z.number().int().min(1).max(100).optional().default(50),
  // info 分页偏移
  offset: z.number().int().nonnegative().optional().default(0),
});

// info Cookie 权限删除请求校验
const cookieDeleteSchema = z.object({
  // info 条目 ID
  id: z.string().min(1, '条目 ID 不能为空'),
});

// info Cookie 存储实例
const cookieStorage: ISyncStorage<WebBrowserCookieEntry> = new MemorySyncStorage();

// info 保存 Cookie 权限（创建或更新）
export async function webBrowserCookieSaveHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ entry: WebBrowserCookieEntry }> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, cookieSaveSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { id, domain, permission } = validation.data;
  const now = Date.now();

  if (id) {
    // info 更新已有权限
    const existing = await cookieStorage.read(id);
    if (!existing) {
      throw new NotFoundError('Cookie 权限', id);
    }

    const updated = await cookieStorage.update(id, {
      domain,
      permission,
      updatedAt: now,
    } as Partial<WebBrowserCookieEntry>);

    return { entry: updated?.data ?? existing.data };
  }

  // info 检查是否已有相同域名的权限
  const existingEntries = await cookieStorage.list();
  const existing = existingEntries.find((e) => e.data.domain === domain);

  if (existing) {
    // info 更新已有权限
    const updated = await cookieStorage.update(existing.id, {
      permission,
      updatedAt: now,
    } as Partial<WebBrowserCookieEntry>);

    return { entry: updated?.data ?? existing.data };
  }

  // info 创建新权限
  const newId = uuidV4();
  const entryData: WebBrowserCookieEntry = {
    id: newId,
    domain,
    permission,
    createdAt: now,
    updatedAt: now,
  };

  await cookieStorage.create(newId, entryData);

  return { entry: entryData };
}

// info 查询 Cookie 权限列表
export async function webBrowserCookieListHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ entries: WebBrowserCookieEntry[]; total: number; limit: number; offset: number }> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, cookieQuerySchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { query, permission, limit, offset } = validation.data;

  // info 查询所有权限
  let entries = await cookieStorage.list();

  // info 按更新时间降序排列
  entries.sort((a, b) => b.data.updatedAt - a.data.updatedAt);

  // info 权限过滤
  if (permission) {
    entries = entries.filter((e) => e.data.permission === permission);
  }

  // info 关键词搜索
  if (query) {
    const lowerQuery = query.toLowerCase();
    entries = entries.filter((e) => e.data.domain.toLowerCase().includes(lowerQuery));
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

// info 删除 Cookie 权限
export async function webBrowserCookieDeleteHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ deleted: boolean; id: string }> {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, cookieDeleteSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { id } = validation.data;
  const deleted = await cookieStorage.delete(id);

  if (!deleted) {
    throw new NotFoundError('Cookie 权限', id);
  }

  return { deleted: true, id };
}

// info 清空 Cookie 存储（测试用）
export async function clearWebBrowserCookies(): Promise<void> {
  await cookieStorage.clear();
}