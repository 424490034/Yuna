// info useTopicMessages — 消息加载 hook，基于 swr useSWRInfinite + 乐观更新
// info 从 API 分页加载话题消息，返回 YuanUIMessage[] + siblingsMap
// info F22 增强：添加 addOptimisticMessage / rollbackOptimisticMessage 乐观更新支持

import { useCallback, useEffect, useMemo, useState } from 'react';
import useSWRInfinite from 'swr/infinite';
import type { SWRInfiniteKeyedMutator } from 'swr/infinite';
import type { YuanUIMessage } from '../types/message';

// info 话题消息 API 响应
interface TopicMessagesResponse {
  // info 消息列表
  messages: YuanUIMessage[];
  // info 是否有更多旧消息
  hasMore: boolean;
  // info 总消息数
  total: number;
}

// info 分页参数
interface PageKey {
  url: string;
  topicId: string;
  offset: number;
  limit: number;
}

// info 默认分页大小
const PAGE_SIZE = 50;

// info 返回类型
export interface UseTopicMessagesResult {
  // info 所有消息列表（按时间正序）
  uiMessages: YuanUIMessage[];
  // info 兄弟组映射（messageId → 同组兄弟消息 ID 列表）
  siblingsMap: Record<string, string[]>;
  // info 是否加载中
  isLoading: boolean;
  // info 刷新消息
  refresh: () => Promise<YuanUIMessage[]>;
  // info 加载更多旧消息
  loadOlder: () => void;
  // info 是否有更多旧消息
  hasOlder: boolean;
  // info 乐观追加消息（发送时立即显示，失败时回滚）
  addOptimisticMessage: (message: YuanUIMessage) => Promise<void>;
  // info 回滚乐观消息（发送失败时调用）
  rollbackOptimisticMessage: (messageId: string) => Promise<void>;
  // info 当前是否正在重新验证
  isValidating: boolean;
  // info SWR Infinite mutate（供 useTopicMessagesCache 使用）
  mutate: SWRInfiniteKeyedMutator<TopicMessagesResponse[]>;
}

