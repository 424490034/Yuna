import { useMemo, useCallback, useEffect } from 'react';
import { useChatStore } from '../../../../../../../features/openclaw/stores/chat';
import { useChatCompatStore } from '../../../../../../../features/openclaw/stores/chat-compat';
import { useProviderStore } from '../../../../../../../features/openclaw/stores/providers';
import {
  formatProviderDisplayName,
  resolveRuntimeProviderKey,
} from '../../../../../../../features/openclaw/lib/model-options';
import { hasConfiguredCredentials } from '../../../../../../../features/openclaw/lib/provider-accounts';
import type {
  ProviderAccount,
  ProviderVendorInfo,
  ProviderWithKeyInfo,
} from '../../../../../../../features/openclaw/lib/providers';
import { useProviderSnapshot } from '../../../../../../../features/openclaw/hooks/useProviderSnapshot';
import { useElectronStoreValue } from '../../../../../../../hooks/useElectronStoreValue';
import { StorageKey } from '../../../../../../../consts/storage';
import type { AdapterModel } from './types';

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
// info 展开主模型 + 备用模型 + customModels，所有供应商开放单账户多模型
// info 过滤未配置凭证的账户（API Key 模式必须有 hasKey，OAuth/本地模式直接放行），避免选中后发送报错
function buildProviderModels(
  accounts: ProviderAccount[],
  vendors: ProviderVendorInfo[],
  statuses: ProviderWithKeyInfo[],
): AdapterModel[] {
  // info 供应商 id → 元数据映射（用于归属提供商展示名）
  const vendorMap = new Map<string, ProviderVendorInfo>(
    (Array.isArray(vendors) ? vendors : []).map((vendor) => [
      vendor.id,
      vendor,
    ]),
  );
  // info 账户 id → 凭证状态映射（判断 API Key 是否已配置）
  const statusMap = new Map<string, ProviderWithKeyInfo>(
    (Array.isArray(statuses) ? statuses : []).map((status) => [
      status.id,
      status,
    ]),
  );
  return accounts
    .filter(
      (account) =>
        account.enabled &&
        hasConfiguredCredentials(account, statusMap.get(account.id)) &&
        (account.model ||
          account.fallbackModels?.length ||
          account.metadata?.customModels?.length),
    )
    .flatMap((account) => {
      // info 当前账户对应的运行时 provider key（判断备用引用归属）
      const runtimeProviderKey = resolveRuntimeProviderKey(account);
      // info 归属提供商展示名（内置=供应商名，custom/ollama=账户名），供选择器 label 区分同模型 ID
      const providerName = formatProviderDisplayName(account, vendorMap);
      const modelIds = [
        ...(account.model ? [account.model] : []),
        ...(account.fallbackModels ?? []).filter((modelId) => {
          const value = modelId.trim();
          // info 跳过明确归属其他 provider 的模型引用（由各自 provider 条目展示）
          if (
            value.includes('/') &&
            !value.startsWith(`${runtimeProviderKey}/`)
          ) {
            return false;
          }
          return true;
        }),
        ...(account.metadata?.customModels ?? []),
      ];
      // info 提取纯模型名并去重（保持 主 → 备用 → custom 顺序）
      const seen = new Set<string>();
      return modelIds
        .map((modelId) => extractProviderModelName(modelId))
        .filter((name) => {
          if (!name || seen.has(name)) return false;
          seen.add(name);
          return true;
        })
        .map((name) => {
          return {
            id: buildProviderModelKey(account.id, name),
            name,
            providerId: account.vendorId,
            providerName,
          } satisfies AdapterModel;
        });
    });
}

// info 助手运行时设置（按 agentId 持久化到 electron-store 的会话级偏好）
// info 当前架构无 assistant 专属配置接口，此处落盘本地偏好，避免误写全局 AI 控制配置
interface AssistantRuntimeSettings {
  enableWebSearch?: boolean;
  enableGenerateImage?: boolean;
  reasoning_effort?: string;
  knowledgeBaseIds?: readonly string[];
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
  setModel: (
    nextModel: AdapterModel,
    extraSettings?: Record<string, unknown>,
  ) => Promise<void> | undefined;
  updateAssistantSettings: (settings: Record<string, unknown>) => Promise<void>;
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
  // info 供应商元数据（用于模型选择器归属提供商展示名）
  const providerVendors = useProviderStore((s) => s.vendors);
  // info 账户凭证状态（含 hasKey，用于过滤未配置 Key 的账户）
  const providerStatuses = useProviderStore((s) => s.statuses);
  // info 刷新 provider 快照，确保模型列表有数据
  const { refreshSnapshot } = useProviderSnapshot();
  // info 上次选择的模型 ID（跨会话持久化缓存）
  const [cachedModelId, { update: updateCachedModelId }] =
    useElectronStoreValue<string>(StorageKey.ChatLastSelectedModel);
  // info 助手运行时设置（按 agentId 索引，持久化会话级偏好）
  const [runtimeSettings, { update: updateRuntimeSettings }] =
    useElectronStoreValue<Record<string, AssistantRuntimeSettings>>(
      StorageKey.AiAssistantRuntimeSettings,
    );

