// info 快捷短语同步专用 Hook
// info 封装快捷短语 CRUD 的完整同步流程，含校验、冲突检测和状态反馈

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { quickPhraseSchema, validateData } from './validation';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';
import {
  SyncApiClient,
  QuickPhraseData,
} from './apiClient';

// info 快捷短语同步 Hook
export function useQuickPhraseSync(
  // info API 客户端
  client: SyncApiClient,
): {
  // info 短语列表
  phrases: QuickPhraseData[];
  // info 搜索关键词
  search: string;
  // info 设置搜索关键词
  setSearch: (search: string) => void;
  // info 创建短语
  createPhrase: (label: string, text: string) => Promise<QuickPhraseData | null>;
  // info 更新短语
  updatePhrase: (id: string, data: Partial<Pick<QuickPhraseData, 'label' | 'text'>>) => Promise<QuickPhraseData | null>;
  // info 删除短语
  deletePhrase: (id: string) => Promise<boolean>;
  // info 刷新列表
  refresh: () => Promise<void>;
  // info 是否正在加载
  isLoading: boolean;
  // info 是否正在创建
  isCreating: boolean;
  // info 是否正在更新
  isUpdating: boolean;
  // info 是否正在删除
  isDeleting: boolean;
  // info 操作错误
  error: string | null;
} {
  const { executeWithRetry } = useRetry();

  // info 短语列表
  const [phrases, setPhrases] = useState<QuickPhraseData[]>([]);
  const [search, setSearch] = useState('');

  // info 列表操作状态
  const listOp = useSyncOperation<QuickPhraseData[]>();
  // info 创建操作状态
  const createOp = useSyncOperation<QuickPhraseData>();
  // info 更新操作状态
  const updateOp = useSyncOperation<QuickPhraseData>();
  // info 删除操作状态
  const deleteOp = useSyncOperation<boolean>();

  // info 使用 ref 避免 listOp 引用变化导致刷新循环
  const listOpRef = useRef(listOp.execute);
  listOpRef.current = listOp.execute;
  const createOpRef = useRef(createOp.execute);
  createOpRef.current = createOp.execute;
  const updateOpRef = useRef(updateOp.execute);
  updateOpRef.current = updateOp.execute;
  const deleteOpRef = useRef(deleteOp.execute);
  deleteOpRef.current = deleteOp.execute;

  // info 刷新列表
  const refresh = useCallback(async () => {
    const result = await listOpRef.current(
      async () => {
        const response = await executeWithRetry(async () => {
          return await client.listQuickPhrases(search || undefined);
        });
        return response.phrases;
      },
      { silent: true },
    );

    if (result.state === 'success' && result.data) {
      setPhrases(result.data);
    }
  }, [client, search, executeWithRetry]);

  // info 初始加载
  useEffect(() => {
    refresh();
  }, [refresh]);

  // info 创建短语
  const createPhrase = useCallback(
    async (label: string, text: string): Promise<QuickPhraseData | null> => {
      // info 校验数据
      const validation = validateData({ label, text }, quickPhraseSchema);
      if (!validation.valid) {
        return null;
      }

      const result = await createOpRef.current(
        async () => {
          const response = await executeWithRetry(async () => {
            return await client.createQuickPhrase({ label, text });
          });
          // info 创建成功后刷新列表
          await refresh();
          return response.phrase;
        },
        {
          successMessage: '快捷短语已创建',
          errorMessagePrefix: '创建失败',
        },
      );

      return result.state === 'success' ? result.data ?? null : null;
    },
    [client, createOpRef, refresh, executeWithRetry],
  );

  // info 更新短语
  const updatePhrase = useCallback(
    async (
      id: string,
      data: Partial<Pick<QuickPhraseData, 'label' | 'text'>>,
    ): Promise<QuickPhraseData | null> => {
      // info 校验更新数据
      if (data.label !== undefined) {
        const validation = validateData({ label: data.label }, quickPhraseSchema.pick({ label: true }));
        if (!validation.valid) {
          return null;
        }
      }

      const result = await updateOpRef.current(
        async () => {
          const response = await executeWithRetry(async () => {
            return await client.updateQuickPhrase({ id, ...data });
          });
          await refresh();
          return response.phrase;
        },
        {
          successMessage: '快捷短语已更新',
          errorMessagePrefix: '更新失败',
        },
      );

      return result.state === 'success' ? result.data ?? null : null;
    },
    [client, updateOpRef, refresh, executeWithRetry],
  );

  // info 删除短语
  const deletePhrase = useCallback(
    async (id: string): Promise<boolean> => {
      const result = await deleteOpRef.current(
        async () => {
          await executeWithRetry(async () => {
            await client.deleteQuickPhrase(id);
          });
          await refresh();
          return true;
        },
        {
          successMessage: '快捷短语已删除',
          errorMessagePrefix: '删除失败',
        },
      );

      return result.state === 'success' ? true : false;
    },
    [client, deleteOpRef, refresh, executeWithRetry],
  );

  return useMemo(
    () => ({
      phrases,
      search,
      setSearch,
      createPhrase,
      updatePhrase,
      deletePhrase,
      refresh,
      isLoading: listOp.state === 'loading',
      isCreating: createOp.state === 'loading',
      isUpdating: updateOp.state === 'loading',
      isDeleting: deleteOp.state === 'loading',
      error:
        listOp.error?.message ??
        createOp.error?.message ??
        updateOp.error?.message ??
        deleteOp.error?.message ??
        null,
    }),
    [
      phrases, search, createPhrase, updatePhrase, deletePhrase, refresh,
      listOp, createOp, updateOp, deleteOp,
    ],
  );
}