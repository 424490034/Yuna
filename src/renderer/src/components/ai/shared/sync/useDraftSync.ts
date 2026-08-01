// info 草稿同步专用 Hook
// info 封装草稿保存/加载/删除的完整同步流程，含校验和状态反馈

import { useCallback, useMemo } from 'react';
import { draftSaveSchema, validateData } from './validation';
import { useSyncOperation } from './useSyncOperation';
import { useBidirectionalSync } from './useBidirectionalSync';
import { SyncApiClient, DraftSaveRequest } from './apiClient';
import { useRetry } from './useRetry';

// info 草稿数据
export interface DraftData {
  text: string;
  tokens?: Array<{ type: string; content: string; position: number }>;
}

// info 草稿同步 Hook
export function useDraftSync(
  // info 话题 ID
  topicId: string,
  // info API 客户端
  client: SyncApiClient,
): {
  // info 当前草稿数据
  draft: DraftData;
  // info 更新草稿（自动保存）
  updateDraft: (draft: DraftData) => void;
  // info 保存草稿（手动触发）
  saveDraft: () => Promise<DraftData | null>;
  // info 加载草稿
  loadDraft: () => Promise<DraftData | null>;
  // info 删除草稿
  removeDraft: () => Promise<boolean>;
  // info 是否正在保存
  isSaving: boolean;
  // info 是否正在加载
  isLoading: boolean;
  // info 保存错误
  saveError: string | null;
} {
  // info 重试管理器
  const { executeWithRetry } = useRetry();

  // info 保存操作状态
  const saveOp = useSyncOperation<DraftData>();

  // info 加载操作状态
  const loadOp = useSyncOperation<DraftData>();

  // info 删除操作状态
  const deleteOp = useSyncOperation<boolean>();

  // info 双向同步草稿数据
  const {
    value: draft,
    setValue: setDraft,
  } = useBidirectionalSync<DraftData>(
    `draft:${topicId}`,
    { text: '' },
    {
      loadRemote: async () => {
        const response = await client.loadDraft(topicId);
        if (response.draft) {
          return { text: response.draft.text, tokens: response.draft.tokens };
        }
        return null;
      },
      saveRemote: async (_key: string, value: DraftData) => {
        const request: DraftSaveRequest = {
          topicId,
          draft: { text: value.text, tokens: value.tokens },
        };
        await client.saveDraft(request);
      },
      debounceMs: 1000,
    },
  );

  // info 更新草稿（自动触发防抖保存）
  const updateDraft = useCallback(
    (newDraft: DraftData) => {
      // info 校验草稿数据
      const validation = validateData(
        { topicId, text: newDraft.text },
        draftSaveSchema,
      );
      if (!validation.valid) {
        return;
      }
      setDraft(newDraft);
    },
    [topicId, setDraft],
  );

  // info 手动保存草稿
  const saveDraft = useCallback(async (): Promise<DraftData | null> => {
    const result = await saveOp.execute(
      async () => {
        await executeWithRetry(async () => {
          const request: DraftSaveRequest = {
            topicId,
            draft: { text: draft.text, tokens: draft.tokens },
          };
          await client.saveDraft(request);
        });
        return draft;
      },
      {
        successMessage: '草稿已保存',
        errorMessagePrefix: '草稿保存失败',
      },
    );

    return result.state === 'success' ? result.data ?? null : null;
  }, [topicId, client, draft, saveOp, executeWithRetry]);

  // info 加载草稿
  const loadDraft = useCallback(async (): Promise<DraftData | null> => {
    const result = await loadOp.execute(
      async () => {
        const response = await executeWithRetry(async () => {
          return await client.loadDraft(topicId);
        });
        if (response.draft) {
          setDraft({ text: response.draft.text, tokens: response.draft.tokens });
          return { text: response.draft.text, tokens: response.draft.tokens };
        }
        return { text: '' };
      },
      {
        silent: true, // info 加载操作为静默操作
      },
    );

    return result.state === 'success' ? result.data ?? null : null;
  }, [topicId, client, setDraft, loadOp, executeWithRetry]);

  // info 删除草稿
  const removeDraft = useCallback(async (): Promise<boolean> => {
    const result = await deleteOp.execute(
      async () => {
        await executeWithRetry(async () => {
          await client.removeDraft(topicId);
        });
        setDraft({ text: '' });
        return true;
      },
      {
        successMessage: '草稿已删除',
        errorMessagePrefix: '草稿删除失败',
      },
    );

    return result.state === 'success' ? true : false;
  }, [topicId, client, setDraft, deleteOp, executeWithRetry]);

  return useMemo(
    () => ({
      draft,
      updateDraft,
      saveDraft,
      loadDraft,
      removeDraft,
      isSaving: saveOp.state === 'loading',
      isLoading: loadOp.state === 'loading',
      saveError: saveOp.error?.message ?? null,
    }),
    [draft, updateDraft, saveDraft, loadDraft, removeDraft, saveOp, loadOp],
  );
}