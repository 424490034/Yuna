/**
 * Provider 编辑抽屉
 * 点击提供商卡片“编辑”后打开，收纳原内联编辑表单的全部字段
 */
import { useCallback, useEffect, useState } from 'react';
import {
  EyeOutlined,
  EyeInvisibleOutlined,
  CheckOutlined,
  CloseOutlined,
  LoadingOutlined,
  ExportOutlined,
  DownOutlined,
} from '@ant-design/icons';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Drawer } from '../../../../components/Drawer';
import type {
  ProviderAccount,
  ProviderConfig,
} from '../../stores/providers';
import {
  PROVIDER_TYPE_INFO,
  getProviderDocsUrl,
  resolveProviderApiKeyForSave,
  shouldShowProviderModelId,
} from '../../lib/providers';
import type { ProviderListItem } from '../../lib/provider-accounts';
import { hasConfiguredCredentials } from '../../lib/provider-accounts';
import { cn } from '../../lib/utils';
import { useMessage } from '../../../../hooks/useMessage';
import {
  fallbackModelsEqual,
  fallbackProviderIdsEqual,
  getProtocolBaseUrlPlaceholder,
  getUserAgentHeader,
  isCodePlanMode,
  mergeHeadersWithUserAgent,
  normalizeFallbackModels,
  normalizeFallbackProviderIds,
  shouldShowUserAgentField,
  type CodePlanMode,
  type CodePlanPreset,
} from './provider-edit-utils';

/* 验证回调入参 */
type ValidateOptions = {
  baseUrl?: string;
  apiProtocol?: ProviderAccount['apiProtocol'];
};

/* 保存回调载荷 */
type SaveEditsPayload = {
  newApiKey?: string;
  updates?: Partial<ProviderConfig>;
};

/* 抽屉属性 */
export interface ProviderEditDrawerProps {
  /* 是否打开 */
  open: boolean;
  /* 编辑目标（open 时必须存在） */
  item: ProviderListItem | null;
  /* 全部提供商（备用提供商候选） */
  allProviders: ProviderListItem[];
  /* 是否为默认提供商（样式分支） */
  isDefault: boolean;
  onClose: () => void;
  onSaveEdits: (payload: SaveEditsPayload) => Promise<void>;
  onValidateKey: (
    key: string,
    options?: ValidateOptions,
  ) => Promise<{ valid: boolean; error?: string }>;
  /* 开发模式解锁态（控制模型 ID 字段显隐） */
  devModeUnlocked: boolean;
}

