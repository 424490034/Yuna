// info Prompt 管理同步 Hook
// info 封装 Prompt 的列表、创建、更新、删除等同步操作

import { useState, useCallback } from 'react';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';
import type { SyncApiClient, PromptData, PromptSaveRequest } from './apiClient';

// info 搜索过滤函数
function filterPrompts(prompts: PromptData[], search: string): PromptData[] {
  if (!search) return prompts;
  const lower = search.toLowerCase();
  return prompts.filter(
    (p) =>
      p.title.toLowerCase().includes(lower) ||
      p.content.toLowerCase().includes(lower),
  );
}

export function usePromptSync(client: SyncApiClient) {
  // info 提示列表
  const [prompts, setPrompts] = useState<PromptData[]>([]);
  // info 搜索关键词
  const [searchQuery, setSearchQuery] = useState('');

  // info 列表操作
  const listOp = useSyncOperation<PromptData[]>();
  // info 保存操作
  const saveOp = useSyncOperation<PromptData>();
  // info 删除操作
  const deleteOp = useSyncOperation<{ ok: boolean }>();

  // info 加载提示列表
  const refresh = useCallback(async () => {
    const result = await listOp.execute(async () => {
      const response = await client.listPrompts();
      const data = Array.isArray(response.data) ? response.data : [];
      setPrompts(data);
      return data;
    });
    return result;
  }, [client, listOp]);

  // info 创建提示
  const createPrompt = useCallback(
    async (data: PromptSaveRequest) => {
      const result = await saveOp.execute(async () => {
        const response = await client.createPrompt(data);
        const created = response.data;
        setPrompts((prev) => [...prev, created]);
        return created;
      });
      return result;
    },
    [client, saveOp],
  );

  // info 更新提示
  const updatePrompt = useCallback(
    async (id: string, data: Partial<PromptSaveRequest>) => {
      const result = await saveOp.execute(async () => {
        const response = await client.updatePrompt({ id, ...data } as PromptSaveRequest & { id: string });
        const updated = response.data;
        setPrompts((prev) =>
          prev.map((p) => (p.id === id ? updated : p)),
        );
        return updated;
      });
      return result;
    },
    [client, saveOp],
  );

  // info 删除提示
  const deletePrompt = useCallback(
    async (id: string) => {
      const result = await deleteOp.execute(async () => {
        const response = await client.deletePrompt(id);
        setPrompts((prev) => prev.filter((p) => p.id !== id));
        return response.data;
      });
      return result;
    },
    [client, deleteOp],
  );

  // info 带重试的刷新
  const { executeWithRetry } = useRetry();

  // info 过滤后的提示列表
  const filteredPrompts = filterPrompts(prompts, searchQuery);

  return {
    prompts,
    filteredPrompts,
    searchQuery,
    setSearchQuery,
    createPrompt,
    updatePrompt,
    deletePrompt,
    refresh,
    retry: executeWithRetry,
    isLoading: listOp.state === 'loading',
    isSaving: saveOp.state === 'loading',
    isDeleting: deleteOp.state === 'loading',
    error: listOp.error?.message || saveOp.error?.message || deleteOp.error?.message || null,
  };
}