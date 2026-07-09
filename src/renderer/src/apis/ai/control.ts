import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

import type { AIControlEditRequest } from '../../../../main/utils/nodeServer/server/ai/control/edit';
import type { AIControl } from '../../../../main/utils/nodeServer/types/ai/controlType';
import { useCallback } from 'react';

export type {
  AIControlEditRequest,
  AIControl,
};

// 查询 AI 配置
export const useAIControlQuery = (manual = false) =>
  useRequest<AIControl>(
    {
      url: NodeIPCServerUrl.AIControlQuery,
      method: 'post',
    },
    {
      manual,
    },
  );

// 修改 AI 配置
export const useAIControlEdit = (initConfig?: AIControlEditRequest) =>
  useRequest<string, AIControlEditRequest>(
    {
      url: NodeIPCServerUrl.AIControlEdit,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

type AiModelsResponse = {
  data: AiModelItem[];
};

export type AiModelItem = {
  id: string;
  object?: string;
  created?: number;
  owned_by?: string;
  supported_endpoint_types?: string[];
};

export type { AiModelsResponse };

// ai 模型查询
export const useAiModels = () => {
  const [data, fetch] = useRequest<AiModelsResponse, void>(
    {},
    {
      manual: true,
    },
  );

  const handleFetch = useCallback(
    async (apiUrl: string, apiKey: string) => {
      return await fetch({
        url: apiUrl,
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
      });
    },
    [fetch],
  );

  return [data, handleFetch] as const;
};
