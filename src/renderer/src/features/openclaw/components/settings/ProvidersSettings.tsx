/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Providers Settings Component
 * Manage AI provider configurations and API keys
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  PlusOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  EyeInvisibleOutlined,
  CheckOutlined,
  CloseOutlined,
  LoadingOutlined,
  KeyOutlined,
  ExportOutlined,
  CopyOutlined,
  CloseCircleOutlined,
  DownOutlined,
} from '@ant-design/icons';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Separator } from '../ui/separator';
import { Modal } from '../../../../components/Modal';
import {
  useProviderStore,
  type ProviderAccount,
  type ProviderConfig,
  type ProviderVendorInfo,
} from '../../stores/providers';
import {
  PROVIDER_TYPE_INFO,
  getProviderDocsUrl,
  type ProviderType,
  getProviderIconUrl,
  resolveProviderApiKeyForSave,
  resolveProviderModelForSave,
  shouldShowProviderModelId,
  shouldInvertInDark,
} from '../../lib/providers';
import {
  buildProviderAccountId,
  buildProviderListItems,
  hasConfiguredCredentials,
  type ProviderListItem,
} from '../../lib/provider-accounts';
import { cn } from '../../lib/utils';
import { useMessage } from '../../../../hooks/useMessage';
import { invokeIpc } from '../../lib/api-client';
import { useSettingsStore } from '../../stores/settings';
import { subscribeHostEvent } from '../../lib/host-events';
import { useProviderSnapshot } from '../../hooks/useProviderSnapshot';
import {
  useProviderUpsert,
  useProviderDelete,
  useProviderValidate,
  useProviderSetDefault,
  useProviderOAuth,
} from '../../apis/provider';

const inputClasses =
  'h-[44px] rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground placeholder:text-foreground/40';
const labelClasses = 'text-[14px] text-foreground/80 font-bold';
type CodePlanMode = 'apikey' | 'codeplan';

// info OpenClaw runtime 仅保留单个 `zai` key，Z.AI CN/Global 互斥；UI 层需要拦截
function isZaiProviderType(type: string | undefined): boolean {
  return type === 'zai' || type === 'zai-global';
}

function normalizeFallbackProviderIds(ids?: string[]): string[] {
  return Array.from(new Set((ids ?? []).filter(Boolean)));
}

function getProtocolBaseUrlPlaceholder(
  apiProtocol: ProviderAccount['apiProtocol'],
): string {
  if (apiProtocol === 'anthropic-messages') {
    return 'https://api.example.com/anthropic';
  }
  return 'https://api.example.com/v1';
}

function fallbackProviderIdsEqual(a?: string[], b?: string[]): boolean {
  const left = normalizeFallbackProviderIds(a).sort();
  const right = normalizeFallbackProviderIds(b).sort();
  return (
    left.length === right.length &&
    left.every((id, index) => id === right[index])
  );
}

function normalizeFallbackModels(models?: string[]): string[] {
  return Array.from(
    new Set((models ?? []).map((model) => model.trim()).filter(Boolean)),
  );
}

function fallbackModelsEqual(a?: string[], b?: string[]): boolean {
  const left = normalizeFallbackModels(a);
  const right = normalizeFallbackModels(b);
  return (
    left.length === right.length &&
    left.every((model, index) => model === right[index])
  );
}

function getUserAgentHeader(headers?: Record<string, string>): string {
  if (!headers) return '';
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === 'user-agent') {
      return value;
    }
  }
  return '';
}

function mergeHeadersWithUserAgent(
  headers: Record<string, string> | undefined,
  userAgent: string,
): Record<string, string> {
  const next = Object.fromEntries(
    Object.entries(headers ?? {}).filter(
      ([key]) => key.toLowerCase() !== 'user-agent',
    ),
  );
  const normalizedUserAgent = userAgent.trim();
  if (normalizedUserAgent) {
    next['User-Agent'] = normalizedUserAgent;
  }
  return next;
}

function isCodePlanMode(
  baseUrl: string | undefined,
  modelId: string | undefined,
  codePlanPresetBaseUrl?: string,
  codePlanPresetModelId?: string,
): boolean {
  if (!codePlanPresetBaseUrl || !codePlanPresetModelId) return false;
  return (
    (baseUrl || '').trim() === codePlanPresetBaseUrl &&
    (modelId || '').trim() === codePlanPresetModelId
  );
}

function shouldShowUserAgentField(account: ProviderAccount): boolean {
  return account.vendorId === 'custom';
}

function shouldShowUserAgentFieldForNewProvider(
  providerType: ProviderType | null,
): boolean {
  return providerType === 'custom';
}

function getAuthModeLabel(authMode: ProviderAccount['authMode']): string {
  switch (authMode) {
    case 'api_key':
      return 'API 密钥';
    case 'oauth_device':
      return '设备授权';
    case 'oauth_browser':
      return '浏览器授权';
    case 'local':
      return '本地';
    default:
      return authMode;
  }
}

export function ProvidersSettings() {
  const { success, error, warning: _warning } = useMessage();
  const devModeUnlocked = useSettingsStore((state) => state.devModeUnlocked);
  const { statuses, accounts, vendors, defaultAccountId, loading } =
    useProviderStore();
  const setDefaultAccountId = useProviderStore(
    (state) => state.setDefaultAccountId,
  );

  /* API hooks */
  const { refreshSnapshot } = useProviderSnapshot();
  const [, upsertFetch] = useProviderUpsert();
  const [, deleteFetch] = useProviderDelete();
  const [, validateFetch] = useProviderValidate();
  const [, setDefaultFetch] = useProviderSetDefault();
  const [, oauthFetch] = useProviderOAuth();

  const [showAddDialog, setShowAddDialog] = useState(false);
  const [editingProvider, setEditingProvider] = useState<string | null>(null);
  /* 增删改操作进行中的锁，防止并发操作导致状态不一致 */
  const [mutating, setMutating] = useState(false);
  const vendorMap = new Map(vendors.map((vendor) => [vendor.id, vendor]));
  const existingVendorIds = new Set(
    accounts.map((account) => account.vendorId),
  );
  const displayProviders = useMemo(
    () => buildProviderListItems(accounts, statuses, vendors, defaultAccountId),
    [accounts, statuses, vendors, defaultAccountId],
  );

  useEffect(() => {
    refreshSnapshot();
  }, [refreshSnapshot]);

  const handleAddProvider = async (
    type: ProviderType,
    name: string,
    apiKey: string,
    options?: {
      baseUrl?: string;
      proxyUrl?: string;
      model?: string;
      fallbackModels?: string[];
      authMode?: ProviderAccount['authMode'];
      apiProtocol?: ProviderAccount['apiProtocol'];
      headers?: Record<string, string>;
      metadata?: ProviderAccount['metadata'];
    },
  ) => {
    if (mutating) return;
    setMutating(true);
    const vendor = vendorMap.get(type);
    const id = buildProviderAccountId(type, null, vendors);
    const effectiveApiKey = resolveProviderApiKeyForSave(type, apiKey);
    try {
      /* 创建账户 */
      await upsertFetch({
        data: {
          account: {
            id,
            vendorId: type,
            label: name,
            authMode:
              options?.authMode ||
              vendor?.defaultAuthMode ||
              (type === 'ollama' ? 'local' : 'api_key'),
            baseUrl: options?.baseUrl,
            apiProtocol: options?.apiProtocol,
            headers: options?.headers,
            proxyUrl: options?.proxyUrl,
            model: options?.model,
            fallbackModels: options?.fallbackModels,
            metadata: options?.metadata,
            enabled: true,
            isDefault: false,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          apiKey: effectiveApiKey,
        },
      });

      if (!defaultAccountId) {
        /* 设置默认账户 */
        await setDefaultFetch({ data: { accountId: id } });
        setDefaultAccountId(id);
      }

      /* 刷新快照 */
      await refreshSnapshot();
      setShowAddDialog(false);
      success('提供商已添加');
    } catch (err) {
      error(`添加失败: ${err}`);
    } finally {
      setMutating(false);
    }
  };

  const handleDeleteProvider = async (providerId: string) => {
    if (mutating) return;
    setMutating(true);
    try {
      /* 删除 Provider */
      await deleteFetch({ data: { providerId } });
      /* 刷新快照，确保服务端状态同步 */
      await refreshSnapshot();
      success('提供商已删除');
    } catch (err) {
      error(`删除失败: ${err}`);
    } finally {
      setMutating(false);
    }
  };

  const handleSetDefault = async (providerId: string) => {
    if (mutating) return;
    setMutating(true);
    try {
      /* 设置默认 Provider */
      await setDefaultFetch({ data: { accountId: providerId } });
      setDefaultAccountId(providerId);
      success('默认提供商已更新');
    } catch (err) {
      error(`设置默认失败: ${err}`);
    } finally {
      setMutating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2
          className="text-3xl font-serif text-foreground font-normal tracking-tight"
          style={{
            fontFamily: 'Georgia, Cambria, "Times New Roman", Times, serif',
          }}
        >
          AI 提供商
        </h2>
        <Button
          onClick={() => setShowAddDialog(true)}
          disabled={mutating}
          className="rounded-full px-5 h-9 shadow-none font-medium text-[13px]"
        >
          <PlusOutlined style={{ fontSize: 16 }} className="mr-2" />
          添加
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground bg-muted rounded-3xl border border-transparent border-dashed">
          <LoadingOutlined style={{ fontSize: 24 }} className="animate-spin" />
        </div>
      ) : displayProviders.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-muted-foreground bg-muted rounded-3xl border border-transparent border-dashed">
          <KeyOutlined style={{ fontSize: 48 }} className="mb-4 opacity-50" />
          <h3 className="text-[15px] font-medium mb-1 text-foreground">
            暂无提供商
          </h3>
          <p className="text-[13px] text-center mb-6 max-w-sm">
            添加 AI 提供商以开始使用
          </p>
          <Button
            onClick={() => setShowAddDialog(true)}
            className="rounded-full px-6 h-10 bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            <PlusOutlined style={{ fontSize: 16 }} className="mr-2" />
            添加提供商
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {displayProviders.map((item) => (
            <ProviderCard
              key={item.account.id}
              item={item}
              allProviders={displayProviders}
              isDefault={item.account.id === defaultAccountId}
              isEditing={editingProvider === item.account.id}
              disabled={mutating}
              onEdit={() => setEditingProvider(item.account.id)}
              onCancelEdit={() => setEditingProvider(null)}
              onDelete={() => handleDeleteProvider(item.account.id)}
              onSetDefault={() => handleSetDefault(item.account.id)}
              onSaveEdits={async (payload) => {
                const updates: Partial<ProviderAccount> = {};
                if (payload.updates) {
                  if (payload.updates.baseUrl !== undefined)
                    updates.baseUrl = payload.updates.baseUrl;
                  if (payload.updates.apiProtocol !== undefined)
                    updates.apiProtocol = payload.updates.apiProtocol;
                  if (payload.updates.headers !== undefined)
                    updates.headers = payload.updates.headers;
                  if (payload.updates.model !== undefined)
                    updates.model = payload.updates.model;
                  if (payload.updates.fallbackModels !== undefined)
                    updates.fallbackModels = payload.updates.fallbackModels;
                  if (payload.updates.fallbackProviderIds !== undefined) {
                    updates.fallbackAccountIds =
                      payload.updates.fallbackProviderIds;
                  }
                  if (payload.updates.metadata !== undefined) {
                    updates.metadata = payload.updates.metadata;
                  }
                }
                /* 更新账户 */
                await upsertFetch({
                  data: {
                    providerId: item.account.id,
                    updates,
                    apiKey: payload.newApiKey,
                  },
                });
                /* 刷新快照 */
                await refreshSnapshot();
                setEditingProvider(null);
              }}
              onValidateKey={async (key, options) => {
                /* 验证 API Key */
                const result = await validateFetch({
                  data: {
                    providerId: item.account.id,
                    apiKey: key || undefined,
                    options,
                  },
                });
                return result?.data ?? { valid: false, error: '验证失败' };
              }}
              devModeUnlocked={devModeUnlocked}
            />
          ))}
        </div>
      )}

      {showAddDialog && (
        <AddProviderDialog
          existingVendorIds={existingVendorIds}
          vendors={vendors}
          disabled={mutating}
          onClose={() => setShowAddDialog(false)}
          onAdd={handleAddProvider}
          onValidateKey={async (type, key, options) => {
            /* 验证 API Key */
            const result = await validateFetch({
              data: {
                providerId: type,
                apiKey: key,
                options,
              },
            });
            return result?.data ?? { valid: false, error: '验证失败' };
          }}
          onOAuthAction={async (data) => {
            /* OAuth 操作 */
            const result = await oauthFetch({ data });
            return result?.data;
          }}
          devModeUnlocked={devModeUnlocked}
        />
      )}
    </div>
  );
}