  useEffect(() => {
    void refreshSnapshot().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // info 模型列表：由 provider 账户构建，并过滤未配置凭证的账户（旧版 Inputbar 模型数据源）
  const models = useMemo(
    () => buildProviderModels(providerAccounts, providerVendors, providerStatuses),
    [providerAccounts, providerVendors, providerStatuses],
  );

  // info 当前模型 ID：会话 override > 持久化缓存 > 默认选中第一个模型
  // info override 需校验仍在可用列表中：历史会话残留的无效引用（如账户 Key 已清除被过滤）
  // info 回退到缓存或首项，避免发送时主进程抛"无法解析模型"错误
  const currentModelId = useMemo(() => {
    const overrideModelId = chatModelOverrides[currentSessionKey];
    if (overrideModelId && models.some((m) => m.id === overrideModelId)) {
      return overrideModelId;
    }
    if (cachedModelId && models.some((m) => m.id === cachedModelId)) {
      return cachedModelId;
    }
    return models[0]?.id ?? '';
  }, [chatModelOverrides, currentSessionKey, cachedModelId, models]);

  const model = useMemo(
    () => models.find((m) => m.id === currentModelId),
    [models, currentModelId],
  );

  // info 当前助手的运行时设置（无则回退默认值）
  const settingsForAgent = useMemo(
    () => (agentId ? (runtimeSettings?.[agentId] ?? {}) : {}),
    [agentId, runtimeSettings],
  );

  const setModel = useCallback(
    (
      nextModel: AdapterModel,
      extraSettings?: Record<string, unknown>,
    ): Promise<void> | undefined => {
      switchChatModel(currentSessionKey, nextModel.id);
      // info 持久化缓存本次选择，下次进入自动选中
      updateCachedModelId(nextModel.id);
      // info 合并模型切换附带设置（enableWebSearch / reasoning_effort）到助手偏好
      if (agentId && extraSettings && Object.keys(extraSettings).length > 0) {
        updateRuntimeSettings({
          ...runtimeSettings,
          [agentId]: {
            ...(runtimeSettings?.[agentId] ?? {}),
            ...extraSettings,
          },
        });
      }
      return undefined;
    },
    [
      agentId,
      currentSessionKey,
      runtimeSettings,
      switchChatModel,
      updateCachedModelId,
      updateRuntimeSettings,
    ],
  );

  // info 更新助手运行时设置：写入本地持久化偏好（按 agentId），不触碰全局 AI 控制配置
  const updateAssistantSettings = useCallback(
    async (settings: Record<string, unknown>): Promise<void> => {
      if (!agentId) return;
      updateRuntimeSettings({
        ...runtimeSettings,
        [agentId]: {
          ...(runtimeSettings?.[agentId] ?? {}),
          ...settings,
        },
      });
    },
    [agentId, runtimeSettings, updateRuntimeSettings],
  );

  return {
    assistant: agentId
      ? {
          id: agentId,
          name: agentId,
          emoji: undefined,
          modelId: currentModelId,
          settings: {
            enableWebSearch: settingsForAgent.enableWebSearch ?? false,
            enableGenerateImage: settingsForAgent.enableGenerateImage ?? false,
            reasoning_effort: settingsForAgent.reasoning_effort,
            knowledgeBaseIds: settingsForAgent.knowledgeBaseIds,
          },
          knowledgeBaseIds: settingsForAgent.knowledgeBaseIds,
        }
      : null,
    isLoading: modelCatalogLoading,
    model,
    models,
    isModelPending: modelCatalogLoading,
    isModelMissing: !model && !modelCatalogLoading,
    setModel,
    updateAssistantSettings,
  };
}
