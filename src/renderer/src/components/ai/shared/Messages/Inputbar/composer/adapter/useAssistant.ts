import { useMemo, useCallback, useEffect } from 'react';
import { useChatStore } from '../../../../../../../features/openclaw/stores/chat';
import { useChatCompatStore } from '../../../../../../../features/openclaw/stores/chat-compat';
import { useProviderStore } from '../../../../../../../features/openclaw/stores/providers';
import { useProviderSnapshot } from '../../../../../../../features/openclaw/hooks/useProviderSnapshot';
import { useElectronStoreValue } from '../../../../../../../hooks/useElectronStoreValue';
import { StorageKey } from '../../../../../../../consts/storage';
import type { AdapterModel } from './types';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { useRequest } from '../../../../../../../hooks/useRequest';

// info 从 provider 账户模型名中提取纯模型名（如 "glm-5-turbo" -> "glm-5-turbo"）
function extractProviderModelName(modelRef: string): string {
  const idx = modelRef.lastIndexOf('/');
  return idx >= 0 ? modelRef.slice(idx + 1) : modelRef;
}

// info 构建唯一模型标识（accountId/modelId 格式，确保不同账户的同名模型可区分）
function buildProviderModelKey(accountId: string, modelId: string): string {
  return `${accountId}/${modelId}`;
}

// info 从 provider 账户快照构建模型列表（对齐旧版 Inputbar 的 useModelSelection 数据源）
// info 仅展开已启用且配置了模型的账户，优先 customModels，回退到单个 model
function buildProviderModels(accounts: {
  id: string;
  vendorId: string;
  enabled: boolean;
  model?: string;
  metadata?: { customModels?: string[] };
}[]): AdapterModel[] {
  return accounts
    .filter((account) => account.enabled && (account.model || account.metadata?.customModels?.length))
    .flatMap((account) => {
      const modelIds = account.metadata?.customModels?.length
        ? account.metadata.customModels
        : account.model
          ? [account.model]
          : [];
      return modelIds.map((modelId) => {
        const name = extractProviderModelName(modelId);
        return {
          id: buildProviderModelKey(account.id, name),
          name,
          providerId: account.vendorId,
        } satisfies AdapterModel;
      });
    });
}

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
  models: AdapterModel[];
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
  // info 模型目录/切换/覆盖：v0.5.3 后从 compat store 取（委托到 OpenClawSessionsPatch）
  const modelCatalogLoading = useChatCompatStore((s) => s.modelCatalogLoading);
  const switchChatModel = useChatCompatStore((s) => s.switchChatModel);
  // info currentSessionKey 仍来自会话目录 store（v0.5.3 核心）
  const currentSessionKey = useChatStore((s) => s.currentSessionKey);
  const chatModelOverrides = useChatCompatStore((s) => s.chatModelOverrides);
  // info provider 账户快照（模型选择数据源，对齐旧版 Inputbar 的 useModelSelection）
  const providerAccounts = useProviderStore((s) => s.accounts);
  // info 刷新 provider 快照，确保模型列表有数据
  const { refreshSnapshot } = useProviderSnapshot();
  // info 上次选择的模型 ID（跨会话持久化缓存）
  const [cachedModelId, { update: updateCachedModelId }] =
    useElectronStoreValue<string>(StorageKey.ChatLastSelectedModel);

  useEffect(() => {
    void refreshSnapshot().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // info 模型列表：直接由 provider 账户构建（旧版 Inputbar 模型数据源）
  const models = useMemo(
    () => buildProviderModels(providerAccounts),
    [providerAccounts],
  );

  // info 当前模型 ID：会话 override > 持久化缓存 > 默认选中第一个模型
  const currentModelId = useMemo(() => {
    const overrideModelId = chatModelOverrides[currentSessionKey];
    if (overrideModelId) return overrideModelId;
    if (cachedModelId && models.some((m) => m.id === cachedModelId)) {
      return cachedModelId;
    }
    return models[0]?.id ?? '';
  }, [chatModelOverrides, currentSessionKey, cachedModelId, models]);

  const model = useMemo(
    () => models.find((m) => m.id === currentModelId),
    [models, currentModelId],
  );

  const setModel = useCallback(
    (nextModel: AdapterModel, _extraSettings?: Record<string, unknown>): Promise<void> | undefined => {
      switchChatModel(currentSessionKey, nextModel.id);
      // info 持久化缓存本次选择，下次进入自动选中
      updateCachedModelId(nextModel.id);
      return undefined;
    },
    [switchChatModel, currentSessionKey, updateCachedModelId],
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
    models,
    isModelPending: modelCatalogLoading,
    isModelMissing: !model && !modelCatalogLoading,
    setModel,
    updateAssistantSettings,
    updateAssistant,
  };
}