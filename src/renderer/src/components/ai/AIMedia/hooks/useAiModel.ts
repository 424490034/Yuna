import { useDebouncedCallback } from 'use-debounce';
import { useAIControlQuery, useAiModels } from '../../../../apis/ai/control';
import { useMessage } from '../../../../hooks/useMessage';
import { useCallback, useEffect } from 'react';
import type { AIControl } from '../../../../apis/ai/control';

export const useAIModel = () => {
  const { error } = useMessage();

  const [{ data: res, loading }, refreshControl] = useAIControlQuery(true);

  const [{ loading: modelsLoading, data: models }, aiModelsFetch] =
    useAiModels();

  const handleAiModelsGet = useDebouncedCallback(
    async (res?: AIControl) => {
      if (res && res.aiUrl && res.apiKey) {
        try {
          await aiModelsFetch(`${res.aiUrl}/v1/models`, res.apiKey);
        } catch (e: unknown) {
          error(`获取模型失败: ${String(e)}`);
        }
      }
    },
    1000,
    {
      leading: false,
      trailing: true,
    },
  );

  const handleFetchControl = useCallback(async () => {
    const { data } = await refreshControl();

    if (data && data.aiUrl && data.apiKey) {
      handleAiModelsGet(data);
    }
  }, [handleAiModelsGet, refreshControl]);

  useEffect(() => {
    handleFetchControl();
  }, [handleFetchControl]);

  return [
    {
      control: res,
      loading: loading || modelsLoading,
      models,
    },
    {
      onFetchControl: handleFetchControl,
    },
  ] as const;
};
