import type { ProviderAccount, ProviderVendorInfo, ProviderWithKeyInfo } from './providers';

/** 运行时 Provider 选项（用于模型选择器下拉） */
export interface RuntimeProviderOption {
  runtimeProviderKey: string;
  accountId: string;
  label: string;
  modelIdPlaceholder?: string;
  configuredModelId?: string;
  // info 从 openclaw.json 同步的自定义模型列表（供模型选择器展开）
  customModels?: string[];
}

/**
 * 根据账户的认证方式和 vendorId 解析对应的运行时 Provider 键
 * @param account - Provider 账户信息
 * @returns 运行时 Provider 键，用于 Gateway 的 modelRef 前缀
 */
function resolveRuntimeProviderKey(account: ProviderAccount): string {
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
export function splitModelRef(modelRef: string | null | undefined): { providerKey: string; modelId: string } | null {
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
 * 检查 Provider 账户是否已配置有效凭证
 * @param account - Provider 账户信息
 * @param statusById - 账户 ID 到凭证状态的映射
 * @returns 是否已配置凭证（oauth/local 模式视为已配置）
 */
function hasConfiguredProviderCredentials(
  account: ProviderAccount,
  statusById: Map<string, ProviderWithKeyInfo>,
): boolean {
  if (account.authMode === 'oauth_device' || account.authMode === 'oauth_browser' || account.authMode === 'local') {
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
  const vendorMap = new Map<string, ProviderVendorInfo>(safeVendors.map((vendor) => [vendor.id, vendor]));
  const statusById = new Map<string, ProviderWithKeyInfo>(safeStatuses.map((status) => [status.id, status]));
  const entries = safeAccounts
    .filter((account) => {
      // info 账户需有 model 或 customModels 才会在选择器中展示
      const hasModel = Boolean(account.model?.trim())
        || Boolean(account.metadata?.customModels?.some((modelId) => modelId.trim()));
      return account.enabled && hasModel && hasConfiguredProviderCredentials(account, statusById);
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
    // info 优先使用 account.model，为空时回退到 customModels 的第一个
    const configuredModelId = account.model
      ? (account.model.startsWith(`${runtimeProviderKey}/`)
        ? account.model.slice(runtimeProviderKey.length + 1)
        : account.model)
      : account.metadata?.customModels?.[0];

    deduped.set(runtimeProviderKey, {
      runtimeProviderKey,
      accountId: account.id,
      label,
      modelIdPlaceholder: vendor?.modelIdPlaceholder,
      configuredModelId,
      customModels: account.metadata?.customModels,
    });
  }

  return [...deduped.values()];
}
