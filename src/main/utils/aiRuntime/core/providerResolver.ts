import { getProviderService } from '../../openclaw/services/providers/provider-service';
import { getOpenClawProviderKeyForType } from '../../openclaw/utils/provider-keys';
import { aiLogger } from '../../logger';

// info 分隔符，用于解析 modelRef 中的 providerKey/modelId
const MODEL_REF_SEPARATOR = '/';

// info 从 modelRef 字符串中解析 providerKey 和 modelId
// info modelRef 格式：`${providerKey}/${modelId}`，如 'openai/gpt-5.2'
export function parseModelRef(modelRef: string): {
  providerKey: string;
  modelId: string;
} | null {
  const trimmed = modelRef.trim();
  if (!trimmed) return null;

  const sepIndex = trimmed.indexOf(MODEL_REF_SEPARATOR);
  if (sepIndex <= 0 || sepIndex >= trimmed.length - 1) {
    aiLogger.warn(
      `[aiRuntime] Invalid modelRef format: "${trimmed}", expected "providerKey/modelId"`,
    );
    return null;
  }

  return {
    providerKey: trimmed.slice(0, sepIndex),
    modelId: trimmed.slice(sepIndex + 1),
  };
}

// info 根据 providerKey 在账户列表中匹配账户（精确 runtime key 优先，其次 vendorId 别名）
type ProviderAccount = Awaited<
  ReturnType<ReturnType<typeof getProviderService>['listAccounts']>
>[number];

/** 在账户列表中匹配单个账户 */
function matchProviderAccount(
  accounts: readonly ProviderAccount[],
  providerKey: string,
): ProviderAccount | null {
  const exactMatch = accounts.find((account) => {
    const runtimeKey = getOpenClawProviderKeyForType(
      account.vendorId,
      account.id,
    );
    return runtimeKey === providerKey;
  });
  if (exactMatch) {
    return exactMatch;
  }

  const fuzzyMatch = accounts.find(
    (account) =>
      account.vendorId === providerKey ||
      account.id === providerKey ||
      account.id.startsWith(`${providerKey}-`),
  );
  return fuzzyMatch ?? null;
}

// info 根据 providerKey 在 Provider 账户列表中查找匹配的账户
export async function findProviderAccount(providerKey: string) {
  const accounts = await getProviderService().listAccounts();

  if (accounts.length === 0) {
    return null;
  }

  return matchProviderAccount(accounts, providerKey);
}

/**
 * 查找同一 provider 的候选账户（鉴权池轮转用）
 *
 * 约束：仅收同厂商且基础地址一致的账户，避免把请求发到不同端点。
 *
 * @param providerKey provider 运行时 key
 * @returns 候选账户（首个为 providerKey 精确匹配账户）
 */
export async function findProviderSiblingAccounts(providerKey: string) {
  const accounts = await getProviderService().listAccounts();
  const primary = matchProviderAccount(accounts, providerKey);
  if (!primary) {
    return [];
  }
  const primaryBaseUrl = (primary.baseUrl ?? '').trim();
  return accounts.filter((account) => {
    if (account.id === primary.id) {
      return true;
    }
    if (account.vendorId !== primary.vendorId) {
      return false;
    }
    // info 基础地址不同即不同端点，不参与轮转
    return (account.baseUrl ?? '').trim() === primaryBaseUrl;
  });
}
