import { useMemo, useCallback } from 'react';
import { useChatStore } from '../../../../../../../features/openclaw/stores/chat';
import { toModel, type AdapterModel } from './types';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { useRequest } from '../../../../../../../hooks/useRequest';

export interface AssistantContext {
  assistant: {
    id: string;
    name: string;
    emoji?: string;
    modelId?: string;
    settings: {
      enableWebSearch: boolean;
      enableGenerateImage: boolean;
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
  updateAssistant: (patch: Record<string, unknown>) => Promise<void>;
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

  // info 通过 AIControlEdit 路由持久化配置
  const [, editRun] = useRequest<string, Record<string, unknown>>({
    url: NodeIPCServerUrl.AIControlEdit,
    method: 'post',
  }, { manual: true });

  const updateAssistantSettings = useCallback(
    async (settings: Record<string, unknown>): Promise<void> => {
      if (!agentId) return;
      try {
        await editRun({ data: settings });
      } catch {
        // 静默失败，不影响用户体验
      }
    },
    [agentId, editRun],
  );

  const updateAssistant = useCallback(
    async (patch: Record<string, unknown>): Promise<void> => {
      if (!agentId) return;
      try {
        await editRun({ data: patch });
      } catch {
        // 静默失败
      }
    },
    [agentId, editRun],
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
            enableGenerateImage: false,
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
    updateAssistant,
  };
}