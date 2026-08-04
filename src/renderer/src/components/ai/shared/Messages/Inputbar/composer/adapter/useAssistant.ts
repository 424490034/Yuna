import { useMemo, useCallback } from 'react';
import { useChatStore } from '../../../../../../../features/openclaw/stores/chat';
import { toModel, type AdapterModel } from './types';

export interface AssistantContext {
  assistant: {
    id: string;
    name: string;
    emoji?: string;
    modelId?: string;
    settings: {
      enableWebSearch: boolean;
      reasoning_effort?: string;
      knowledgeBaseIds?: readonly string[];
    };
    knowledgeBaseIds?: readonly string[];
  } | null;
  isLoading: boolean;
  model: AdapterModel | undefined;
  isModelPending: boolean;
  isModelMissing: boolean;
  setModel: (nextModel: AdapterModel, extraSettings?: Record<string, unknown>) => Promise<void> | undefined;
  updateAssistantSettings: (settings: Record<string, unknown>) => Promise<void>;
}

export function useAssistant(
  agentId: string | null,
  _options?: { loadDefaultModel?: boolean },
): AssistantContext {
  const modelCatalog = useChatStore((s) => s.modelCatalog);
  const modelCatalogLoading = useChatStore((s) => s.modelCatalogLoading);
  const switchChatModel = useChatStore((s) => s.switchChatModel);
  const currentSessionKey = useChatStore((s) => s.currentSessionKey);
  const chatModelOverrides = useChatStore((s) => s.chatModelOverrides);

  const models = useMemo(() => modelCatalog.map(toModel), [modelCatalog]);

  const currentModelId = chatModelOverrides[currentSessionKey] || '';

  const model = useMemo(
    () => models.find((m) => m.id === currentModelId),
    [models, currentModelId],
  );

  const setModel = useCallback(
    (nextModel: AdapterModel, _extraSettings?: Record<string, unknown>): Promise<void> | undefined => {
      switchChatModel(currentSessionKey, nextModel.id);
      return undefined;
    },
    [switchChatModel, currentSessionKey],
  );

  const updateAssistantSettings = useCallback(
    async (_settings: Record<string, unknown>): Promise<void> => {
      if (!agentId) return;
      // 通过 NodeIPCServerUrl 调用更新接口
      // 当前使用本地 store 更新，持久化待后端 API 就绪
    },
    [agentId],
  );

  return {
    assistant: agentId
      ? {
          id: agentId,
          name: agentId,
          emoji: undefined,
          modelId: currentModelId,
          settings: {
            enableWebSearch: false,
            reasoning_effort: undefined,
            knowledgeBaseIds: undefined,
          },
          knowledgeBaseIds: undefined,
        }
      : null,
    isLoading: modelCatalogLoading,
    model,
    isModelPending: modelCatalogLoading,
    isModelMissing: !model && !modelCatalogLoading,
    setModel,
    updateAssistantSettings,
  };
}