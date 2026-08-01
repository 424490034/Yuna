// info 快捷短语端点处理器
// info 使用 SyncErrorHandler + Schema 校验 + 冲突检测

import { v4 as uuidV4 } from 'uuid';
import { MemorySyncStorage, type ISyncStorage } from './sync/storage';
import { NotFoundError, ValidationError, ConflictError } from './sync/errorHandler';
import { validateRequestBody } from './sync/schemas';
import {
  quickPhraseListSchema,
  quickPhraseCreateSchema,
  quickPhraseUpdateSchema,
  quickPhraseDeleteSchema,
} from './sync/schemas';

// info 快捷短语数据接口
interface QuickPhraseData {
  // info 短语 ID
  id: string;
  // info 标签（显示名称）
  label: string;
  // info 短语内容
  text: string;
  // info 创建时间
  createdAt: number;
  // info 最后修改时间
  updatedAt: number;
}

// info 快捷短语存储实例
const phraseStorage: ISyncStorage<QuickPhraseData> = new MemorySyncStorage();

// info 查询快捷短语列表
export async function quickPhraseListHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(
    requestBody.body,
    quickPhraseListSchema,
  );
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { search } = validation.data;

  // info 查询所有短语
  const entries = await phraseStorage.list({
    orderBy: 'updatedAt',
    orderDirection: 'desc',
  });

  // info 搜索过滤
  let phrases = entries.map((entry) => entry.data);
  if (search) {
    const lowerSearch = search.toLowerCase();
    phrases = phrases.filter(
      (p) =>
        p.label.toLowerCase().includes(lowerSearch) ||
        p.text.toLowerCase().includes(lowerSearch),
    );
  }

  return {
    phrases,
    total: phrases.length,
  };
}

// info 创建快捷短语
export async function quickPhraseCreateHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(
    requestBody.body,
    quickPhraseCreateSchema,
  );
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { label, text } = validation.data;

  // info 冲突检测：检查是否有同名短语
  const allEntries = await phraseStorage.list();
  const existing = allEntries.find(
    (entry) => entry.data.label === label.trim(),
  );
  if (existing) {
    throw new ConflictError(`快捷短语 "${label}" 已存在`);
  }

  // info 创建短语
  const id = uuidV4();
  const now = Date.now();
  const phrase: QuickPhraseData = {
    id,
    label: label.trim(),
    text,
    createdAt: now,
    updatedAt: now,
  };

  await phraseStorage.create(id, phrase);

  return { phrase };
}

// info 更新快捷短语
export async function quickPhraseUpdateHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(
    requestBody.body,
    quickPhraseUpdateSchema,
  );
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { id, label, text } = validation.data;

  // info 检查是否存在
  const existing = await phraseStorage.read(id);
  if (!existing) {
    throw new NotFoundError('快捷短语', id);
  }

  // info 冲突检测：新标签是否与其他短语冲突
  if (label) {
    const allEntries = await phraseStorage.list();
    const conflict = allEntries.find(
      (entry) => entry.data.id !== id && entry.data.label === label.trim(),
    );
    if (conflict) {
      throw new ConflictError(`快捷短语 "${label}" 已存在`);
    }
  }

  // info 更新数据
  const updateData: Partial<QuickPhraseData> = {
    updatedAt: Date.now(),
  };
  if (label) updateData.label = label.trim();
  if (text !== undefined) updateData.text = text;

  const updated = await phraseStorage.update(id, updateData);
  if (!updated) {
    throw new NotFoundError('快捷短语', id);
  }

  return { phrase: updated.data };
}

// info 删除快捷短语
export async function quickPhraseDeleteHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(
    requestBody.body,
    quickPhraseDeleteSchema,
  );
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { id } = validation.data;

  const deleted = await phraseStorage.delete(id);
  if (!deleted) {
    throw new NotFoundError('快捷短语', id);
  }

  return { deleted: true, id };
}