interface ProviderCardProps {
  item: ProviderListItem;
  allProviders: ProviderListItem[];
  isDefault: boolean;
  isEditing: boolean;
  disabled?: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onDelete: () => void;
  onSetDefault: () => void;
  onSaveEdits: (payload: {
    newApiKey?: string;
    updates?: Partial<ProviderConfig>;
  }) => Promise<void>;
  onValidateKey: (
    key: string,
    options?: {
      baseUrl?: string;
      apiProtocol?: ProviderAccount['apiProtocol'];
    },
  ) => Promise<{ valid: boolean; error?: string }>;
  devModeUnlocked: boolean;
}

function ProviderCard({
  item,
  allProviders,
  isDefault,
  isEditing,
  disabled,
  onEdit,
  onCancelEdit,
  onDelete,
  onSetDefault,
  onSaveEdits,
  onValidateKey,
  devModeUnlocked,
}: ProviderCardProps) {
  const { success, error } = useMessage();
  const { account, vendor, status } = item;
  const [newKey, setNewKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(account.baseUrl || '');
  // info Provider 级 HTTP(S) 代理（专项 F）：空走 session 默认代理
  const [proxyUrl, setProxyUrl] = useState(account.proxyUrl || '');
  const [apiProtocol, setApiProtocol] = useState<
    ProviderAccount['apiProtocol']
  >(account.apiProtocol || 'openai-completions');
  const [userAgent, setUserAgent] = useState(
    getUserAgentHeader(account.headers),
  );
  const [modelId, setModelId] = useState(account.model || '');
  const [fallbackModelsText, setFallbackModelsText] = useState(
    normalizeFallbackModels(account.fallbackModels).join('\n'),
  );
  const [fallbackProviderIds, setFallbackProviderIds] = useState<string[]>(
    normalizeFallbackProviderIds(account.fallbackAccountIds),
  );
  const [showKey, setShowKey] = useState(false);
  const [showFallback, setShowFallback] = useState(false);
  const [hideOAuth, setHideOAuth] = useState(Boolean(account.metadata?.hideOAuth));
  // info 多模态（视觉）开关：开启表示模型支持图片输入（默认关闭）
  const [enableVision, setEnableVision] = useState(Boolean(account.metadata?.enableVision));
  const [validating, setValidating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [codePlanMode, setCodePlanMode] = useState<CodePlanMode>('apikey');

  const typeInfo = PROVIDER_TYPE_INFO.find((t) => t.id === account.vendorId);
  const providerDocsUrl = getProviderDocsUrl(typeInfo, 'zh');
  const showModelIdField = shouldShowProviderModelId(typeInfo, devModeUnlocked);
  const codePlanPreset =
    typeInfo?.codePlanPresetBaseUrl && typeInfo?.codePlanPresetModelId
      ? {
          baseUrl: typeInfo.codePlanPresetBaseUrl,
          modelId: typeInfo.codePlanPresetModelId,
        }
      : null;
  const effectiveDocsUrl =
    codePlanMode === 'codeplan' && typeInfo?.codePlanDocsUrl
      ? typeInfo.codePlanDocsUrl
      : providerDocsUrl;
  const canEditModelConfig = Boolean(typeInfo?.showBaseUrl || showModelIdField);
  const showUserAgentField = shouldShowUserAgentField(account);

  useEffect(() => {
    if (isEditing) {
      setNewKey('');
      setShowKey(false);
      setBaseUrl(account.baseUrl || '');
      setProxyUrl(account.proxyUrl || '');
      setApiProtocol(account.apiProtocol || 'openai-completions');
      setUserAgent(getUserAgentHeader(account.headers));
      setModelId(account.model || '');
      setFallbackModelsText(
        normalizeFallbackModels(account.fallbackModels).join('\n'),
      );
      setFallbackProviderIds(
        normalizeFallbackProviderIds(account.fallbackAccountIds),
      );
      setHideOAuth(Boolean(account.metadata?.hideOAuth));
      setCodePlanMode(
        isCodePlanMode(
          account.baseUrl,
          account.model,
          typeInfo?.codePlanPresetBaseUrl,
          typeInfo?.codePlanPresetModelId,
        )
          ? 'codeplan'
          : 'apikey',
      );
    }
  }, [
    isEditing,
    account.baseUrl,
    account.proxyUrl,
    account.headers,
    account.fallbackModels,
    account.fallbackAccountIds,
    account.metadata?.hideOAuth,
    account.model,
    account.apiProtocol,
    account.vendorId,
    typeInfo?.codePlanPresetBaseUrl,
    typeInfo?.codePlanPresetModelId,
  ]);

  const fallbackOptions = allProviders.filter(
    (candidate) => candidate.account.id !== account.id,
  );
  const canToggleOAuthVisibility = Boolean(typeInfo?.isOAuth && typeInfo?.supportsApiKey);

  const toggleFallbackProvider = useCallback((providerId: string) => {
    setFallbackProviderIds((current) =>
      current.includes(providerId)
        ? current.filter((id) => id !== providerId)
        : [...current, providerId],
    );
  }, []);

  const handleTestProvider = useCallback(async () => {
    setValidating(true);
    try {
      const result = await onValidateKey(newKey.trim(), {
        baseUrl: baseUrl.trim() || undefined,
        apiProtocol:
          account.vendorId === 'custom' || account.vendorId === 'ollama'
            ? apiProtocol
            : undefined,
      });
      if (result.valid) {
        success('验证通过');
        return;
      }
      error(result.error || '验证失败');
    } catch (err) {
      error(`验证失败: ${err}`);
    } finally {
      setValidating(false);
    }
  }, [
    account.vendorId,
    apiProtocol,
    baseUrl,
    error,
    newKey,
    onValidateKey,
    success,
  ]);

  const handleSaveEdits = async () => {
    setSaving(true);
    try {
      const payload: { newApiKey?: string; updates?: Partial<ProviderConfig> } =
        {};
      const normalizedFallbackModels = normalizeFallbackModels(
        fallbackModelsText.split('\n'),
      );

      if (newKey.trim()) {
        setValidating(true);
        const result = await onValidateKey(newKey, {
          baseUrl: baseUrl.trim() || undefined,
          apiProtocol:
            account.vendorId === 'custom' || account.vendorId === 'ollama'
              ? apiProtocol
              : undefined,
        });
        setValidating(false);
        if (!result.valid) {
          error(result.error || '密钥无效');
          setSaving(false);
          return;
        }
        payload.newApiKey = newKey.trim();
      }

      {
        if (showModelIdField && !modelId.trim()) {
          error('模型 ID 必填');
          setSaving(false);
          return;
        }

        const updates: Partial<ProviderConfig> = {};
        if (
          typeInfo?.showBaseUrl &&
          (baseUrl.trim() || undefined) !== (account.baseUrl || undefined)
        ) {
          updates.baseUrl = baseUrl.trim() || undefined;
        }
        if ((proxyUrl.trim() || undefined) !== (account.proxyUrl || undefined)) {
          updates.proxyUrl = proxyUrl.trim() || undefined;
        }
        if (
          (account.vendorId === 'custom' || account.vendorId === 'ollama') &&
          apiProtocol !== account.apiProtocol
        ) {
          updates.apiProtocol = apiProtocol;
        }
        if (
          showModelIdField &&
          (modelId.trim() || undefined) !== (account.model || undefined)
        ) {
          updates.model = modelId.trim() || undefined;
        }
        const existingUserAgent = getUserAgentHeader(account.headers).trim();
        const nextUserAgent = userAgent.trim();
        if (nextUserAgent !== existingUserAgent) {
          updates.headers = mergeHeadersWithUserAgent(
            account.headers,
            nextUserAgent,
          );
        }
        if (
          !fallbackModelsEqual(normalizedFallbackModels, account.fallbackModels)
        ) {
          updates.fallbackModels = normalizedFallbackModels;
        }
        if (
          !fallbackProviderIdsEqual(
            fallbackProviderIds,
            account.fallbackAccountIds,
          )
        ) {
          updates.fallbackProviderIds =
            normalizeFallbackProviderIds(fallbackProviderIds);
        }
        if (
          (canToggleOAuthVisibility && hideOAuth !== Boolean(account.metadata?.hideOAuth)) ||
          enableVision !== Boolean(account.metadata?.enableVision)
        ) {
          updates.metadata = {
            ...account.metadata,
            ...(canToggleOAuthVisibility ? { hideOAuth } : {}),
            enableVision,
          };
        }
        if (Object.keys(updates).length > 0) {
          payload.updates = updates;
        }
      }

      if (
        account.vendorId === 'ollama' &&
        !status?.hasKey &&
        !payload.newApiKey
      ) {
        payload.newApiKey = resolveProviderApiKeyForSave(
          account.vendorId,
          '',
        ) as string;
      }

      if (!payload.newApiKey && !payload.updates) {
        onCancelEdit();
        setSaving(false);
        return;
      }

      await onSaveEdits(payload);
      setNewKey('');
      success('提供商已更新');
    } catch (err) {
      error(`更新失败: ${err}`);
    } finally {
      setSaving(false);
      setValidating(false);
    }
  };

  const currentInputClasses = isDefault
    ? 'h-[40px] rounded-xl font-mono text-[13px] bg-white dark:bg-card border-border focus-visible:ring-2 focus-visible:ring-blue-500/50 shadow-sm'
    : inputClasses;

  const currentLabelClasses = isDefault
    ? 'text-[13px] text-muted-foreground'
    : labelClasses;
  const currentSectionLabelClasses = isDefault
    ? 'text-[14px] font-bold text-foreground/80'
    : labelClasses;

  return (
    <div
      className={cn(
        'group flex flex-col p-4 rounded-2xl transition-all relative overflow-hidden hover:bg-muted',
        isDefault
          ? 'bg-black/[0.04] dark:bg-white/[0.06] border border-transparent'
          : 'bg-transparent border border-transparent',
      )}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="h-[42px] w-[42px] shrink-0 flex items-center justify-center text-foreground border border-border rounded-full bg-muted shadow-sm group-hover:scale-105 transition-transform">
            {getProviderIconUrl(account.vendorId) ? (
              <img
                src={getProviderIconUrl(account.vendorId)}
                alt={typeInfo?.name || account.vendorId}
                className={cn(
                  'h-5 w-5',
                  shouldInvertInDark(account.vendorId) && 'dark:invert',
                )}
              />
            ) : (
              <span className="text-xl">
                {vendor?.icon || typeInfo?.icon || '⚙️'}
              </span>
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-[15px] text-foreground">
                {account.label}
              </span>
              {isDefault && (
                <span className="flex items-center gap-1 font-mono text-[10px] font-medium px-2 py-0.5 rounded-full bg-black/[0.04] dark:bg-white/[0.08] border-0 shadow-none text-foreground/70">
                  <CheckOutlined style={{ fontSize: 12 }} />
                  默认
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-0.5 text-[13px] text-muted-foreground">
              <span className="capitalize">
                {vendor?.name || account.vendorId}
              </span>
              <span className="w-1 h-1 rounded-full bg-muted-foreground" />
              <span>{getAuthModeLabel(account.authMode)}</span>
              {account.model && (
                <>
                  <span className="w-1 h-1 rounded-full bg-muted-foreground" />
                  <span className="truncate max-w-[200px] text-foreground font-medium">
                    {account.model}
                  </span>
                </>
              )}
              {/* 模型能力标签 */}
              {typeInfo?.defaultModelCapabilities && (
                <ModelCapabilityBadges
                  capabilities={typeInfo.defaultModelCapabilities}
                />
              )}
              <span className="w-1 h-1 rounded-full bg-muted-foreground" />
              <span className="flex items-center gap-1">
                {hasConfiguredCredentials(account, status) ? (
                  <>
                    <div className="w-1.5 h-1.5 rounded-full bg-green-500" />{' '}
                    已配置
                  </>
                ) : (
                  <>
                    <div className="w-1.5 h-1.5 rounded-full bg-red-500" />{' '}
                    密钥缺失
                  </>
                )}
              </span>
              {(account.fallbackModels?.length ?? 0) > 0 && (
                <>
                  <span className="w-1 h-1 rounded-full bg-muted-foreground" />
                  <span
                    className="truncate max-w-[150px] text-foreground font-medium"
                    title="多模型"
                  >
                    模型数:{' '}
                    {
                      normalizeFallbackModels([
                        account.model ?? '',
                        ...(account.fallbackModels ?? []),
                      ]).length
                    }
                  </span>
                </>
              )}
              {(account.fallbackAccountIds?.length ?? 0) > 0 && (
                <>
                  <span className="w-1 h-1 rounded-full bg-muted-foreground" />
                  <span
                    className="truncate max-w-[150px] text-foreground font-medium"
                    title="备用提供商"
                  >
                    备用:{' '}
                    {normalizeFallbackProviderIds(account.fallbackAccountIds)
                      .map(
                        (fallbackId) =>
                          allProviders.find(
                            (candidate) =>
                              candidate.account.id === fallbackId,
                          )?.account.label,
                      )
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {!isEditing && (
          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            {!isDefault && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-full text-muted-foreground hover:text-blue-600 hover:bg-white dark:hover:bg-card shadow-sm"
                onClick={onSetDefault}
                title="设为默认"
              >
                <CheckOutlined style={{ fontSize: 16 }} />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground hover:bg-white dark:hover:bg-card shadow-sm"
              onClick={onEdit}
              disabled={disabled}
              title="编辑密钥"
            >
              <EditOutlined style={{ fontSize: 16 }} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-full text-muted-foreground hover:text-destructive hover:bg-white dark:hover:bg-card shadow-sm"
              onClick={onDelete}
              disabled={disabled}
              title="删除"
            >
              <DeleteOutlined style={{ fontSize: 16 }} />
            </Button>
          </div>
        )}
      </div>

      {isEditing && (
        <div className="space-y-6 mt-4 pt-4 border-t border-border">
          {effectiveDocsUrl && (
            <div className="flex justify-end -mt-2 mb-2">
              <a
                href={effectiveDocsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[12px] text-blue-500 hover:text-blue-600 font-medium inline-flex items-center gap-1"
              >
                查看文档
                <ExportOutlined style={{ fontSize: 12 }} />
              </a>
            </div>
          )}
          {canEditModelConfig && (
            <div className="space-y-3">
              <p className={currentSectionLabelClasses}>模型配置</p>
              {typeInfo?.showBaseUrl && (
                <div className="space-y-1.5">
                  <Label className={currentLabelClasses}>基础 URL</Label>
                  <Input
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder={getProtocolBaseUrlPlaceholder(apiProtocol)}
                    className={currentInputClasses}
                  />
                </div>
              )}
              {showModelIdField && (
                <div className="space-y-1.5 pt-2">
                  <Label className={currentLabelClasses}>模型 ID</Label>
                  <Input
                    value={modelId}
                    onChange={(e) => setModelId(e.target.value)}
                    placeholder={
                      typeInfo?.modelIdPlaceholder || 'provider/model-id'
                    }
                    className={currentInputClasses}
                  />
                </div>
              )}
              {codePlanPreset && (
                <div className="space-y-1.5 pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label className={currentLabelClasses}>
                      coding plan预设
                    </Label>
                    {typeInfo?.codePlanDocsUrl && (
                      <a
                        href={typeInfo.codePlanDocsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[12px] text-blue-500 hover:text-blue-600 font-medium inline-flex items-center gap-1"
                      >
                        查看文档
                        <ExportOutlined style={{ fontSize: 12 }} />
                      </a>
                    )}
                  </div>
                  <div className="flex gap-2 text-[13px]">
                    <button
                      type="button"
                      onClick={() => {
                        setCodePlanMode('apikey');
                        setBaseUrl(typeInfo?.defaultBaseUrl || '');
                        if (modelId.trim() === codePlanPreset.modelId) {
                          setModelId(typeInfo?.defaultModelId || '');
                        }
                      }}
                      className={cn(
                        'flex-1 py-1.5 px-3 rounded-lg border transition-colors',
                        codePlanMode === 'apikey'
                          ? 'bg-muted border-border shadow-sm font-medium'
                          : 'border-transparent bg-muted text-muted-foreground hover:bg-muted',
                      )}
                    >
                      API 密钥
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCodePlanMode('codeplan');
                        setBaseUrl(codePlanPreset.baseUrl);
                        if (
                          !modelId.trim() ||
                          modelId.trim() === typeInfo?.defaultModelId
                        ) {
                          setModelId(codePlanPreset.modelId);
                        }
                      }}
                      className={cn(
                        'flex-1 py-1.5 px-3 rounded-lg border transition-colors',
                        codePlanMode === 'codeplan'
                          ? 'bg-muted border-border shadow-sm font-medium'
                          : 'border-transparent bg-muted text-muted-foreground hover:bg-muted',
                      )}
                    >
                      coding plan模式
                    </button>
                  </div>
                  {codePlanMode === 'codeplan' && (
                    <p className="text-[12px] text-muted-foreground">
                      使用预设的 coding plan 配置（{codePlanPreset.baseUrl} / {codePlanPreset.modelId}）
                    </p>
                  )}
                </div>
              )}
              {account.vendorId === 'custom' && (
                <div className="space-y-1.5 pt-2">
                  <Label className={currentLabelClasses}>协议</Label>
                  <div className="flex gap-2 text-[13px]">
                    <button
                      type="button"
                      onClick={() => setApiProtocol('openai-completions')}
                      className={cn(
                        'flex-1 py-1.5 px-3 rounded-lg border transition-colors',
                        apiProtocol === 'openai-completions'
                          ? 'bg-muted border-border shadow-sm font-medium'
                          : 'border-transparent bg-muted text-muted-foreground hover:bg-muted',
                      )}
                    >
                      OpenAI Completions
                    </button>
                    <button
                      type="button"
                      onClick={() => setApiProtocol('openai-responses')}
                      className={cn(
                        'flex-1 py-1.5 px-3 rounded-lg border transition-colors',
                        apiProtocol === 'openai-responses'
                          ? 'bg-muted border-border shadow-sm font-medium'
                          : 'border-transparent bg-muted text-muted-foreground hover:bg-muted',
                      )}
                    >
                      OpenAI Responses
                    </button>
                    <button
                      type="button"
                      onClick={() => setApiProtocol('anthropic-messages')}
                      className={cn(
                        'flex-1 py-1.5 px-3 rounded-lg border transition-colors',
                        apiProtocol === 'anthropic-messages'
                          ? 'bg-muted border-border shadow-sm font-medium'
                          : 'border-transparent bg-muted text-muted-foreground hover:bg-muted',
                      )}
                    >
                      Anthropic
                    </button>
                  </div>
                </div>
              )}
              {showUserAgentField && (
                <div className="space-y-1.5 pt-2">
                  <Label className={currentLabelClasses}>User-Agent</Label>
                  <Input
                    value={userAgent}
                    onChange={(e) => setUserAgent(e.target.value)}
                    placeholder="自定义 User-Agent 头"
                    className={currentInputClasses}
                  />
                </div>
              )}
            </div>
          )}
          {canToggleOAuthVisibility && (
            <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted p-3 text-[13px]">
              <span className="space-y-0.5">
                <span className="block font-bold text-foreground/80">隐藏 OAuth 入口</span>
                <span className="block text-[12px] text-muted-foreground">
                  隐藏后仅保留 API 密钥配置方式
                </span>
              </span>
              <input
                type="checkbox"
                checked={hideOAuth}
                onChange={(event) => setHideOAuth(event.target.checked)}
                className="rounded border-border text-blue-500 focus:ring-blue-500/50"
              />
            </label>
          )}
          <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted p-3 text-[13px]">
            <span className="space-y-0.5">
              <span className="block font-bold text-foreground/80">多模态（视觉）</span>
              <span className="block text-[12px] text-muted-foreground">
                开启后附件图片将以 image_url 内联发给模型；关闭则仅传文件路径供工具读取
              </span>
            </span>
            <input
              type="checkbox"
              checked={enableVision}
              onChange={(event) => setEnableVision(event.target.checked)}
              className="rounded border-border text-blue-500 focus:ring-blue-500/50"
            />
          </label>
          {/* Provider 级 HTTP 代理（专项 F）：所有 AI 请求走该代理，留空走系统默认代理策略 */}
          <div className="space-y-1.5">
            <Label className={currentLabelClasses}>HTTP 代理</Label>
            <Input
              value={proxyUrl}
              onChange={(e) => setProxyUrl(e.target.value)}
              placeholder="http://127.0.0.1:7890（留空走系统代理）"
              className={currentInputClasses}
            />
            <p className="text-[12px] text-muted-foreground">
              仅对该提供商生效，支持 http/https/socks5
            </p>
          </div>
          {/* 多模型配置区块：主模型 + 模型列表显式展示，备用提供商保留折叠 */}
          <div className="space-y-3">
            <p className={currentSectionLabelClasses}>多模型配置</p>
            <div className="space-y-1.5">
              <Label htmlFor="providerModelsList" className={currentLabelClasses}>
                模型列表
              </Label>
              <textarea
                id="providerModelsList"
                value={fallbackModelsText}
                onChange={(e) => setFallbackModelsText(e.target.value)}
                placeholder={'每行一个模型 ID（可选）'}
                className={
                  isDefault
                    ? 'min-h-24 w-full rounded-xl border border-border bg-white dark:bg-card px-3 py-2 text-[13px] font-mono outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 shadow-sm'
                    : 'min-h-24 w-full rounded-xl border border-border bg-muted px-3 py-2 text-[13px] font-mono outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground placeholder:text-foreground/40'
                }
              />
              <p className="text-[12px] text-muted-foreground">
                该供应商账户可用的全部模型，全部会出现在模型选择器中；与上方主模型 ID 合并去重
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowFallback(!showFallback)}
              className="flex items-center justify-between w-full text-[14px] font-bold text-foreground/80 hover:text-foreground transition-colors"
            >
              <span>备用提供商</span>
              <DownOutlined
                style={{ fontSize: 16 }}
                className={cn(
                  'transition-transform',
                  showFallback && 'rotate-180',
                )}
              />
            </button>
            {showFallback && (
              <div className="space-y-2 pt-1">
                <Label className={currentLabelClasses}>备用提供商</Label>
                {fallbackOptions.length === 0 ? (
                  <p className="text-[13px] text-muted-foreground">
                    无可用备用提供商
                  </p>
                ) : (
                  <div
                    className={cn(
                      'space-y-2 rounded-xl border border-border p-3 shadow-sm',
                      isDefault ? 'bg-white dark:bg-card' : 'bg-muted',
                    )}
                  >
                    {fallbackOptions.map((candidate) => (
                      <label
                        key={candidate.account.id}
                        className="flex items-center gap-3 text-[13px] cursor-pointer group/label"
                      >
                        <input
                          type="checkbox"
                          checked={fallbackProviderIds.includes(
                            candidate.account.id,
                          )}
                          onChange={() =>
                            toggleFallbackProvider(candidate.account.id)
                          }
                          className="rounded border-border text-blue-500 focus:ring-blue-500/50"
                        />
                        <span className="font-medium group-hover/label:text-blue-500 transition-colors">
                          {candidate.account.label}
                        </span>
                        <span className="text-[12px] text-muted-foreground">
                          {candidate.account.model ||
                            candidate.vendor?.name ||
                            candidate.account.vendorId}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <Label className={currentSectionLabelClasses}>API 密钥</Label>
                <p className="text-[12px] text-muted-foreground">
                  {hasConfiguredCredentials(account, status)
                    ? '密钥已配置'
                    : '密钥缺失'}
                </p>
              </div>
              {hasConfiguredCredentials(account, status) ? (
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-green-600 dark:text-green-500 bg-green-500/10 px-2 py-1 rounded-md">
                  <div className="w-1.5 h-1.5 rounded-full bg-current" />
                  已配置
                </div>
              ) : null}
            </div>
            {typeInfo?.apiKeyUrl && (
              <div className="flex justify-start">
                <a
                  href={typeInfo.apiKeyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[13px] text-blue-500 hover:text-blue-600 hover:underline flex items-center gap-1"
                  tabIndex={-1}
                >
                  获取 API 密钥 <ExportOutlined style={{ fontSize: 12 }} />
                </a>
              </div>
            )}
            <div className="space-y-1.5 pt-1">
              <Label className={currentLabelClasses}>替换密钥</Label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Input
                    type={showKey ? 'text' : 'password'}
                    placeholder={
                      typeInfo?.requiresApiKey
                        ? typeInfo?.placeholder
                        : typeInfo?.id === 'ollama'
                          ? '可选'
                          : '编辑密钥'
                    }
                    value={newKey}
                    onChange={(e) => setNewKey(e.target.value)}
                    className={cn(currentInputClasses, 'pr-10')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey(!showKey)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showKey ? (
                      <EyeInvisibleOutlined style={{ fontSize: 16 }} />
                    ) : (
                      <EyeOutlined style={{ fontSize: 16 }} />
                    )}
                  </button>
                </div>
                <Button
                  variant="outline"
                  onClick={handleTestProvider}
                  className={cn(
                    'rounded-xl px-4 border-border text-[12px] font-medium',
                    isDefault
                      ? 'h-[40px] bg-white dark:bg-card hover:bg-muted'
                      : 'h-[44px] bg-muted hover:bg-muted shadow-sm',
                  )}
                  disabled={validating || saving || Boolean(showModelIdField && !modelId.trim())}
                >
                  {validating ? (
                    <LoadingOutlined
                      style={{ fontSize: 16 }}
                      className="animate-spin"
                    />
                  ) : (
                    '测试'
                  )}
                </Button>
                <Button
                  variant="outline"
                  onClick={handleSaveEdits}
                  className={cn(
                    'rounded-xl px-4 border-border',
                    isDefault
                      ? 'h-[40px] bg-white dark:bg-card hover:bg-muted'
                      : 'h-[44px] bg-muted hover:bg-muted shadow-sm',
                  )}
                  disabled={
                    validating ||
                    saving ||
                    (!newKey.trim() &&
                      (baseUrl.trim() || undefined) ===
                        (account.baseUrl || undefined) &&
                      userAgent.trim() ===
                        getUserAgentHeader(account.headers).trim() &&
                      (modelId.trim() || undefined) ===
                        (account.model || undefined) &&
                      fallbackModelsEqual(
                        normalizeFallbackModels(fallbackModelsText.split('\n')),
                        account.fallbackModels,
                      ) &&
                      fallbackProviderIdsEqual(
                        fallbackProviderIds,
                        account.fallbackAccountIds,
                      ) &&
                      (!canToggleOAuthVisibility ||
                        hideOAuth === Boolean(account.metadata?.hideOAuth))) ||
                    Boolean(showModelIdField && !modelId.trim())
                  }
                >
                  {validating || saving ? (
                    <LoadingOutlined
                      style={{ fontSize: 16 }}
                      className="animate-spin"
                    />
                  ) : (
                    <CheckOutlined
                      style={{ fontSize: 16 }}
                      className="text-green-500"
                    />
                  )}
                </Button>
                <Button
                  variant="ghost"
                  onClick={onCancelEdit}
                  className={cn(
                    'p-0 rounded-xl',
                    isDefault
                      ? 'h-[40px] w-[40px] hover:bg-muted'
                      : 'h-[44px] w-[44px] bg-muted border border-border hover:bg-muted shadow-sm text-muted-foreground hover:text-foreground',
                  )}
                >
                  <CloseOutlined style={{ fontSize: 16 }} />
                </Button>
              </div>
              <p className="text-[12px] text-muted-foreground">
                输入新密钥以替换现有密钥
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface AddProviderDialogProps {
  existingVendorIds: Set<string>;
  vendors: ProviderVendorInfo[];
  disabled?: boolean;
  onClose: () => void;
  onAdd: (
    type: ProviderType,
    name: string,
    apiKey: string,
    options?: {
      baseUrl?: string;
      proxyUrl?: string;
      model?: string;
      fallbackModels?: string[];
      authMode?: ProviderAccount['authMode'];
      apiProtocol?: ProviderAccount['apiProtocol'];
      headers?: Record<string, string>;
      metadata?: ProviderAccount['metadata'];
    },
  ) => Promise<void>;
  onValidateKey: (
    type: string,
    apiKey: string,
    options?: {
      baseUrl?: string;
      apiProtocol?: ProviderAccount['apiProtocol'];
    },
  ) => Promise<{ valid: boolean; error?: string }>;
  /* OAuth 操作回调 */
  onOAuthAction: (data: {
    action: 'start' | 'cancel' | 'submit';
    provider?: string;
    accountId?: string;
    label?: string;
    code?: string;
  }) => Promise<unknown>;
  devModeUnlocked: boolean;
}

function AddProviderDialog({
  existingVendorIds,
  vendors,
  disabled,
  onClose,
  onAdd,
  onValidateKey,
  onOAuthAction,
  devModeUnlocked,
}: AddProviderDialogProps) {
  const { success, error } = useMessage();
  const [selectedType, setSelectedType] = useState<ProviderType | null>(null);
  const [name, setName] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  // info Provider 级 HTTP(S) 代理（专项 F）：空走 session 默认代理
  const [proxyUrl, setProxyUrl] = useState('');
  const [modelId, setModelId] = useState('');
  /* 多模型列表（每行一个模型 ID，复用 fallbackModels 存储） */
  const [modelsText, setModelsText] = useState('');
  const [apiProtocol, setApiProtocol] =
    useState<ProviderAccount['apiProtocol']>('openai-completions');
  const [showAdvancedConfig, setShowAdvancedConfig] = useState(false);
  const [userAgent, setUserAgent] = useState('');
  const [codePlanMode, setCodePlanMode] = useState<CodePlanMode>('apikey');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [hideOAuth, setHideOAuth] = useState(false);
  // info 多模态（视觉）开关：开启表示模型支持图片输入（默认关闭）
  const [enableVision, setEnableVision] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const [oauthFlowing, setOauthFlowing] = useState(false);
  const [oauthData, setOauthData] = useState<
    | {
        mode: 'device';
        verificationUri: string;
        userCode: string;
        expiresIn: number;
      }
    | {
        mode: 'manual';
        authorizationUrl: string;
        message?: string;
      }
    | null
  >(null);
  const [manualCodeInput, setManualCodeInput] = useState('');
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<'oauth' | 'apikey'>('apikey');

  const typeInfo = PROVIDER_TYPE_INFO.find((t) => t.id === selectedType);
  const providerDocsUrl = getProviderDocsUrl(typeInfo, 'zh');
  const showModelIdField = shouldShowProviderModelId(typeInfo, devModeUnlocked);
  const codePlanPreset =
    typeInfo?.codePlanPresetBaseUrl && typeInfo?.codePlanPresetModelId
      ? {
          baseUrl: typeInfo.codePlanPresetBaseUrl,
          modelId: typeInfo.codePlanPresetModelId,
        }
      : null;
  const effectiveDocsUrl =
    codePlanMode === 'codeplan' && typeInfo?.codePlanDocsUrl
      ? typeInfo.codePlanDocsUrl
      : providerDocsUrl;
  const isOAuth = typeInfo?.isOAuth ?? false;
  const supportsApiKey = typeInfo?.supportsApiKey ?? false;
  const vendorMap = new Map(vendors.map((vendor) => [vendor.id, vendor]));
  const selectedVendor = selectedType ? vendorMap.get(selectedType) : undefined;
  const showUserAgentInAddDialog =
    shouldShowUserAgentFieldForNewProvider(selectedType);
  const preferredOAuthMode = selectedVendor?.supportedAuthModes.includes(
    'oauth_browser',
  )
    ? 'oauth_browser'
    : selectedVendor?.supportedAuthModes.includes('oauth_device')
      ? 'oauth_device'
      : selectedType === 'google'
        ? 'oauth_browser'
        : null;
  const canToggleOAuthVisibility = Boolean(isOAuth && supportsApiKey);
  const useOAuthFlow = isOAuth && !hideOAuth && (!supportsApiKey || authMode === 'oauth');

  useEffect(() => {
    if (!selectedVendor || !isOAuth || !supportsApiKey || hideOAuth) {
      return;
    }
    setAuthMode(
      selectedVendor.defaultAuthMode === 'api_key' ? 'apikey' : 'oauth',
    );
  }, [hideOAuth, selectedVendor, isOAuth, supportsApiKey]);

  /* 仅在切换 provider 类型时自动检测 codePlan 模式，避免用户输入 modelId 时误重置 */
  useEffect(() => {
    if (!codePlanPreset) {
      setCodePlanMode('apikey');
      return;
    }
    setCodePlanMode(
      isCodePlanMode(
        baseUrl,
        modelId,
        typeInfo?.codePlanPresetBaseUrl,
        typeInfo?.codePlanPresetModelId,
      )
        ? 'codeplan'
        : 'apikey',
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedType]);

  const latestRef = React.useRef({ selectedType, typeInfo, onAdd, onClose });
  const pendingOAuthRef = React.useRef<{
    accountId: string;
    label: string;
  } | null>(null);
  useEffect(() => {
    latestRef.current = { selectedType, typeInfo, onAdd, onClose };
  });

  useEffect(() => {
    const handleCode = (data: unknown) => {
      const payload = data as Record<string, unknown>;
      if (payload?.mode === 'manual') {
        setOauthData({
          mode: 'manual',
          authorizationUrl: String(payload.authorizationUrl || ''),
          message:
            typeof payload.message === 'string' ? payload.message : undefined,
        });
      } else {
        setOauthData({
          mode: 'device',
          verificationUri: String(payload.verificationUri || ''),
          userCode: String(payload.userCode || ''),
          expiresIn: Number(payload.expiresIn || 300),
        });
      }
      setOauthError(null);
    };

    const handleSuccess = async (data: unknown) => {
      setOauthFlowing(false);
      setOauthData(null);
      setManualCodeInput('');
      setValidationError(null);

      const { onClose: close } = latestRef.current;
      const payload = (data as { accountId?: string } | undefined) || undefined;
      const accountId =
        payload?.accountId || pendingOAuthRef.current?.accountId;

      try {
        /* OAuth 成功后刷新快照 */
        const store = useProviderStore.getState();
        store.setLoading(true);
        /* 通过 API hooks 无法在非组件上下文中调用，使用 refreshSnapshot 需要特殊处理 */
        /* 直接使用 store setter 更新状态 */
        if (accountId) {
          store.setDefaultAccountId(accountId);
        }
      } catch (err) {
        console.error('Failed to refresh providers after OAuth:', err);
      }

      pendingOAuthRef.current = null;
      close();
      success('提供商已添加');
    };

    const handleError = (data: unknown) => {
      setOauthError((data as { message: string }).message);
      setOauthData(null);
      pendingOAuthRef.current = null;
    };

    const offCode = subscribeHostEvent('oauth:code', handleCode);
    const offSuccess = subscribeHostEvent('oauth:success', handleSuccess);
    const offError = subscribeHostEvent('oauth:error', handleError);

    return () => {
      offCode();
      offSuccess();
      offError();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTestProvider = useCallback(async () => {
    if (!selectedType) return;
    const key = apiKey.trim();
    if (!key) {
      setValidationError('请输入 API 密钥后再测试');
      return;
    }
    setTesting(true);
    setValidationError(null);
    try {
      const result = await onValidateKey(selectedType, key, {
        baseUrl: baseUrl.trim() || undefined,
        apiProtocol:
          selectedType === 'custom' || selectedType === 'ollama'
            ? apiProtocol
            : undefined,
      });
      if (result.valid) {
        success('验证通过');
        return;
      }
      setValidationError(result.error || '验证失败');
    } catch (err) {
      setValidationError(`验证失败: ${err}`);
    } finally {
      setTesting(false);
    }
  }, [
    apiKey,
    apiProtocol,
    baseUrl,
    onValidateKey,
    selectedType,
    success,
  ]);

  const handleStartOAuth = async () => {
    if (!selectedType) return;

    const hasMinimax =
      existingVendorIds.has('minimax-portal') ||
      existingVendorIds.has('minimax-portal-cn');
    if (
      (selectedType === 'minimax-portal' ||
        selectedType === 'minimax-portal-cn') &&
      hasMinimax
    ) {
      error('MiniMax 提供商已存在');
      return;
    }

    const hasZai =
      existingVendorIds.has('zai') || existingVendorIds.has('zai-global');
    if (isZaiProviderType(selectedType) && hasZai) {
      error('Z.AI 提供商已存在');
      return;
    }

    setOauthFlowing(true);
    setOauthData(null);
    setManualCodeInput('');
    setOauthError(null);

    try {
      const vendor = vendorMap.get(selectedType);
      const supportsMultipleAccounts =
        vendor?.supportsMultipleAccounts ?? selectedType === 'custom';
      const accountId = supportsMultipleAccounts
        ? `${selectedType}-${crypto.randomUUID()}`
        : selectedType;
      const label =
        name ||
        (typeInfo?.id === 'custom' ? '自定义' : typeInfo?.name) ||
        selectedType;
      pendingOAuthRef.current = { accountId, label };
      /* 启动 OAuth 授权 */
      await onOAuthAction({
        action: 'start',
        provider: selectedType,
        accountId,
        label,
      });
    } catch (e) {
      setOauthError(String(e));
      setOauthFlowing(false);
      pendingOAuthRef.current = null;
    }
  };

  const handleCancelOAuth = async () => {
    setOauthFlowing(false);
    setOauthData(null);
    setManualCodeInput('');
    setOauthError(null);
    pendingOAuthRef.current = null;
    /* 取消 OAuth 授权 */
    await onOAuthAction({
      action: 'cancel',
    });
  };

  const handleSubmitManualOAuthCode = async () => {
    const value = manualCodeInput.trim();
    if (!value) return;
    try {
      /* 提交手动 OAuth 授权码 */
      await onOAuthAction({
        action: 'submit',
        code: value,
      });
      setOauthError(null);
    } catch (error) {
      setOauthError(String(error));
    }
  };

  const availableTypes = PROVIDER_TYPE_INFO.filter((type) => {
    const hasMinimax =
      existingVendorIds.has('minimax-portal') ||
      existingVendorIds.has('minimax-portal-cn');
    if (
      (type.id === 'minimax-portal' || type.id === 'minimax-portal-cn') &&
      hasMinimax
    )
      return false;

    // info Z.AI CN/Global 都映射到 OpenClaw runtime key `zai`，UI 层互斥
    const hasZai =
      existingVendorIds.has('zai') || existingVendorIds.has('zai-global');
    if (isZaiProviderType(type.id) && hasZai) return false;

    const vendor = vendorMap.get(type.id);
    if (!vendor) {
      return !existingVendorIds.has(type.id) || type.id === 'custom';
    }
    return vendor.supportsMultipleAccounts || !existingVendorIds.has(type.id);
  });

  const handleAdd = async () => {
    if (!selectedType) return;

    const hasMinimax =
      existingVendorIds.has('minimax-portal') ||
      existingVendorIds.has('minimax-portal-cn');
    if (
      (selectedType === 'minimax-portal' ||
        selectedType === 'minimax-portal-cn') &&
      hasMinimax
    ) {
      error('MiniMax 提供商已存在');
      return;
    }

    const hasZai =
      existingVendorIds.has('zai') || existingVendorIds.has('zai-global');
    if (isZaiProviderType(selectedType) && hasZai) {
      error('Z.AI 提供商已存在');
      return;
    }

    setSaving(true);
    setValidationError(null);

    try {
      const requiresKey = Boolean(
        typeInfo?.requiresApiKey || (!useOAuthFlow && supportsApiKey),
      );
      if (requiresKey && !apiKey.trim()) {
        setValidationError('密钥无效');
        setSaving(false);
        return;
      }
      if (requiresKey && apiKey) {
        const result = await onValidateKey(selectedType, apiKey, {
          baseUrl: baseUrl.trim() || undefined,
          apiProtocol:
            selectedType === 'custom' || selectedType === 'ollama'
              ? apiProtocol
              : undefined,
        });
        if (!result.valid) {
          setValidationError(result.error || '密钥无效');
          setSaving(false);
          return;
        }
      }

      const requiresModel = showModelIdField;
      if (requiresModel && !modelId.trim()) {
        setValidationError('模型 ID 必填');
        setSaving(false);
        return;
      }

      await onAdd(
        selectedType,
        name ||
          (typeInfo?.id === 'custom' ? '自定义' : typeInfo?.name) ||
          selectedType,
        apiKey.trim(),
        {
          baseUrl: baseUrl.trim() || undefined,
          proxyUrl: proxyUrl.trim() || undefined,
          apiProtocol:
            selectedType === 'custom' || selectedType === 'ollama'
              ? apiProtocol
              : undefined,
          headers: userAgent.trim()
            ? { 'User-Agent': userAgent.trim() }
            : undefined,
          model: resolveProviderModelForSave(
            typeInfo,
            modelId,
            devModeUnlocked,
          ),
          /* 多模型列表：每行一个模型 ID，与主模型在运行时合并去重 */
          fallbackModels: normalizeFallbackModels(modelsText.split('\n')),
          authMode: useOAuthFlow
            ? preferredOAuthMode || 'oauth_device'
            : selectedType === 'ollama'
              ? 'local'
              : isOAuth && supportsApiKey && authMode === 'apikey'
                ? 'api_key'
                : vendorMap.get(selectedType)?.defaultAuthMode || 'api_key',
          metadata: {
            ...(canToggleOAuthVisibility ? { hideOAuth } : {}),
            enableVision,
          },
        },
      );
    } catch {
      // error already handled via toast in parent
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title="添加 AI 提供商"
      onCancel={onClose}
      width={672}
      footer={null}
      styles={{
        body: {
          display: 'flex',
          flexFlow: 'column nowrap',
          alignItems: 'stretch',
          maxHeight: 'calc(var(--ocw-h) * 0.7)',
          overflowY: 'auto',
          padding: '0 24px 24px',
        },
      }}
    >
      {!selectedType ? (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {availableTypes.map((type) => (
            <button
              key={type.id}
              onClick={() => {
                setSelectedType(type.id);
                setName(type.id === 'custom' ? '自定义' : type.name);
                setBaseUrl(type.defaultBaseUrl || '');
                setModelId(type.defaultModelId || '');
                setModelsText('');
                setUserAgent('');
                setHideOAuth(false);
                setShowAdvancedConfig(false);
                setCodePlanMode('apikey');
              }}
              className="p-4 rounded-2xl border border-border hover:bg-muted transition-colors text-center group"
            >
              <div className="h-12 w-12 mx-auto mb-3 flex items-center justify-center bg-muted rounded-xl shadow-sm border border-border group-hover:scale-105 transition-transform">
                {getProviderIconUrl(type.id) ? (
                  <img
                    src={getProviderIconUrl(type.id)}
                    alt={type.name}
                    className={cn(
                      'h-6 w-6',
                      shouldInvertInDark(type.id) && 'dark:invert',
                    )}
                  />
                ) : (
                  <span className="text-2xl">{type.icon}</span>
                )}
              </div>
              <p className="font-medium text-[13px]">
                {type.id === 'custom' ? '自定义' : type.name}
              </p>
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex items-center gap-3 p-4 rounded-2xl bg-white dark:bg-card border border-border shadow-sm">
            <div className="h-10 w-10 shrink-0 flex items-center justify-center bg-muted rounded-xl">
              {getProviderIconUrl(selectedType!) ? (
                <img
                  src={getProviderIconUrl(selectedType!)}
                  alt={typeInfo?.name}
                  className={cn(
                    'h-6 w-6',
                    shouldInvertInDark(selectedType!) && 'dark:invert',
                  )}
                />
              ) : (
                <span className="text-xl">{typeInfo?.icon}</span>
              )}
            </div>
            <div>
              <p className="font-semibold text-[15px]">
                {typeInfo?.id === 'custom' ? '自定义' : typeInfo?.name}
              </p>
              <button
                onClick={() => {
                  setSelectedType(null);
                  setValidationError(null);
                  setBaseUrl('');
                  setProxyUrl('');
                  setModelId('');
                  setModelsText('');
                  setUserAgent('');
                  setHideOAuth(false);
                  setShowAdvancedConfig(false);
                  setCodePlanMode('apikey');
                }}
                className="text-[13px] text-blue-500 hover:text-blue-600 font-medium"
              >
                更改
              </button>
              {effectiveDocsUrl && (
                <>
                  <span className="mx-2 text-foreground/20">|</span>
                  <a
                    href={effectiveDocsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[13px] text-blue-500 hover:text-blue-600 font-medium inline-flex items-center gap-1"
                  >
                    查看文档
                    <ExportOutlined style={{ fontSize: 12 }} />
                  </a>
                </>
              )}
            </div>
          </div>

          <div className="space-y-6 bg-transparent p-0">
            <div className="space-y-2.5">
              <Label htmlFor="name" className={labelClasses}>
                显示名称
              </Label>
              <Input
                id="name"
                placeholder={
                  typeInfo?.id === 'custom' ? '自定义' : typeInfo?.name
                }
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClasses}
              />
            </div>

            {canToggleOAuthVisibility && (
              <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted p-3 text-[13px]">
                <span className="space-y-0.5">
                  <span className="block font-bold text-foreground/80">隐藏 OAuth 入口</span>
                  <span className="block text-[12px] text-muted-foreground">
                    隐藏后仅保留 API 密钥配置方式
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={hideOAuth}
                  onChange={(event) => {
                    setHideOAuth(event.target.checked);
                    if (event.target.checked) {
                      setAuthMode('apikey');
                    }
                    setValidationError(null);
                  }}
                  className="rounded border-border text-blue-500 focus:ring-blue-500/50"
                />
              </label>
            )}
            <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted p-3 text-[13px]">
              <span className="space-y-0.5">
                <span className="block font-bold text-foreground/80">多模态（视觉）</span>
                <span className="block text-[12px] text-muted-foreground">
                  开启后附件图片将以 image_url 内联发给模型；关闭则仅传文件路径供工具读取
                </span>
              </span>
              <input
                type="checkbox"
                checked={enableVision}
                onChange={(event) => setEnableVision(event.target.checked)}
                className="rounded border-border text-blue-500 focus:ring-blue-500/50"
              />
            </label>

            {isOAuth && supportsApiKey && !hideOAuth && (
              <div className="flex rounded-xl border border-border overflow-hidden text-[13px] font-medium shadow-sm bg-muted p-1 gap-1">
                <button
                  onClick={() => setAuthMode('oauth')}
                  className={cn(
                    'flex-1 py-2 px-3 rounded-lg transition-colors',
                    authMode === 'oauth'
                      ? 'bg-muted text-foreground'
                      : 'text-muted-foreground hover:bg-muted',
                  )}
                >
                  登录授权
                </button>
                <button
                  onClick={() => setAuthMode('apikey')}
                  className={cn(
                    'flex-1 py-2 px-3 rounded-lg transition-colors',
                    authMode === 'apikey'
                      ? 'bg-muted text-foreground'
                      : 'text-muted-foreground hover:bg-muted',
                  )}
                >
                  API 密钥
                </button>
              </div>
            )}

            {(!isOAuth || hideOAuth || (supportsApiKey && authMode === 'apikey')) && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="apiKey" className={labelClasses}>
                    API 密钥
                  </Label>
                  {typeInfo?.apiKeyUrl && (
                    <a
                      href={typeInfo.apiKeyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[13px] text-blue-500 hover:text-blue-600 font-medium flex items-center gap-1"
                      tabIndex={-1}
                    >
                      获取 API 密钥 <ExportOutlined style={{ fontSize: 12 }} />
                    </a>
                  )}
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Input
                      id="apiKey"
                      type={showKey ? 'text' : 'password'}
                      placeholder={
                        typeInfo?.id === 'ollama' ? '可选' : typeInfo?.placeholder
                      }
                      value={apiKey}
                      onChange={(e) => {
                        setApiKey(e.target.value);
                        setValidationError(null);
                      }}
                      className={inputClasses}
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey(!showKey)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showKey ? (
                        <EyeInvisibleOutlined style={{ fontSize: 16 }} />
                      ) : (
                        <EyeOutlined style={{ fontSize: 16 }} />
                      )}
                    </button>
                  </div>
                  <Button
                    variant="outline"
                    onClick={handleTestProvider}
                    className="h-[44px] rounded-xl px-4 border-border bg-muted hover:bg-muted shadow-sm text-[12px] font-medium"
                    disabled={testing || saving || !apiKey.trim()}
                  >
                    {testing ? (
                      <LoadingOutlined
                        style={{ fontSize: 16 }}
                        className="animate-spin"
                      />
                    ) : (
                      '测试'
                    )}
                  </Button>
                </div>
                {validationError && (
                  <p className="text-[13px] text-red-500 font-medium">
                    {validationError}
                  </p>
                )}
                <p className="text-[12px] text-muted-foreground">
                  密钥将安全存储在系统钥匙串中
                </p>
              </div>
            )}

            {typeInfo?.showBaseUrl && (
              <div className="space-y-2.5">
                <Label htmlFor="baseUrl" className={labelClasses}>
                  基础 URL
                </Label>
                <Input
                  id="baseUrl"
                  placeholder={getProtocolBaseUrlPlaceholder(apiProtocol)}
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  className={inputClasses}
                />
              </div>
            )}

            {showModelIdField && (
              <div className="space-y-2.5">
                <Label htmlFor="modelId" className={labelClasses}>
                  模型 ID
                </Label>
                <Input
                  id="modelId"
                  placeholder={
                    typeInfo?.modelIdPlaceholder || 'provider/model-id'
                  }
                  value={modelId}
                  onChange={(e) => {
                    setModelId(e.target.value);
                    setValidationError(null);
                  }}
                  className={inputClasses}
                />
              </div>
            )}
            {/* 多模型配置区块：该供应商账户可配置多个模型，复用 fallbackModels 存储 */}
            <div className="space-y-2.5">
              <Label htmlFor="modelsList" className={labelClasses}>
                多模型配置
              </Label>
              <textarea
                id="modelsList"
                value={modelsText}
                onChange={(e) => setModelsText(e.target.value)}
                placeholder={'每行一个模型 ID（可选）\n示例:\nmodel-a\nmodel-b'}
                className="min-h-24 w-full rounded-xl border border-border bg-muted px-3 py-2 text-[13px] font-mono outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground placeholder:text-foreground/40"
              />
              <p className="text-[12px] text-muted-foreground">
                该供应商账户可用的全部模型，全部会出现在模型选择器中{showModelIdField ? '；与上方模型 ID 合并去重' : ''}
              </p>
            </div>
            {codePlanPreset && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <Label className={labelClasses}>coding plan预设</Label>
                  {typeInfo?.codePlanDocsUrl && (
                    <a
                      href={typeInfo.codePlanDocsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[13px] text-blue-500 hover:text-blue-600 font-medium inline-flex items-center gap-1"
                      tabIndex={-1}
                    >
                      查看文档
                      <ExportOutlined style={{ fontSize: 12 }} />
                    </a>
                  )}
                </div>
                <div className="flex gap-2 text-[13px]">
                  <button
                    type="button"
                    onClick={() => {
                      setCodePlanMode('apikey');
                      setBaseUrl(typeInfo?.defaultBaseUrl || '');
                      if (modelId.trim() === codePlanPreset.modelId) {
                        setModelId(typeInfo?.defaultModelId || '');
                      }
                      setValidationError(null);
                    }}
                    className={cn(
                      'flex-1 py-1.5 px-3 rounded-lg border transition-colors',
                      codePlanMode === 'apikey'
                        ? 'bg-muted border-border shadow-sm font-medium'
                        : 'border-transparent bg-muted text-muted-foreground hover:bg-muted',
                    )}
                  >
                    API 密钥
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCodePlanMode('codeplan');
                      setBaseUrl(codePlanPreset.baseUrl);
                      if (
                        !modelId.trim() ||
                        modelId.trim() === typeInfo?.defaultModelId
                      ) {
                        setModelId(codePlanPreset.modelId);
                      }
                      setValidationError(null);
                    }}
                    className={cn(
                      'flex-1 py-1.5 px-3 rounded-lg border transition-colors',
                      codePlanMode === 'codeplan'
                        ? 'bg-muted border-border shadow-sm font-medium'
                        : 'border-transparent bg-muted text-muted-foreground hover:bg-muted',
                    )}
                  >
                    coding plan模式
                  </button>
                </div>
                {codePlanMode === 'codeplan' && (
                  <p className="text-[12px] text-muted-foreground">
                    使用预设的 coding plan 配置（{codePlanPreset.baseUrl} / {codePlanPreset.modelId}）
                  </p>
                )}
              </div>
            )}
            {selectedType === 'custom' && (
              <div className="space-y-2.5">
                <Label className={labelClasses}>协议</Label>
                <div className="flex gap-2 text-[13px]">
                  <button
                    type="button"
                    onClick={() => setApiProtocol('openai-completions')}
                    className={cn(
                      'flex-1 py-1.5 px-3 rounded-lg border transition-colors',
                      apiProtocol === 'openai-completions'
                        ? 'bg-muted border-border shadow-sm font-medium'
                        : 'border-transparent bg-muted text-muted-foreground hover:bg-muted',
                    )}
                  >
                    OpenAI Completions
                  </button>
                  <button
                    type="button"
                    onClick={() => setApiProtocol('openai-responses')}
                    className={cn(
                      'flex-1 py-1.5 px-3 rounded-lg border transition-colors',
                      apiProtocol === 'openai-responses'
                        ? 'bg-muted border-border shadow-sm font-medium'
                        : 'border-transparent bg-muted text-muted-foreground hover:bg-muted',
                    )}
                  >
                    OpenAI Responses
                  </button>
                  <button
                    type="button"
                    onClick={() => setApiProtocol('anthropic-messages')}
                    className={cn(
                      'flex-1 py-1.5 px-3 rounded-lg border transition-colors',
                      apiProtocol === 'anthropic-messages'
                        ? 'bg-muted border-border shadow-sm font-medium'
                        : 'border-transparent bg-muted text-muted-foreground hover:bg-muted',
                    )}
                  >
                    Anthropic
                  </button>
                </div>
              </div>
            )}
            {/* 高级配置：HTTP 代理始终提供，User-Agent 按厂商能力显示 */}
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setShowAdvancedConfig((value) => !value)}
                className="flex items-center justify-between w-full text-[14px] font-bold text-foreground/80 hover:text-foreground transition-colors"
              >
                <span>高级配置</span>
                <DownOutlined
                  style={{ fontSize: 16 }}
                  className={cn(
                    'transition-transform',
                    showAdvancedConfig && 'rotate-180',
                  )}
                />
              </button>
              {showAdvancedConfig && (
                <div className="space-y-2.5 pt-1">
                  {showUserAgentInAddDialog && (
                    <div className="space-y-1.5">
                      <Label htmlFor="userAgent" className={labelClasses}>
                        User-Agent
                      </Label>
                      <Input
                        id="userAgent"
                        placeholder="自定义 User-Agent 头"
                        value={userAgent}
                        onChange={(e) => setUserAgent(e.target.value)}
                        className={inputClasses}
                      />
                    </div>
                  )}
                  {/* Provider 级 HTTP 代理（专项 F）：留空走系统默认代理策略 */}
                  <div className="space-y-1.5">
                    <Label htmlFor="proxyUrl" className={labelClasses}>
                      HTTP 代理
                    </Label>
                    <Input
                      id="proxyUrl"
                      placeholder="http://127.0.0.1:7890（留空走系统代理）"
                      value={proxyUrl}
                      onChange={(e) => setProxyUrl(e.target.value)}
                      className={inputClasses}
                    />
                    <p className="text-[12px] text-muted-foreground">
                      仅对该提供商生效，支持 http/https/socks5
                    </p>
                  </div>
                </div>
              )}
            </div>
            {useOAuthFlow && (
              <div className="space-y-4 pt-2">
                <div className="rounded-xl bg-blue-500/10 border border-blue-500/20 p-5 text-center">
                  <p className="text-[13px] font-medium text-blue-600 dark:text-blue-400 mb-4 block">
                    点击下方按钮开始授权登录
                  </p>
                  <Button
                    onClick={handleStartOAuth}
                    disabled={oauthFlowing}
                    className="w-full rounded-full h-[42px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm"
                  >
                    {oauthFlowing ? (
                      <>
                        <LoadingOutlined
                          style={{ fontSize: 16 }}
                          className="mr-2 animate-spin"
                        />
                        等待授权...
                      </>
                    ) : (
                      '开始授权'
                    )}
                  </Button>
                </div>

                {oauthFlowing && (
                  <div className="mt-4 p-5 border border-border rounded-2xl bg-white dark:bg-card shadow-sm relative overflow-hidden">
                    <div className="absolute inset-0 bg-blue-500/5 animate-pulse" />

                    <div className="relative z-10 flex flex-col items-center justify-center text-center space-y-5">
                      {oauthError ? (
                        <div className="text-red-500 space-y-3">
                          <CloseCircleOutlined
                            style={{ fontSize: 40 }}
                            className="mx-auto"
                          />
                          <p className="font-semibold text-[15px]">授权失败</p>
                          <p className="text-[13px] opacity-80">{oauthError}</p>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={handleCancelOAuth}
                            className="mt-2 rounded-full px-6 h-9"
                          >
                            重试
                          </Button>
                        </div>
                      ) : !oauthData ? (
                        <div className="space-y-4 py-6">
                          <LoadingOutlined
                            style={{ fontSize: 40 }}
                            className="animate-spin text-blue-500 mx-auto"
                          />
                          <p className="text-[13px] font-medium text-muted-foreground animate-pulse">
                            正在请求授权码...
                          </p>
                        </div>
                      ) : oauthData.mode === 'manual' ? (
                        <div className="space-y-4 w-full">
                          <div className="space-y-2">
                            <h3 className="font-semibold text-[16px] text-foreground">
                              完成登录
                            </h3>
                            <p className="text-[13px] text-muted-foreground text-left bg-muted p-4 rounded-xl">
                              {oauthData.message ||
                                '打开授权页面，完成登录后粘贴回调 URL 或代码。'}
                            </p>
                          </div>

                          <Button
                            variant="secondary"
                            className="w-full rounded-full h-[42px] font-semibold"
                            onClick={() =>
                              invokeIpc(
                                'shell:openExternal',
                                oauthData.authorizationUrl,
                              )
                            }
                          >
                            <ExportOutlined
                              style={{ fontSize: 16 }}
                              className="mr-2"
                            />
                            打开授权页面
                          </Button>

                          <Input
                            placeholder="粘贴回调 URL 或代码"
                            value={manualCodeInput}
                            onChange={(e) => setManualCodeInput(e.target.value)}
                            className={inputClasses}
                          />

                          <Button
                            className="w-full rounded-full h-[42px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground"
                            onClick={handleSubmitManualOAuthCode}
                            disabled={!manualCodeInput.trim()}
                          >
                            提交代码
                          </Button>

                          <Button
                            variant="ghost"
                            className="w-full rounded-full h-[42px] font-semibold text-muted-foreground"
                            onClick={handleCancelOAuth}
                          >
                            取消
                          </Button>
                        </div>
                      ) : (
                        <div className="space-y-5 w-full">
                          <div className="space-y-2">
                            <h3 className="font-semibold text-[16px] text-foreground">
                              批准登录
                            </h3>
                            <div className="text-[13px] text-muted-foreground text-left mt-2 space-y-1.5 bg-muted p-4 rounded-xl">
                              <p>1. 点击下方按钮打开授权页面</p>
                              <p>2. 输入上方显示的验证码</p>
                              <p>3. 完成授权后自动返回</p>
                            </div>
                          </div>

                          <div className="flex items-center justify-center gap-3 p-4 bg-muted border border-border rounded-xl shadow-inner">
                            <code className="text-3xl font-mono tracking-[0.2em] font-bold text-foreground">
                              {oauthData.userCode}
                            </code>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-10 w-10 rounded-full hover:bg-muted"
                              onClick={() => {
                                navigator.clipboard.writeText(
                                  oauthData.userCode,
                                );
                                success('验证码已复制');
                              }}
                            >
                              <CopyOutlined style={{ fontSize: 20 }} />
                            </Button>
                          </div>

                          <Button
                            variant="secondary"
                            className="w-full rounded-full h-[42px] font-semibold"
                            onClick={() =>
                              invokeIpc(
                                'shell:openExternal',
                                oauthData.verificationUri,
                              )
                            }
                          >
                            <ExportOutlined
                              style={{ fontSize: 16 }}
                              className="mr-2"
                            />
                            打开授权页面
                          </Button>

                          <div className="flex items-center justify-center gap-2 text-[13px] font-medium text-muted-foreground pt-2">
                            <LoadingOutlined
                              style={{ fontSize: 16 }}
                              className="animate-spin text-blue-500"
                            />
                            <span>等待授权...</span>
                          </div>

                          <Button
                            variant="ghost"
                            className="w-full rounded-full h-[42px] font-semibold text-muted-foreground"
                            onClick={handleCancelOAuth}
                          >
                            取消
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <Separator className="bg-muted" />

          <div className="flex justify-end gap-3">
            <Button
              onClick={handleAdd}
              className={cn(
                'rounded-full px-8 h-[42px] text-[13px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm',
                useOAuthFlow && 'hidden',
              )}
              disabled={
                !selectedType ||
                saving ||
                disabled ||
                testing ||
                (showModelIdField && modelId.trim().length === 0) ||
                (Boolean(typeInfo?.requiresApiKey || (!useOAuthFlow && supportsApiKey)) &&
                  !apiKey.trim())
              }
            >
              {saving ? (
                <LoadingOutlined
                  style={{ fontSize: 16 }}
                  className="animate-spin mr-2"
                />
              ) : null}
              添加
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/* 模型能力标签组件 */
function ModelCapabilityBadges({
  capabilities,
}: {
  capabilities: {
    contextWindow?: number;
    reasoning?: boolean;
    input?: Array<'text' | 'image' | 'document'>;
  };
}) {
  const badges: Array<{ label: string; color: string }> = [];

  if (capabilities.contextWindow) {
    const ctx = capabilities.contextWindow;
    const label =
      ctx >= 1_000_000
        ? `${(ctx / 1_000_000).toFixed(ctx % 1_000_000 === 0 ? 0 : 1)}M`
        : `${(ctx / 1_000).toFixed(ctx % 1_000 === 0 ? 0 : 1)}K`;
    badges.push({
      label: `${label} 上下文`,
      color: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    });
  }

  if (capabilities.reasoning) {
    badges.push({
      label: '推理',
      color: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
    });
  }

  if (capabilities.input?.includes('image')) {
    badges.push({
      label: '图像',
      color: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    });
  }

  if (capabilities.input?.includes('document')) {
    badges.push({
      label: '文档',
      color: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    });
  }

  if (badges.length === 0) return null;

  return (
    <span className="flex items-center gap-1 ml-1">
      {badges.map((badge) => (
        <span
          key={badge.label}
          className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium leading-none ${badge.color}`}
        >
          {badge.label}
        </span>
      ))}
    </span>
  );
}
