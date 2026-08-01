// info 输入历史端点处理器
// info 使用 SyncErrorHandler + Schema 校验

import { MemorySyncStorage, type ISyncStorage } from './sync/storage';
import { ValidationError } from './sync/errorHandler';
import { validateRequestBody } from './sync/schemas';
import { inputHistoryQuerySchema, inputHistoryRecordSchema } from './sync/schemas';

// info 输入历史记录接口
interface InputHistoryEntry {
  // info 消息 ID
  id: string;
  // info 话题 ID
  topicId: string;
  // info 消息文本
  text: string;
  // info 创建时间
  createdAt: number;
}

// info 输入历史存储实例（TTL 7 天）
const historyStorage: ISyncStorage<InputHistoryEntry> = new MemorySyncStorage();

// info 历史 TTL（7 天）
const HISTORY_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// info 记录输入历史（对外暴露端点）
export async function inputHistoryRecordHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(
    requestBody.body,
    inputHistoryRecordSchema,
  );
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { topicId, messageId, text } = validation.data;

  await recordInputHistory(topicId, messageId, text);

  return { recorded: true, messageId };
}

// info 查询输入历史
export async function inputHistoryQueryHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(
    requestBody.body,
    inputHistoryQuerySchema,
  );
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { topicId, limit } = validation.data;

  // info 查询指定 topic 的历史记录
  const entries = await historyStorage.list({
    limit,
    orderBy: 'createdAt',
    orderDirection: 'desc',
  });

  // info 过滤出指定 topicId 的记录
  const filtered = entries
    .filter((entry) => entry.data.topicId === topicId)
    .map((entry) => ({
      id: entry.data.id,
      text: entry.data.text,
      createdAt: entry.data.createdAt,
    }));

  return {
    topicId,
    messages: filtered,
    total: filtered.length,
  };
}

// info 记录输入历史（内部调用，不对外暴露端点）
export async function recordInputHistory(
  topicId: string,
  messageId: string,
  text: string,
): Promise<void> {
  const entry: InputHistoryEntry = {
    id: messageId,
    topicId,
    text,
    createdAt: Date.now(),
  };

  try {
    const exists = await historyStorage.exists(messageId);
    if (exists) {
      await historyStorage.update(messageId, entry);
    } else {
      await historyStorage.create(messageId, entry, HISTORY_TTL_MS);
    }
  } catch {
    // info 记录失败不影响主流程
  }
}

// info 清理过期历史
export async function historyCleanExpired() {
  const cleaned = await historyStorage.cleanExpired();
  return { cleaned };
}