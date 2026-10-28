// info yuna 平台桥 id 映射：ocp-<accountId> / ocm-<accountId>-<requestName> 反解为原始 id
import type { UserModelEntry } from '../../../../../../packages/ide/src/features/yuna/panelEntry';

// info 平台桥供应商 id 前缀
export const YUNA_PROVIDER_ID_PREFIX = 'ocp-';
// info 平台桥模型条目 id 前缀
export const YUNA_ENTRY_ID_PREFIX = 'ocm-';

// info 模型条目反解结果（modelId 为原账户 id / requestName）
export interface YunaEntryRef {
  providerId: string;
  requestName: string;
  modelId: string;
}

// info 是否为平台桥供应商 id
export function isYunaPlatformProviderId(value: string): boolean {
  return value.startsWith(YUNA_PROVIDER_ID_PREFIX) && value.length > YUNA_PROVIDER_ID_PREFIX.length;
}

// info 是否为平台桥模型条目 id
export function isYunaPlatformEntryId(value: string): boolean {
  return value.startsWith(YUNA_ENTRY_ID_PREFIX) && value.length > YUNA_ENTRY_ID_PREFIX.length;
}

// info 平台桥供应商 id → 原账户 id；非平台桥 id 返回 null
export function toCliProviderId(value: string): string | null {
  if (!isYunaPlatformProviderId(value)) return null;
  return value.slice(YUNA_PROVIDER_ID_PREFIX.length);
}

// info 去掉 requestName 可能携带的账户前缀
export function toBareRequestName(value: string | undefined, providerId: string): string {
  const raw = String(value ?? '').trim();
  const prefix = `${providerId}/`;
  return raw.startsWith(prefix) ? raw.slice(prefix.length) : raw;
}

// info 反解 ocm-<accountId>-<requestName>；账户 id 含连字符时按已知账户取最长匹配
export function parseYunaEntryId(
  entryId: string,
  accountIds: readonly string[],
): YunaEntryRef | null {
  if (!isYunaPlatformEntryId(entryId)) return null;
  const rest = entryId.slice(YUNA_ENTRY_ID_PREFIX.length);
  let matchedAccount = '';
  let matchedRequest = '';
  for (const accountId of accountIds) {
    const normalized = String(accountId ?? '').trim();
    if (!normalized) continue;
    const marker = `${normalized}-`;
    if (!rest.startsWith(marker)) continue;
    const requestName = rest.slice(marker.length);
    if (!requestName) continue;
    if (normalized.length > matchedAccount.length) {
      matchedAccount = normalized;
      matchedRequest = requestName;
    }
  }
  if (!matchedAccount) return null;
  return {
    providerId: matchedAccount,
    requestName: matchedRequest,
    modelId: `${matchedAccount}/${matchedRequest}`,
  };
}

// info 从 yuna 条目解析原账户 id + requestName（优先 providerId，回退 id 反解）
export function resolveYunaEntry(
  entry: UserModelEntry,
  accountIds: readonly string[],
): YunaEntryRef | null {
  const providerId = toCliProviderId(String(entry.providerId ?? ''));
  if (providerId && accountIds.includes(providerId)) {
    const requestName = toBareRequestName(entry.requestName, providerId);
    if (requestName) {
      return { providerId, requestName, modelId: `${providerId}/${requestName}` };
    }
  }
  return parseYunaEntryId(String(entry.id ?? ''), accountIds);
}
