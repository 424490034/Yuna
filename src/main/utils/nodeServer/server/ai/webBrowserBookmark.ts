// info Web Browser 书签同步端点处理器
// info 提供书签的 CRUD 操作，支持文件夹层级结构

import { v4 as uuidV4 } from 'uuid';
import { MemorySyncStorage, type ISyncStorage } from './sync/storage';
import { NotFoundError, ValidationError } from './sync/errorHandler';
import { validateRequestBody } from './sync/schemas';
import { z } from 'zod';

// info 书签数据接口
interface WebBrowserBookmark {
  // info 书签 ID
  id: string;
  // info 书签标题
  title: string;
  // info 书签 URL
  url: string;
  // info 图标 URL
  favicon?: string;
  // info 父文件夹 ID（null 表示根目录）
  parentId: string | null;
  // info 是否为文件夹
  isFolder: boolean;
  // info 排序位置
  position: number;
  // info 创建时间
  createdAt: number;
  // info 最后修改时间
  updatedAt: number;
}

// info 书签保存请求校验
const bookmarkSaveSchema = z.object({
  // info 书签 ID（可选，新建时不传）
  id: z.string().optional(),
  // info 书签标题
  title: z.string().min(1, '标题不能为空').max(500, '标题不能超过 500 字符'),
  // info 书签 URL（文件夹时可选）
  url: z.string().optional().default(''),
  // info 图标 URL
  favicon: z.string().optional(),
  // info 父文件夹 ID
  parentId: z.string().nullable().optional().default(null),
  // info 是否为文件夹
  isFolder: z.boolean().optional().default(false),
  // info 排序位置
  position: z.number().int().nonnegative().optional().default(0),
});

// info 书签列表请求校验
const bookmarkListSchema = z.object({
  // info 父文件夹 ID（null 表示根目录）
  parentId: z.string().nullable().optional().default(null),
});

// info 书签删除请求校验
const bookmarkDeleteSchema = z.object({
  // info 书签 ID
  id: z.string().min(1, '书签 ID 不能为空'),
});

// info 书签存储实例
const bookmarkStorage: ISyncStorage<WebBrowserBookmark> = new MemorySyncStorage();

// info 保存书签（创建或更新）
export async function webBrowserBookmarkSaveHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, bookmarkSaveSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { id, title, url, favicon, parentId, isFolder, position } = validation.data;
  const now = Date.now();

  if (id) {
    // info 更新已有书签
    const existing = await bookmarkStorage.read(id);
    if (!existing) {
      throw new NotFoundError('书签', id);
    }

    const updateData: Partial<WebBrowserBookmark> = {
      title,
      updatedAt: now,
    };
    if (url !== undefined) updateData.url = url;
    if (favicon !== undefined) updateData.favicon = favicon;
    if (parentId !== undefined) updateData.parentId = parentId;
    if (isFolder !== undefined) updateData.isFolder = isFolder;
    if (position !== undefined) updateData.position = position;

    const updated = await bookmarkStorage.update(id, updateData);
    if (!updated) {
      throw new NotFoundError('书签', id);
    }

    return { bookmark: updated.data };
  }

  // info 创建新书签
  const newId = uuidV4();
  const bookmarkData: WebBrowserBookmark = {
    id: newId,
    title,
    url: url || '',
    favicon,
    parentId,
    isFolder,
    position,
    createdAt: now,
    updatedAt: now,
  };

  await bookmarkStorage.create(newId, bookmarkData);

  return { bookmark: bookmarkData };
}

// info 查询书签列表
export async function webBrowserBookmarkListHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, bookmarkListSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { parentId } = validation.data;

  // info 查询所有书签
  const entries = await bookmarkStorage.list();

  // info 按 parentId 过滤
  const bookmarks = entries
    .map((entry) => entry.data)
    .filter((b) => b.parentId === parentId);

  // info 按 position 排序
  bookmarks.sort((a, b) => a.position - b.position);

  return {
    bookmarks,
    total: bookmarks.length,
  };
}

// info 删除书签（含子书签）
export async function webBrowserBookmarkDeleteHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, bookmarkDeleteSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { id } = validation.data;

  const bookmark = await bookmarkStorage.read(id);
  if (!bookmark) {
    throw new NotFoundError('书签', id);
  }

  const deletedIds: string[] = [id];

  // info 如果是文件夹，递归删除所有子书签
  if (bookmark.data.isFolder) {
    const allEntries = await bookmarkStorage.list();
    const children = allEntries
      .map((e) => e.data)
      .filter((b) => b.parentId === id);

    for (const child of children) {
      await bookmarkStorage.delete(child.id);
      deletedIds.push(child.id);
    }
  }

  await bookmarkStorage.delete(id);

  return { deleted: true, id, deletedIds };
}

// info 清空书签存储（测试用）
export async function clearWebBrowserBookmarks(): Promise<void> {
  await bookmarkStorage.clear();
}