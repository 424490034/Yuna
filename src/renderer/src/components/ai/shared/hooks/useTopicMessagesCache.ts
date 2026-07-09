/**
 * useTopicMessagesCache — SWR cache 乐观写基础设施。
 *
 * 对齐 cherry-studio useTopicMessagesCache 的核心模式：
 *   1. seedOptimisticBranch — 对 SWR infinite 分页缓存应用 transform
 *   2. patchMessageInBranch — 精准 patch 单条消息
 *   3. rollbackBranch — 强制重新验证（回滚到服务端状态）
 *   4. clearBranchCache — 替换为空页
 *   5. deleteMessageTrigger / patchMessageTrigger / clearTopicTrigger — API 调用
 *
 * 与 cherry-studio 的关键差异：
 *   - yuan-platform 无 BranchMessage / siblingsGroup，直接使用 YuanUIMessage[]
 *   - API 调用使用 fetch 直接请求 nodeServer，而非 DataApi useMutation
 *   - 分页结构使用 page.messages 而非 page.items
 */

import { useCallback } from 'react';
import type { SWRInfiniteKeyedMutator } from 'swr/infinite';
import type { YuanUIMessage } from '../types/message';
import type { YuanMessagePart } from '../types/parts';

// info 话题消息 API 响应（与 useTopicMessages 共享结构）
interface TopicMessagesResponse {
  // info 消息列表
  messages: YuanUIMessage[];
  // info 是否有更多旧消息
  hasMore: boolean;
  // info 总消息数
  total: number;
}

// info 编辑消息请求体
interface PatchMessageBody {
  // info 新的 parts 内容
  parts: YuanMessagePart[];
}

// info useTopicMessagesCache 入参
export interface UseTopicMessagesCacheParams {
  // info 话题 ID
  topicId: string;
  // info SWR Infinite mutate 函数（来自 useTopicMessages）
  mutate: SWRInfiniteKeyedMutator<TopicMessagesResponse[]>;
}

// info useTopicMessagesCache 返回值
export interface UseTopicMessagesCacheResult {
  // info 工具函数：从消息列表中移除指定 ID
  branchWithoutIds: (items: YuanUIMessage[], removedIds: Set<string>) => YuanUIMessage[];
  // info 对 SWR 分页缓存应用 transform（乐观更新，revalidate: false）
  seedOptimisticBranch: (transform: (items: YuanUIMessage[]) => YuanUIMessage[]) => Promise<void>;
  // info 精准 patch 单条消息（乐观更新，revalidate: false）
  patchMessageInBranch: (messageId: string, patch: Partial<YuanUIMessage>) => Promise<void>;
  // info 强制重新验证（回滚到服务端状态）
  rollbackBranch: () => Promise<void>;
  // info 清空缓存（替换为空页）
  clearBranchCache: () => Promise<void>;
  // info API 触发器：删除消息
  deleteMessageTrigger: (id: string) => Promise<void>;
  // info API 触发器：编辑消息
  patchMessageTrigger: (id: string, body: PatchMessageBody) => Promise<void>;
  // info API 触发器：清空话题
  clearTopicTrigger: () => Promise<void>;
}

// info 纯函数：从消息列表中移除指定 ID 的消息
function branchWithoutIds(items: YuanUIMessage[], removedIds: Set<string>): YuanUIMessage[] {
  return items.filter((item) => !removedIds.has(item.id));
}

// info 通用 API 请求辅助函数
async function apiPost<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`API request failed: ${url} ${response.status}`);
  }
  return response.json() as Promise<T>;
}

/**
 * SWR cache 乐观写 hook。
 *
 * 提供了一组对 SWR infinite 缓存进行乐观读写的工具方法，
 * 支持删除、编辑、清空等操作的即时 UI 反馈 + 失败回滚。
 *
 * @param params - 包含 topicId 和 mutate
 * @returns 缓存操作工具集
 */
export function useTopicMessagesCache({
  topicId,
  mutate,
}: UseTopicMessagesCacheParams): UseTopicMessagesCacheResult {
  // info 对 SWR infinite 缓存的每一页 messages 应用 transform
  const seedOptimisticBranch = useCallback(
    async (transform: (items: YuanUIMessage[]) => YuanUIMessage[]) => {
      await mutate(
        (pages: TopicMessagesResponse[] | undefined) => {
          if (!pages) return pages;
          return pages.map((page: TopicMessagesResponse) => ({ ...page, messages: transform(page.messages) }));
        },
        { revalidate: false },
      );
    },
    [mutate],
  );

  // info 在 SWR 缓存中查找并 patch 目标消息
  const patchMessageInBranch = useCallback(
    async (messageId: string, patch: Partial<YuanUIMessage>) => {
      await mutate(
        (pages: TopicMessagesResponse[] | undefined) => {
          if (!pages) return pages;
          let mutated = false;
          const next = pages.map((page: TopicMessagesResponse) => {
            const idx = page.messages.findIndex((m: YuanUIMessage) => m.id === messageId);
            if (idx === -1) return page;
            mutated = true;
            const messages = page.messages.slice();
            messages[idx] = { ...messages[idx], ...patch };
            return { ...page, messages };
          });
          return mutated ? next : pages;
        },
        { revalidate: false },
      );
    },
    [mutate],
  );

  // info 完整回滚：调用 mutate() 不带参数，强制 SWR 重新验证所有页
  const rollbackBranch = useCallback(async () => {
    await mutate();
  }, [mutate]);

  // info 将缓存替换为单页空消息列表
  const clearBranchCache = useCallback(async () => {
    await mutate([{ messages: [], hasMore: false, total: 0 }], { revalidate: false });
  }, [mutate]);

  // info 调用 nodeServer API 删除指定消息
  const deleteMessageTrigger = useCallback(
    async (id: string): Promise<void> => {
      await apiPost('/api/ai/edge/messages/delete', { messageId: id });
    },
    [],
  );

  // info 调用 nodeServer API 编辑指定消息的 parts 内容
  const patchMessageTrigger = useCallback(
    async (id: string, body: PatchMessageBody): Promise<void> => {
      await apiPost('/api/ai/edge/messages/edit', { messageId: id, parts: body.parts });
    },
    [],
  );

  // info 调用 nodeServer API 清空话题所有消息
  const clearTopicTrigger = useCallback(async (): Promise<void> => {
    await apiPost('/api/ai/edge/messages/clear', { topicId });
  }, [topicId]);

  return {
    branchWithoutIds,
    seedOptimisticBranch,
    patchMessageInBranch,
    rollbackBranch,
    clearBranchCache,
    deleteMessageTrigger,
    patchMessageTrigger,
    clearTopicTrigger,
  };
}