/* Provider 编辑抽屉 */
export function ProviderEditDrawer({
  open,
  item,
  allProviders,
  isDefault,
  onClose,
  onSaveEdits,
  onValidateKey,
  devModeUnlocked,
}: ProviderEditDrawerProps) {
  const { success, error } = useMessage();
  const [newKey, setNewKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  /* Provider 级 HTTP(S) 代理：空走 session 默认代理 */
  const [proxyUrl, setProxyUrl] = useState('');
  const [apiProtocol, setApiProtocol] = useState<
    ProviderAccount['apiProtocol']
  >('openai-completions');
  const [userAgent, setUserAgent] = useState('');
  const [modelId, setModelId] = useState('');
  /* 多模型列表（每行一个模型 ID） */
  const [fallbackModelsText, setFallbackModelsText] = useState('');
  const [fallbackProviderIds, setFallbackProviderIds] = useState<string[]>([]);
  const [showKey, setShowKey] = useState(false);
  const [showFallback, setShowFallback] = useState(false);
  const [hideOAuth, setHideOAuth] = useState(false);
  /* 多模态（视觉）开关 */
  const [enableVision, setEnableVision] = useState(false);
  const [validating, setValidating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [codePlanMode, setCodePlanMode] = useState<CodePlanMode>('apikey');

  const account = item?.account;
  const status = item?.status;
  const typeInfo = PROVIDER_TYPE_INFO.find((t) => t.id === account?.vendorId);
  const showModelIdField = shouldShowProviderModelId(typeInfo, devModeUnlocked);
  const codePlanPreset: CodePlanPreset | null =
    typeInfo?.codePlanPresetBaseUrl && typeInfo?.codePlanPresetModelId
      ? {
          baseUrl: typeInfo.codePlanPresetBaseUrl,
          modelId: typeInfo.codePlanPresetModelId,
        }
      : null;
  const providerDocsUrl = getProviderDocsUrl(typeInfo, 'zh');
  const effectiveDocsUrl =
    codePlanMode === 'codeplan' && typeInfo?.codePlanDocsUrl
      ? typeInfo.codePlanDocsUrl
      : providerDocsUrl;
  const canEditModelConfig = Boolean(typeInfo?.showBaseUrl || showModelIdField);
  const showUserAgentField = account
    ? shouldShowUserAgentField(account)
    : false;
  const canToggleOAuthVisibility = Boolean(
    typeInfo?.isOAuth && typeInfo?.supportsApiKey,
  );
  const fallbackOptions = allProviders.filter(
    (candidate) => candidate.account.id !== account?.id,
  );

  /* 打开时以当前账户初始化表单 */
  useEffect(() => {
    if (open && account) {
      setNewKey('');
      setShowKey(false);
      setShowFallback(false);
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
      setEnableVision(Boolean(account.metadata?.enableVision));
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
    open,
    account?.baseUrl,
    account?.proxyUrl,
    account?.headers,
    account?.fallbackModels,
    account?.fallbackAccountIds,
    account?.metadata,
    account?.model,
    account?.apiProtocol,
    account?.vendorId,
    account,
    typeInfo?.codePlanPresetBaseUrl,
    typeInfo?.codePlanPresetModelId,
  ]);

  /* 切换备用提供商勾选 */
  const toggleFallbackProvider = useCallback((providerId: string) => {
    setFallbackProviderIds((current) =>
      current.includes(providerId)
        ? current.filter((id) => id !== providerId)
        : [...current, providerId],
    );
  }, []);

  /* 测试当前密钥/端点连通性 */
  const handleTestProvider = useCallback(async () => {
    if (!account) return;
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
  }, [account, apiProtocol, baseUrl, error, newKey, onValidateKey, success]);

  /* 保存编辑：有新密钥先验证，再对比字段生成增量更新 */
  const handleSaveEdits = async () => {
    if (!account) return;
    setSaving(true);
    try {
      const payload: SaveEditsPayload = {};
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
        (canToggleOAuthVisibility &&
          hideOAuth !== Boolean(account.metadata?.hideOAuth)) ||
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

      /* Ollama 无密钥也可保存：写入占位密钥保持存储形状一致 */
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
        onClose();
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

  if (!open || !account) return null;

  /* 表单输入框样式 */
  const currentInputClasses = isDefault
    ? 'h-[40px] rounded-xl font-mono text-[13px] bg-white dark:bg-card border-border focus-visible:ring-2 focus-visible:ring-blue-500/50 shadow-sm'
    : 'h-[44px] rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground placeholder:text-foreground/40';
  /* 标签样式 */
  const currentLabelClasses = isDefault
    ? 'text-[13px] text-muted-foreground'
    : 'text-[14px] text-foreground/80 font-bold';
  /* 分区标题样式 */
  const currentSectionLabelClasses = isDefault
    ? 'text-[14px] font-bold text-foreground/80'
    : 'text-[14px] text-foreground/80 font-bold';

  return (
    <Drawer open={open} title={`编辑 ${account.label}`} onClose={onClose} width={640}>
      <div className="space-y-6 p-1">
        {effectiveDocsUrl && (
          <div className="flex justify-end">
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
                    使用预设的 coding plan 配置（{codePlanPreset.baseUrl} /{' '}
                    {codePlanPreset.modelId}）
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
              <span className="block font-bold text-foreground/80">
                隐藏 OAuth 入口
              </span>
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
            <span className="block font-bold text-foreground/80">
              多模态（视觉）
            </span>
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
        {/* Provider 级 HTTP 代理：所有 AI 请求走该代理，留空走系统默认代理策略 */}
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
              该供应商账户可用的全部模型，全部会出现在模型选择器中；与主模型 ID
              合并去重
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
                <div className="space-y-2 rounded-xl border border-border p-3 shadow-sm bg-muted">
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
            </div>
            <p className="text-[12px] text-muted-foreground">
              输入新密钥以替换现有密钥
            </p>
          </div>
          {/* 底部操作：测试 + 保存 + 取消 */}
          <div className="flex gap-2 pt-2">
            <Button
              variant="outline"
              onClick={handleTestProvider}
              className={cn(
                'flex-1 rounded-xl px-4 border-border text-[12px] font-medium',
                isDefault
                  ? 'h-[40px] bg-white dark:bg-card hover:bg-muted'
                  : 'h-[44px] bg-muted hover:bg-muted shadow-sm',
              )}
              disabled={
                validating || saving || Boolean(showModelIdField && !modelId.trim())
              }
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
              onClick={handleSaveEdits}
              className={cn(
                'flex-1 rounded-xl px-4 border-border',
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
                    hideOAuth === Boolean(account.metadata?.hideOAuth)))
              }
            >
              {validating || saving ? (
                <LoadingOutlined
                  style={{ fontSize: 16 }}
                  className="animate-spin"
                />
              ) : (
                <CheckOutlined style={{ fontSize: 16 }} className="text-green-500" />
              )}
              保存
            </Button>
            <Button
              variant="ghost"
              onClick={onClose}
              className={cn(
                'rounded-xl px-4',
                isDefault
                  ? 'h-[40px] hover:bg-muted'
                  : 'h-[44px] bg-muted border border-border hover:bg-muted shadow-sm text-muted-foreground hover:text-foreground',
              )}
            >
              <CloseOutlined style={{ fontSize: 16 }} />
              取消
            </Button>
          </div>
        </div>
      </div>
    </Drawer>
  );
}
