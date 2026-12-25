/**
 * 模型选项加载：本地模型 + IDE 云端模型 + 就绪租用隧道。
 */
import { useEffect, useState } from 'react';
import { localLlmApi } from '../apis/localLlmApi';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 模型选项
export interface ModelOption {
  id: string;
  name: string;
  loaded: boolean;
}

// 加载模型选项（挂载时一次）
export function useModelOptions(): ModelOption[] {
  // 界面翻译函数
  const t = useLocalLlmT();
  // 选项列表
  const [models, setModels] = useState<ModelOption[]>([]);

  // 挂载时读取三类模型
  useEffect(() => {
    // 避免旧请求在语言切换或卸载后覆盖新结果
    let active = true;
    void Promise.all([
      localLlmApi.adventureModels({ includeRemote: true }).catch(() => []),
      localLlmApi
        .cloudState()
        .then((state) =>
          state.providers.flatMap((provider) =>
            provider.models
              .filter((model) => model.selected && model.available)
              .map((model) => ({
                id: model.key,
                name: `${model.displayName}（${provider.name}）`,
                loaded: true,
              })),
          ),
        )
        .catch(() => []),
      localLlmApi
        .remoteTunnelList()
        .then((list) =>
          list
            .filter((tunnel) => tunnel.status === 'ready')
            .map((tunnel) => ({
              id: `vast/${tunnel.name}`,
              name: t('llm.{{p0}}（租用实例）', { p0: tunnel.name }),
              loaded: true,
            })),
        )
        .catch(() => []),
    ]).then(([local, cloud, remote]) => {
      if (!active) {
        return;
      }
      setModels([
        ...local.map((model) => ({ id: model.id, name: model.name, loaded: model.loaded })),
        ...cloud,
        ...remote,
      ]);
    });
    return () => {
      active = false;
    };
  }, [t]);

  return models;
}
