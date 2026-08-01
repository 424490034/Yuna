// info 消息编辑同步专用 Hook
// info 封装消息编辑/撤回的完整同步流程，含校验、冲突检测和状态反馈

import { useCallback, useMemo } from 'react';
import { messageEditSchema, validateData } from './validation';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';
import { SyncApiClient } from './apiClient';
import { syncEventBus, SyncEventType } from './syncEventBus';

// info 消息编辑请求
export interface MessageEditRequest {
  // info 消息 ID
  messageId: string;
  // info 新内容
  newContent: string;
  // info 话题 ID
  topicId: string;
}

// info 消息编辑同步 Hook
export function useMessageEditSync(
  // info API 客户端
  client: SyncApiClient,
): {
  // info 编辑消息
  editMessage: (request: MessageEditRequest) => Promise<boolean>;
  // info 撤回消息编辑
  undoEdit: (messageId: string, topicId: string) => Promise<boolean>;
  // info 是否正在编辑
  isEditing: boolean;
  // info 编辑错误
  editError: string | null;
} {
  // info 重试管理器
  const { executeWithRetry } = useRetry();

  // info 编辑操作状态
  const editOp = useSyncOperation<boolean>();

  // info 编辑消息
  const editMessage = useCallback(
    async (request: MessageEditRequest): Promise<boolean> => {
      // info 校验编辑数据
      const validation = validateData(
        {
          messageId: request.messageId,
          newContent: request.newContent,
          topicId: request.topicId,
        },
        messageEditSchema,
      );
      if (!validation.valid) {
        return false;
      }

      const result = await editOp.execute(
        async () => {
          await executeWithRetry(async () => {
            await client.editMessage({
              messageId: request.messageId,
              newContent: request.newContent,
              topicId: request.topicId,
            });
          });
          syncEventBus.emit(SyncEventType.MESSAGE_EDIT_SYNCED, {
            messageId: request.messageId,
            topicId: request.topicId,
          });
          return true;
        },
        {
          successMessage: '消息已编辑',
          errorMessagePrefix: '消息编辑失败',
        },
      );

      return result.state === 'success';
    },
    [client, editOp, executeWithRetry],
  );

  // info 撤回消息编辑
  const undoEdit = useCallback(
    async (messageId: string, topicId: string): Promise<boolean> => {
      const result = await editOp.execute(
        async () => {
          await executeWithRetry(async () => {
            await client.undoEditMessage(messageId, topicId);
          });
          syncEventBus.emit(SyncEventType.MESSAGE_EDIT_SYNCED, {
            messageId,
            topicId,
            action: 'undo',
          });
          return true;
        },
        {
          successMessage: '编辑已撤回',
          errorMessagePrefix: '撤回编辑失败',
        },
      );

      return result.state === 'success';
    },
    [client, editOp, executeWithRetry],
  );

  return useMemo(
    () => ({
      editMessage,
      undoEdit,
      isEditing: editOp.state === 'loading',
      editError: editOp.error?.message ?? null,
    }),
    [editMessage, undoEdit, editOp],
  );
}