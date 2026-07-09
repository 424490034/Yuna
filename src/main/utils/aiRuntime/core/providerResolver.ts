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

// info 根据 providerKey 在 Provider 账户列表中查找匹配的账户
// info 匹配规则：先精确匹配 runtime key，再按 vendorId 别名匹配
export async function findProviderAccount(providerKey: string) {
  const accounts = await getProviderService().listAccounts();

  if (accounts.length === 0) {
    return null;
  }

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
  if (fuzzyMatch) {
    return fuzzyMatch;
  }

  return null;
}
