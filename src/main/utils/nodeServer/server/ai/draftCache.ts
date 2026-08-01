// info 草稿缓存端点处理器
// info 使用 SyncErrorHandler + Schema 校验 + 事务管理

import { MemorySyncStorage, type ISyncStorage } from './sync/storage';
import { ValidationError } from './sync/errorHandler';
import { validateRequestBody } from './sync/schemas';
import {
  draftSaveSchema,
  draftLoadSchema,
  draftRemoveSchema,
} from './sync/schemas';

// info 草稿数据接口
interface DraftData {
  // info 话题 ID
  topicId: string;
  // info 草稿文本
  text: string;
  // info 草稿 token 列表
  tokens?: Array<{
    type: string;
    content: string;
    position: number;
  }>;
  // info 最后修改时间
  updatedAt: number;
}

// info 草稿缓存存储实例（TTL 24 小时）
const draftStorage: ISyncStorage<DraftData> = new MemorySyncStorage();

// info 草稿 TTL（24 小时）
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

// info 保存草稿
export async function draftSaveHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, draftSaveSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { topicId, draft } = validation.data;
  const draftData: DraftData = {
    topicId,
    text: draft.text,
    tokens: draft.tokens,
    updatedAt: Date.now(),
  };

  // info 保存到存储（使用 topicId 作为 key）
  // info 先尝试更新，不存在则创建（处理并发竞争）
  const exists = await draftStorage.exists(topicId);
  if (exists) {
    await draftStorage.update(topicId, draftData);
  } else {
    try {
      await draftStorage.create(topicId, draftData, DRAFT_TTL_MS);
    } catch {
      // info 并发场景下可能已被其他请求创建，回退到更新
      await draftStorage.update(topicId, draftData);
    }
  }

  return { saved: true, topicId };
}

// info 加载草稿
export async function draftLoadHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, draftLoadSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { topicId } = validation.data;
  const entry = await draftStorage.read(topicId);

  if (!entry) {
    return { topicId, draft: null };
  }

  return {
    topicId,
    draft: {
      text: entry.data.text,
      tokens: entry.data.tokens,
      updatedAt: entry.data.updatedAt,
    },
  };
}

// info 删除草稿
export async function draftRemoveHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, draftRemoveSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { topicId } = validation.data;
  const deleted = await draftStorage.delete(topicId);

  return { removed: deleted, topicId };
}

// info 清理过期草稿（定时任务调用）
export async function draftCleanExpired() {
  const cleaned = await draftStorage.cleanExpired();
  return { cleaned };
}