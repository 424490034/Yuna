// info 消息编辑端点处理器
// info 使用 SyncErrorHandler + Schema 校验 + 事务回滚

import { v4 as uuidV4 } from 'uuid';
import { MemorySyncStorage, type ISyncStorage } from './sync/storage';
import { NotFoundError, ValidationError } from './sync/errorHandler';
import { validateRequestBody } from './sync/schemas';
import { messageEditSchema, messageForkSchema, messageUndoEditSchema } from './sync/schemas';
import { createTransaction } from './sync/transaction';

// info 消息编辑数据接口
interface MessageEditData {
  // info 消息 ID
  messageId: string;
  // info 话题 ID
  topicId: string;
  // info 原始内容（用于回滚）
  originalContent: string;
  // info 编辑后内容
  newContent: string;
  // info 编辑时间
  editedAt: number;
  // info 编辑次数
  editCount: number;
}

// info 消息编辑存储实例
const editStorage: ISyncStorage<MessageEditData> = new MemorySyncStorage();

// info 编辑消息
export async function messageEditHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, messageEditSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { messageId, newContent, topicId } = validation.data;

  // info 创建事务管理器
  const transactionManager = createTransaction<{
    messageId: string;
    originalContent: string | null;
    saved: boolean;
  }>();

  // info 步骤 1: 读取原始内容
  transactionManager.addStep({
    name: '读取原始内容',
    execute: async (ctx) => {
      const existing = await editStorage.read(messageId);
      ctx.originalContent = existing?.data.originalContent ?? null;
    },
  });

  // info 步骤 2: 保存编辑
  transactionManager.addStep({
    name: '保存编辑内容',
    execute: async (ctx) => {
      const now = Date.now();
      const editData: MessageEditData = {
        messageId,
        topicId,
        originalContent: ctx.originalContent ?? newContent,
        newContent,
        editedAt: now,
        editCount: 1,
      };

      const exists = await editStorage.exists(messageId);
      if (exists) {
        const existing = await editStorage.read(messageId);
        if (existing) {
          editData.originalContent = existing.data.originalContent;
          editData.editCount = existing.data.editCount + 1;
        }
        await editStorage.update(messageId, editData);
      } else {
        await editStorage.create(messageId, editData);
      }

      ctx.saved = true;
    },
    // info 回滚：恢复原始内容
    rollback: async (ctx) => {
      if (ctx.originalContent !== null) {
        const rollbackData: Partial<MessageEditData> = {
          newContent: ctx.originalContent,
          editedAt: Date.now(),
        };
        await editStorage.update(messageId, rollbackData);
      }
    },
  });

  // info 执行事务
  const context = { messageId, originalContent: null as string | null, saved: false };
  const result = await transactionManager.execute(context);

  if (!result.success) {
    throw new Error(
      `消息编辑失败: ${result.failedStep} - ${result.error?.message ?? '未知错误'}`,
    );
  }

  return {
    messageId,
    content: newContent,
    editedAt: Date.now(),
  };
}

// info Fork 消息（创建子消息分支）
export async function messageForkHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(requestBody.body, messageForkSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { messageId, topicId } = validation.data;
  const newMessageId = uuidV4();

  // info 查找原始消息
  const existing = await editStorage.read(messageId);
  if (!existing) {
    throw new NotFoundError('消息', messageId);
  }

  // info 创建分支消息
  const forkData: MessageEditData = {
    messageId: newMessageId,
    topicId,
    originalContent: existing.data.newContent,
    newContent: existing.data.newContent,
    editedAt: Date.now(),
    editCount: 0,
  };

  await editStorage.create(newMessageId, forkData);

  return {
    originalMessageId: messageId,
    newMessageId,
    content: existing.data.newContent,
  };
}

// info 撤回消息编辑
export async function messageUndoEditHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  // info 校验请求数据
  const validation = validateRequestBody(
    requestBody.body,
    messageUndoEditSchema,
  );
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { messageId } = validation.data;

  // info 查找编辑记录
  const existing = await editStorage.read(messageId);
  if (!existing) {
    throw new NotFoundError('消息编辑记录', messageId);
  }

  // info 恢复原始内容
  const restoreData: Partial<MessageEditData> = {
    newContent: existing.data.originalContent,
    editedAt: Date.now(),
  };
  await editStorage.update(messageId, restoreData);

  return { undone: true, messageId };
}