// info 通用 fetch fetcher
async function fetcher(pageKey: PageKey): Promise<TopicMessagesResponse> {
  const response = await fetch(pageKey.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      topicId: pageKey.topicId,
      offset: pageKey.offset,
      limit: pageKey.limit,
    }),
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch messages: ${response.status}`);
  }

  return response.json();
}

/**
 * 消息加载 hook。
 *
 * 基于 swr 的 useSWRInfinite 实现无限分页加载，
 * 支持手动 refresh 和 loadOlder 翻页。
 * F22 增强：添加 addOptimisticMessage / rollbackOptimisticMessage。
 *
 * 与 cherry-studio 的 useTopicMessagesV2 对齐核心模式。
 */
export function useTopicMessages(
  topicId: string,
  // info API 端点，默认 /api/ai/messages
  endpoint?: string,
  // info 是否跳过加载（终端 AI 等纯本地状态场景）
  skip?: boolean,
): UseTopicMessagesResult {
  // info API URL
  const apiUrl = endpoint ?? '/api/ai/messages';

  // info 生成 SWR 的 getKey
  const getKey = useCallback(
    (pageIndex: number, previousPageData: TopicMessagesResponse | null): PageKey | null => {
      // info skip 模式：不发起任何请求
      if (skip) return null;
      // info 第一页总是加载
      if (pageIndex === 0) {
        return { url: apiUrl, topicId, offset: 0, limit: PAGE_SIZE };
      }
      // info 上一页没有更多数据 → 停止
      if (!previousPageData || !previousPageData.hasMore) {
        return null;
      }
      // info 下一页
      return { url: apiUrl, topicId, offset: pageIndex * PAGE_SIZE, limit: PAGE_SIZE };
    },
    [apiUrl, topicId, skip],
  );

  // info 使用 SWR infinite
  const {
    data: pages,
    isLoading,
    isValidating,
    mutate,
    size,
    setSize,
  } = useSWRInfinite<TopicMessagesResponse>(
    getKey,
    fetcher,
    {
      dedupingInterval: 2000,
      revalidateFirstPage: false,
      revalidateOnFocus: true,
      keepPreviousData: true,
    },
  );

  // info 是否有更多旧消息
  const lastPage = pages?.[pages.length - 1];
  const hasOlder = lastPage?.hasMore ?? false;

  // info 累积所有消息
  const uiMessages = useMemo<YuanUIMessage[]>(() => {
    if (!pages) return [];
    const all: YuanUIMessage[] = [];
    // info 页面按 oldest-first 顺序排列
    const reversed = [...pages].reverse();
    for (const page of reversed) {
      all.push(...page.messages);
    }
    return all;
  }, [pages]);

  // info 构建兄弟组映射
  const siblingsMap = useMemo<Record<string, string[]>>(() => {
    const map: Record<string, string[]> = {};
    for (const msg of uiMessages) {
      const siblingsGroupId = msg.metadata.siblingsGroupId;
      if (siblingsGroupId !== undefined && siblingsGroupId !== null) {
        const key = String(siblingsGroupId);
        if (!map[key]) {
          map[key] = [];
        }
        if (!map[key].includes(msg.id)) {
          map[key].push(msg.id);
        }
      }
    }
    return map;
  }, [uiMessages]);

  // info 加载更多旧消息
  const loadOlder = useCallback(() => {
    if (hasOlder && !isLoading) {
      setSize(size + 1);
    }
  }, [hasOlder, isLoading, setSize, size]);

  // info 刷新（重新验证所有页）
  const refresh = useCallback(async (): Promise<YuanUIMessage[]> => {
    const refreshed = await mutate();
    if (!refreshed?.length) return [];
    const all: YuanUIMessage[] = [];
    const reversed = [...refreshed].reverse();
    for (const page of reversed) {
      all.push(...page.messages);
    }
    return all;
  }, [mutate]);

  // info 乐观追加消息 — 发送时立即写入 SWR 缓存，不触发立即 revalidate
  const addOptimisticMessage = useCallback(
    async (message: YuanUIMessage): Promise<void> => {
      await mutate(
        (currentPages: TopicMessagesResponse[] | undefined) => {
          if (!currentPages || currentPages.length === 0) {
            // info 无现有页面：创建包含新消息的单页
            const newPage: TopicMessagesResponse = {
              messages: [message],
              hasMore: false,
              total: 1,
            };
            return [newPage];
          }
          const nextPages = [...currentPages];
          // info 将新消息追加到最后一页（最新页是索引 0，即 pages 的最后一项）
          const lastIdx = nextPages.length - 1;
          const last = { ...nextPages[lastIdx] };
          last.messages = [...last.messages, message];
          last.total = last.total + 1;
          nextPages[lastIdx] = last;
          return nextPages;
        },
        { revalidate: false },
      );
    },
    [mutate],
  );

  // info 回滚乐观消息 — 发送失败时触发 revalidate，回退到服务端权威数据
  const rollbackOptimisticMessage = useCallback(
    async (_messageId: string): Promise<void> => {
      // info 触发 mutate() 不带参数 = 重新验证，覆盖乐观数据
      await mutate();
    },
    [mutate],
  );

  // info 挂载时刷新（确保数据是最新的）
  const [isReady, setIsReady] = useState(false);
  useEffect(() => {
    setIsReady(false);
    void mutate().then(() => setIsReady(true));
  }, [topicId, mutate]);

  return {
    uiMessages,
    siblingsMap,
    isLoading: isLoading || !isReady,
    refresh,
    loadOlder,
    hasOlder,
    addOptimisticMessage,
    rollbackOptimisticMessage,
    isValidating,
    mutate,
  };
}