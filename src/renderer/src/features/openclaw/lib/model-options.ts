import type {
  ProviderAccount,
  ProviderVendorInfo,
  ProviderWithKeyInfo,
} from './providers';

/** 运行时 Provider 选项（用于模型选择器下拉） */
export interface RuntimeProviderOption {
  runtimeProviderKey: string;
  accountId: string;
  label: string;
  modelIdPlaceholder?: string;
  configuredModelId?: string;
  // info 从 openclaw.json 同步的自定义模型列表（供模型选择器展开）
  customModels?: string[];
  // info 该提供商可选的全部模型 id（主 + 备用 + custom，去重后供 Agent 弹框下拉/联想选择）
  modelOptions?: string[];
}

/** 已配置模型选项（用于 composer 模型切换器） */
export interface ConfiguredModelOption {
  modelRef: string;
  label: string;
  runtimeProviderKey: string;
  accountId: string;
}

/**
 * 根据账户的认证方式和 vendorId 解析对应的运行时 Provider 键
 * @param account - Provider 账户信息
 * @returns 运行时 Provider 键，用于 Gateway 的 modelRef 前缀
 */
export function resolveRuntimeProviderKey(account: ProviderAccount): string {
  if (account.authMode === 'oauth_browser') {
    if (account.vendorId === 'google') return 'google-gemini-cli';
    if (account.vendorId === 'openai') return 'openai';
  }

  if (account.vendorId === 'custom' || account.vendorId === 'ollama') {
    // info 如果 account.id 已是 vendorId-xxxxxxxx 格式则直接返回，保证多账户 ID 稳定
    const prefix = `${account.vendorId}-`;
    if (account.id.startsWith(prefix)) {
      const tail = account.id.slice(prefix.length);
      if (tail.length === 8 && !tail.includes('-')) {
        return account.id;
      }
    }

    const suffix = account.id.replace(/-/g, '').slice(0, 8);
    return `${account.vendorId}-${suffix}`;
  }

  if (account.vendorId === 'minimax-portal-cn') {
    return 'minimax-portal';
  }

  return account.vendorId;
}

/**
 * 将 modelRef 字符串拆分为 providerKey 和 modelId
 * @param modelRef - 格式为 "providerKey/modelId" 的字符串
 * @returns 拆分后的 providerKey 和 modelId，格式无效时返回 null
 */
export function splitModelRef(
  modelRef: string | null | undefined,
): { providerKey: string; modelId: string } | null {
  const value = (modelRef || '').trim();
  if (!value) return null;
  const separatorIndex = value.indexOf('/');
  if (separatorIndex <= 0 || separatorIndex >= value.length - 1) return null;
  return {
    providerKey: value.slice(0, separatorIndex),
    modelId: value.slice(separatorIndex + 1),
  };
}

/**
 * 去除 modelId 的 runtime provider 前缀（如 "zai/glm-5.2" → "glm-5.2"）
 * 对齐 ClawX v0.5.0 同名 helper，便于后续 model-options 同步保持一致行为
 * @param modelId - 原始 modelId（可能携带 provider 前缀）
 * @param runtimeProviderKey - 运行时 provider key（用于判断前缀）
 * @returns 去除前缀后的 modelId
 */
export function normalizeModelIdForRuntimeProvider(
  modelId: string | null | undefined,
  runtimeProviderKey: string,
): string {
  const value = (modelId || '').trim();
  const prefix = `${runtimeProviderKey}/`;
  return value.startsWith(prefix) ? value.slice(prefix.length) : value;
}

/**
 * 收集单个账户在指定 runtime provider 下的全部可选模型 id
 * 按 主 → 备用 → custom 顺序合并去重，返回裸模型 id（不含 provider 前缀）
 */
function collectProviderModelIds(
  account: ProviderAccount,
  runtimeProviderKey: string,
): string[] {
  const selectedModelId = normalizeModelIdForRuntimeProvider(
    account.model,
    runtimeProviderKey,
  );
  // 备用模型：所有供应商开放，跳过明确归属其他 provider 的模型引用
  const fallbackIds = (account.fallbackModels ?? [])
    .filter((modelId) => {
      const value = modelId.trim();
      if (value.includes('/') && !value.startsWith(`${runtimeProviderKey}/`))
        return false;
      return true;
    })
    .map((modelId) =>
      normalizeModelIdForRuntimeProvider(modelId, runtimeProviderKey),
    )
    .filter(Boolean);
  // custom/ollama 保留历史 customModels 展开行为
  const customIds =
    account.vendorId === 'custom' || account.vendorId === 'ollama'
      ? (account.metadata?.customModels ?? [])
          .map((modelId) =>
            normalizeModelIdForRuntimeProvider(modelId, runtimeProviderKey),
          )
          .filter(Boolean)
      : [];
  // 按 主 → 备用 → custom 顺序合并并去重
  const seen = new Set<string>();
  return [selectedModelId, ...fallbackIds, ...customIds].filter((modelId) => {
    if (!modelId || seen.has(modelId)) return false;
    seen.add(modelId);
    return true;
  });
}

