// info Web Browser 标签页同步端点处理器
// info 使用 SyncErrorHandler + Schema 校验 + 事务管理

import { v4 as uuidV4 } from 'uuid';
import { MemorySyncStorage, type ISyncStorage } from './sync/storage';
import { NotFoundError, ValidationError } from './sync/errorHandler';
import { validateRequestBody } from './sync/schemas';
import { z } from 'zod';

// info Web Browser 标签页数据接口
interface WebBrowserTabData {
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
  // info 是否固定标签页
  pinned: boolean;
  // info 是否静音
  muted: boolean;
  // info 创建时间
  createdAt: number;
  // info 最后修改时间
  updatedAt: number;
}

// info 标签页保存请求校验
const tabSaveSchema = z.object({
  // info 标签页 ID（可选，新建时不传）
  id: z.string().optional(),
  // info 标签页 URL
  url: z.string().min(1, 'URL 不能为空'),
  // info 标签页标题
  title: z.string().max(500, '标题不能超过 500 字符'),
  // info 标签页图标
  favicon: z.string().optional(),
  // info 标签页排序位置
  position: z.number().int().nonnegative().optional().default(0),
  // info 是否固定
  pinned: z.boolean().optional().default(false),
  // info 是否静音
  muted: z.boolean().optional().default(false),
});

// info 标签页加载请求校验
const tabLoadSchema = z.object({
  // info 标签页 ID
  id: z.string().min(1, '标签页 ID 不能为空'),
});

// info 标签页列表请求校验
const tabListSchema = z.object({
  // info 是否只返回固定标签页
  pinnedOnly: z.boolean().optional(),
});

// info 标签页删除请求校验
const tabDeleteSchema = z.object({
  // info 标签页 ID
  id: z.string().min(1, '标签页 ID 不能为空'),
});

// info 标签页存储实例（TTL 7 天）
const tabStorage: ISyncStorage<WebBrowserTabData> = new MemorySyncStorage();
const TAB_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// info 保存标签页（创建或更新）
export async function webBrowserTabSaveHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, tabSaveSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { id, url, title, favicon, position, pinned, muted } = validation.data;
  const now = Date.now();

  if (id) {
    // info 更新已有标签页
    const existing = await tabStorage.read(id);
    if (!existing) {
      throw new NotFoundError('标签页', id);
    }

    const updateData: Partial<WebBrowserTabData> = {
      url,
      title,
      updatedAt: now,
    };
    if (favicon !== undefined) updateData.favicon = favicon;
    if (position !== undefined) updateData.position = position;
    if (pinned !== undefined) updateData.pinned = pinned;
    if (muted !== undefined) updateData.muted = muted;

    const updated = await tabStorage.update(id, updateData);
    if (!updated) {
      throw new NotFoundError('标签页', id);
    }

    return { tab: updated.data };
  }

  // info 创建新标签页
  const newId = uuidV4();
  const tabData: WebBrowserTabData = {
    id: newId,
    url,
    title,
    favicon,
    position,
    pinned,
    muted,
    createdAt: now,
    updatedAt: now,
  };

  await tabStorage.create(newId, tabData, TAB_TTL_MS);

  return { tab: tabData };
}

// info 加载单个标签页
export async function webBrowserTabLoadHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, tabLoadSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { id } = validation.data;
  const entry = await tabStorage.read(id);

  if (!entry) {
    throw new NotFoundError('标签页', id);
  }

  return { tab: entry.data };
}

// info 查询标签页列表
export async function webBrowserTabListHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, tabListSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { pinnedOnly } = validation.data;

  // info 查询所有标签页
  const entries = await tabStorage.list();

  // info 过滤和排序
  let tabs = entries.map((entry) => entry.data);
  if (pinnedOnly) {
    tabs = tabs.filter((t) => t.pinned);
  }
  // info 按 position 排序
  tabs.sort((a, b) => a.position - b.position);

  return {
    tabs,
    total: tabs.length,
  };
}

// info 删除标签页
export async function webBrowserTabDeleteHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, tabDeleteSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { id } = validation.data;

  const deleted = await tabStorage.delete(id);
  if (!deleted) {
    throw new NotFoundError('标签页', id);
  }

  return { deleted: true, id };
}

// info 清空标签页存储（测试用）
export async function clearWebBrowserTabs(): Promise<void> {
  await tabStorage.clear();
}