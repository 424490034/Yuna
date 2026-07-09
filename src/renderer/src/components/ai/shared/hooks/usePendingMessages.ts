// info usePendingMessages — 客户端 pending 层 hook
// info 即时回显用户发送的消息，在服务端认领后自动清理，不污染 DB 缓存

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getStreamDispatchCoordinator } from '../transport/streamDispatchCoordinator';
import type { YuanUIMessage } from '../types/message';
import type { YuanMessagePart } from '../types/parts';

// info pending 消息组
interface PendingGroup {
  // info 本地唯一 ID
  localId: string;
  // info 组内消息列表
  messages: YuanUIMessage[];
  // info 认领 ID（收到 dispatch ack 后设置）
  joinIds?: {
    // info 用户消息 ID（服务端生成）
    userMessageId?: string;
    // info 占位消息 IDs
    placeholderIds?: string[];
  };
}

// info 添加 pending 消息的输入参数
interface AddPendingInput {
  // info 用户输入文本
  text: string;
  // info 父消息 ID
  parentId?: string | null;
  // info 是否生成助手占位符
  withAssistantPlaceholder?: boolean;
}

// info pending 层返回值
interface UsePendingMessagesResult {
  // info 当前 pending 消息列表（不包含 DB 中已认领的）
  pendingMessages: YuanUIMessage[];
  // info 添加 pending 消息
  addPending: (input: AddPendingInput) => void;
}

// info 构建用户 pending 消息
function buildUserMessage(input: AddPendingInput): YuanUIMessage {
  const now = Date.now();
  const parts: YuanMessagePart[] = [
    {
      type: 'text',
      id: `pending-text-${crypto.randomUUID()}`,
      timestamp: now,
      text: input.text,
    },
  ];

  return {
    id: `pending-user-${crypto.randomUUID()}`,
    role: 'user',
    content: input.text,
    parts,
    metadata: {
      parentId: input.parentId ?? null,
      status: 'success',
      createdAt: new Date(now).toISOString(),
    },
    createdAt: now,
    updatedAt: now,
  };
}

// info 构建助手占位符消息
function buildAssistantPlaceholder(parentId: string): YuanUIMessage {
  const now = Date.now();
  return {
    id: `pending-asst-${crypto.randomUUID()}`,
    role: 'assistant',
    content: '',
    parts: [],
    metadata: {
      parentId,
      status: 'pending',
      createdAt: new Date(now).toISOString(),
    },
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * 客户端 pending 层 hook。
 *
 * 生命周期：
 * - addPending() 创建本地用户气泡（+ 可选的助手占位符）
 * - streamDispatchCoordinator 的 ack 携带服务端消息 ID
 * - DB uiMessages 中出现认领 ID → 自动从 pending 中移除
 * - dispatch 失败 → 自动丢弃最旧的未认领分组
 */
export function usePendingMessages(
  chatId: string,
  uiMessages: YuanUIMessage[],
): UsePendingMessagesResult {
  // info pending 消息分组列表
  const [groups, setGroups] = useState<PendingGroup[]>([]);

  // info 话题切换时重置
  const prevChatRef = useRef(chatId);
  if (prevChatRef.current !== chatId) {
    prevChatRef.current = chatId;
    if (groups.length > 0) {
      setGroups([]);
    }
  }

  // info 监听 streamDispatchCoordinator 的 dispatch 结果
  useEffect(() => {
    const coordinator = getStreamDispatchCoordinator();
    const off = coordinator.subscribe(chatId, (result) => {
      setGroups((prev) => {
        if (prev.length === 0) return prev;

        // info dispatch 失败 → 丢弃最旧的未认领分组
        if (!result.ok) {
          const idx = prev.findIndex((g) => !g.joinIds);
          if (idx === -1) return prev;
          return prev.filter((_, i) => i !== idx);
        }

        // info 认领最旧的未认领分组（ack 成功）
        const idx = prev.findIndex((g) => !g.joinIds);
        if (idx === -1) return prev;

        const next = prev.slice();
        next[idx] = {
          ...next[idx],
          joinIds: {
            userMessageId: undefined,
            placeholderIds: undefined,
          },
        };
        return next;
      });
    });

    return off;
  }, [chatId]);

  // info 添加 pending 消息
  const addPending = useCallback((input: AddPendingInput) => {
    const user = buildUserMessage(input);
    const messages = input.withAssistantPlaceholder
      ? [user, buildAssistantPlaceholder(user.id)]
      : [user];
    setGroups((prev) => [...prev, { localId: user.id, messages }]);
  }, []);

  // info 计算应展示的 pending 消息（已认领的不展示）
  const pendingMessages = useMemo<YuanUIMessage[]>(() => {
    if (groups.length === 0) return [];

    const dbIds = new Set(uiMessages.map((m) => m.id));
    const out: YuanUIMessage[] = [];

    for (const group of groups) {
      const join = group.joinIds;
      const claimed =
        !!join &&
        ((join.userMessageId !== undefined && dbIds.has(join.userMessageId)) ||
          (join.placeholderIds?.some((id) => dbIds.has(id)) ?? false));

      if (!claimed) {
        out.push(...group.messages);
      }
    }

    return out;
  }, [groups, uiMessages]);

  // info 清理已认领的分组（防止内存泄漏）
  useEffect(() => {
    setGroups((prev) => {
      if (prev.length === 0) return prev;

      const dbIds = new Set(uiMessages.map((m) => m.id));
      const kept = prev.filter((g) => {
        const join = g.joinIds;
        if (!join) return true;

        const claimed =
          (join.userMessageId !== undefined && dbIds.has(join.userMessageId)) ||
          (join.placeholderIds?.some((id) => dbIds.has(id)) ?? false);

        return !claimed;
      });

      return kept.length === prev.length ? prev : kept;
    });
  }, [uiMessages]);

  return { pendingMessages, addPending };
}