/**
 * 检查 Provider 账户是否已配置有效凭证
 * @param account - Provider 账户信息
 * @param statusById - 账户 ID 到凭证状态的映射
 * @returns 是否已配置凭证（oauth/local 模式视为已配置）
 */
function hasConfiguredProviderCredentials(
  account: ProviderAccount,
  statusById: Map<string, ProviderWithKeyInfo>,
): boolean {
  if (
    account.authMode === 'oauth_device' ||
    account.authMode === 'oauth_browser' ||
    account.authMode === 'local'
  ) {
    return true;
  }
  return statusById.get(account.id)?.hasKey ?? false;
}

/**
 * 根据已启用的账户列表构建运行时 Provider 选项
 * @param providerAccounts - 全部 Provider 账户列表
 * @param providerStatuses - Provider 凭证状态列表
 * @param providerVendors - Provider 厂商元数据列表
 * @param providerDefaultAccountId - 默认账户 ID（排在最前）
 * @returns 去重后的运行时 Provider 选项列表
 */
export function buildRuntimeProviderOptions(
  providerAccounts: ProviderAccount[],
  providerStatuses: ProviderWithKeyInfo[],
  providerVendors: ProviderVendorInfo[],
  providerDefaultAccountId: string | null,
): RuntimeProviderOption[] {
  const safeAccounts = Array.isArray(providerAccounts) ? providerAccounts : [];
  const safeStatuses = Array.isArray(providerStatuses) ? providerStatuses : [];
  const safeVendors = Array.isArray(providerVendors) ? providerVendors : [];
  const vendorMap = new Map<string, ProviderVendorInfo>(
    safeVendors.map((vendor) => [vendor.id, vendor]),
  );
  const statusById = new Map<string, ProviderWithKeyInfo>(
    safeStatuses.map((status) => [status.id, status]),
  );
  const entries = safeAccounts
    .filter((account) => {
      // info 账户需有 model 或 customModels 才会在选择器中展示
      const hasModel =
        Boolean(account.model?.trim()) ||
        Boolean(
          account.metadata?.customModels?.some((modelId) => modelId.trim()),
        );
      return (
        account.enabled &&
        hasModel &&
        hasConfiguredProviderCredentials(account, statusById)
      );
    })
    .sort((left, right) => {
      if (left.id === providerDefaultAccountId) return -1;
      if (right.id === providerDefaultAccountId) return 1;
      return right.updatedAt.localeCompare(left.updatedAt);
    });

  const deduped = new Map<string, RuntimeProviderOption>();
  for (const account of entries) {
    const runtimeProviderKey = resolveRuntimeProviderKey(account);
    if (!runtimeProviderKey || deduped.has(runtimeProviderKey)) continue;
    const vendor = vendorMap.get(account.vendorId);
    const label = `${account.label} (${vendor?.name || account.vendorId})`;
    // info OAuth 浏览器模式仅返回选中模型（对齐 ClawX v0.5.0 buildConfiguredModelOptions）
    if (account.authMode === 'oauth_browser') {
      const oauthModelId = normalizeModelIdForRuntimeProvider(
        account.model,
        runtimeProviderKey,
      );
      if (oauthModelId) {
        deduped.set(runtimeProviderKey, {
          runtimeProviderKey,
          accountId: account.id,
          label,
          modelIdPlaceholder: vendor?.modelIdPlaceholder,
          configuredModelId: oauthModelId,
          customModels: account.metadata?.customModels,
          modelOptions: collectProviderModelIds(account, runtimeProviderKey),
        });
      }
      continue;
    }
    // info 优先使用 account.model，为空时回退到 customModels 的第一个
    const configuredModelId = account.model
      ? normalizeModelIdForRuntimeProvider(account.model, runtimeProviderKey)
      : account.metadata?.customModels?.[0];

    deduped.set(runtimeProviderKey, {
      runtimeProviderKey,
      accountId: account.id,
      label,
      modelIdPlaceholder: vendor?.modelIdPlaceholder,
      configuredModelId,
      customModels: account.metadata?.customModels,
      modelOptions: collectProviderModelIds(account, runtimeProviderKey),
    });
  }

  return [...deduped.values()];
}

