// info 输入历史同步专用 Hook
// info 封装输入历史的记录/查询/清理完整同步流程，含校验和状态反馈

import { useCallback, useMemo, useState } from 'react';
import { inputHistorySchema, validateData } from './validation';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';
import {
  SyncApiClient,
  type InputHistoryEntry,
} from './apiClient';
import { syncEventBus, SyncEventType } from './syncEventBus';

// info 输入历史同步 Hook
export function useInputHistorySync(
  // info 话题 ID
  topicId: string,
  // info API 客户端
  client: SyncApiClient,
): {
  // info 历史消息列表
  messages: InputHistoryEntry[];
  // info 消息总数
  total: number;
  // info 记录输入历史
  recordHistory: (text: string, messageId?: string) => Promise<boolean>;
  // info 查询历史
  queryHistory: (limit?: number) => Promise<InputHistoryEntry[]>;
  // info 是否正在加载
  isLoading: boolean;
  // info 是否正在记录
  isRecording: boolean;
  // info 操作错误
  error: string | null;
} {
  const { executeWithRetry } = useRetry();

  // info 消息列表
  const [messages, setMessages] = useState<InputHistoryEntry[]>([]);
  const [total, setTotal] = useState(0);

  // info 查询操作状态
  const queryOp = useSyncOperation<InputHistoryEntry[]>();
  // info 记录操作状态
  const recordOp = useSyncOperation<boolean>();

  // info 查询历史
  const queryHistory = useCallback(
    async (limit?: number): Promise<InputHistoryEntry[]> => {
      // info 校验查询参数
      const validation = validateData(
        { topicId, limit: limit ?? 50 },
        inputHistorySchema,
      );
      if (!validation.valid) {
        return [];
      }

      const result = await queryOp.execute(
        async () => {
          const response = await executeWithRetry(async () => {
            return await client.queryInputHistory({
              topicId,
              limit: limit ?? 50,
            });
          });
          setMessages(response.messages);
          setTotal(response.total);
          return response.messages;
        },
        { silent: true },
      );

      return result.state === 'success' ? result.data ?? [] : [];
    },
    [topicId, client, queryOp, executeWithRetry],
  );

  // info 记录输入历史
  const recordHistory = useCallback(
    async (text: string, messageId?: string): Promise<boolean> => {
      // info 校验文本内容
      if (!text || text.trim().length === 0) {
        return false;
      }

      const result = await recordOp.execute(
        async () => {
          await executeWithRetry(async () => {
            await client.recordInputHistory({
              topicId,
              messageId: messageId ?? `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              text,
            });
          });
          syncEventBus.emit(SyncEventType.INPUT_HISTORY_SYNCED, {
            topicId,
            text,
          });
          return true;
        },
        {
          silent: true,
          errorMessagePrefix: '记录输入历史失败',
        },
      );

      return result.state === 'success';
    },
    [topicId, client, recordOp, executeWithRetry],
  );

  return useMemo(
    () => ({
      messages,
      total,
      recordHistory,
      queryHistory,
      isLoading: queryOp.state === 'loading',
      isRecording: recordOp.state === 'loading',
      error:
        queryOp.error?.message ??
        recordOp.error?.message ??
        null,
    }),
    [messages, total, recordHistory, queryHistory, queryOp, recordOp],
  );
}