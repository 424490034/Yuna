/**
 * 模型选项加载：本地模型 + OpenRouter + 就绪租用隧道。
 */
import { useEffect, useState } from 'react';
import { localLlmApi } from '../apis/localLlmApi';

// 模型选项
export interface ModelOption {
  id: string;
  name: string;
  loaded: boolean;
}

// 加载模型选项（挂载时一次）
export function useModelOptions(): ModelOption[] {
  // 选项列表
  const [models, setModels] = useState<ModelOption[]>([]);

  // 挂载时读取三类模型
  useEffect(() => {
    void Promise.all([
      localLlmApi.adventureModels({ includeRemote: true }).catch(() => []),
      localLlmApi
        .cloudState()
        .then((state) =>
          state.models.map((model) => ({
            id: `openrouter/${model.slug}`,
            name: `${model.info.name || model.slug}（OpenRouter）`,
            loaded: true,
          })),
        )
        .catch(() => []),
      localLlmApi
        .remoteTunnelList()
        .then((list) =>
          list
            .filter((tunnel) => tunnel.status === 'ready')
            .map((tunnel) => ({
              id: `vast/${tunnel.name}`,
              name: `${tunnel.name}（租用实例）`,
              loaded: true,
            })),
        )
        .catch(() => []),
    ]).then(([local, cloud, remote]) =>
      setModels([
        ...local.map((model) => ({ id: model.id, name: model.name, loaded: model.loaded })),
        ...cloud,
        ...remote,
      ]),
    );
  }, []);

  return models;
}