/**
 * 格式化 modelRef 的显示标签（仅返回 modelId 部分）
 * 对齐 ClawX v0.5.3 `formatModelRefLabel`
 */
export function formatModelRefLabel(
  modelRef: string | null | undefined,
): string {
  const parsed = splitModelRef(modelRef);
  return parsed?.modelId || (modelRef || '').trim() || '模型';
}

/**
 * 格式化 Provider 显示名称
 * 内置供应商返回厂商名，custom/ollama 返回账户名（用于区分同模型 ID 的归属）
 */
export function formatProviderDisplayName(
  account: ProviderAccount,
  vendorMap: Map<string, ProviderVendorInfo>,
): string {
  if (account.vendorId === 'custom' || account.vendorId === 'ollama') {
    return account.label.trim() || account.vendorId;
  }
  const vendor = vendorMap.get(account.vendorId);
  return vendor?.name || account.label.trim() || account.vendorId;
}

function formatConfiguredModelLabel(
  modelId: string,
  account: ProviderAccount,
  vendorMap: Map<string, ProviderVendorInfo>,
): string {
  const providerName = formatProviderDisplayName(account, vendorMap);
  return `${modelId} (${providerName})`;
}

/**
 * 构建已配置模型的选项列表（用于 composer 模型切换）
 * 对齐 ClawX v0.5.3 `buildConfiguredModelOptions`
 */
export function buildConfiguredModelOptions(
  providerAccounts: ProviderAccount[],
  providerStatuses: ProviderWithKeyInfo[],
  providerVendors: ProviderVendorInfo[],
  providerDefaultAccountId: string | null,
): ConfiguredModelOption[] {
  const safeAccounts = Array.isArray(providerAccounts) ? providerAccounts : [];
  const safeStatuses = Array.isArray(providerStatuses) ? providerStatuses : [];
  const safeVendors = Array.isArray(providerVendors) ? providerVendors : [];
  const vendorMap = new Map<string, ProviderVendorInfo>(
    safeVendors.map((vendor) => [vendor.id, vendor]),
  );
  const statusById = new Map<string, ProviderWithKeyInfo>(
    safeStatuses.map((status) => [status.id, status]),
  );
  const entries = safeAccounts
    .filter((account) => {
      const hasModel =
        Boolean(account.model?.trim()) ||
        Boolean(
          account.metadata?.customModels?.some((modelId) => modelId.trim()),
        );
      return (
        account.enabled &&
        hasModel &&
        hasConfiguredProviderCredentials(account, statusById)
      );
    })
    .sort((left, right) => {
      if (left.id === providerDefaultAccountId) return -1;
      if (right.id === providerDefaultAccountId) return 1;
      return right.updatedAt.localeCompare(left.updatedAt);
    });

  const deduped = new Map<string, ConfiguredModelOption>();
  for (const account of entries) {
    const runtimeProviderKey = resolveRuntimeProviderKey(account);
    const modelIds = collectProviderModelIds(account, runtimeProviderKey);
    for (const modelId of modelIds) {
      const modelRef = `${runtimeProviderKey}/${modelId}`;
      if (deduped.has(modelRef)) continue;
      deduped.set(modelRef, {
        modelRef,
        label: formatConfiguredModelLabel(modelId, account, vendorMap),
        runtimeProviderKey,
        accountId: account.id,
      });
    }
  }

  return [...deduped.values()];
}

/**
 * 检查指定的 modelRef 是否在已配置模型选项中可用
 */
export function isConfiguredModelRefAvailable(
  modelRef: string | null | undefined,
  modelOptions: ConfiguredModelOption[],
): boolean {
  const value = (modelRef || '').trim();
  if (!value) return false;
  return modelOptions.some((option) => option.modelRef === value);
}

/**
 * 解析有效的 modelRef：优先用 preferred，其次 default，最后列表第一个
 */
export function resolveConfiguredModelRef(
  preferredModelRef: string | null | undefined,
  defaultModelRef: string | null | undefined,
  modelOptions: ConfiguredModelOption[],
): string | null {
  const preferred = (preferredModelRef || '').trim();
  if (preferred && isConfiguredModelRefAvailable(preferred, modelOptions)) {
    return preferred;
  }

  const fallbackDefault = (defaultModelRef || '').trim();
  if (
    fallbackDefault &&
    isConfiguredModelRefAvailable(fallbackDefault, modelOptions)
  ) {
    return fallbackDefault;
  }

  return modelOptions[0]?.modelRef ?? null;
}
