// info yuna 设置模型目录适配器：平台桥 ocp-/ocm- id 反解为原账户 id + requestName
// info 仅负责纯数据映射，不发起请求；写 CLI 配置始终使用原账户 id 与裸 requestName
import type {
  LoadedSettingsSnapshot,
  UserLlmProvider,
  UserModelEntry,
} from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { ProviderAccount } from '../../../../openclaw/lib/providers';
import {
  isYunaPlatformEntryId,
  isYunaPlatformProviderId,
  resolveYunaEntry,
  toBareRequestName,
  toCliProviderId,
  type YunaEntryRef,
} from './yunaIdMapping';

// info 编码 CLI 模型元信息（与原有 ConfigEditModelMeta 结构兼容）
export interface CodeCliModelMeta {
  id: string;
  name: string;
  providerId: string;
  type?: string;
  contextWindow?: number;
  supportsReasoning?: boolean;
  supportsImage?: boolean;
}

// info 宿主模型目录最小结构（仅用于补齐 yuna 条目缺失字段）
export interface HostModelLike {
  id: string;
  provider?: string;
  name?: string;
  type?: string;
  contextWindow?: number;
  supportsReasoning?: boolean;
  supportsImage?: boolean;
}

// info 适配器输入
export interface YunaCodeCliSourceInput {
  snapshot: LoadedSettingsSnapshot | null;
  hostAccounts?: readonly ProviderAccount[];
  hostModels?: readonly HostModelLike[];
}

// info 适配器输出
export interface YunaCodeCliSource {
  providers: ProviderAccount[];
  models: CodeCliModelMeta[];
}

// info paradigm → apiProtocol 明确回退（宿主缺失协议时使用）
function paradigmToProtocol(
  paradigm: UserLlmProvider['paradigm'],
): ProviderAccount['apiProtocol'] {
  if (paradigm === 'anthropic') return 'anthropic-messages';
  if (paradigm === 'gemini') return 'google-gemini';
  if (paradigm === 'openai-compatible') return 'openai-completions';
  return undefined;
}

// info 归一化宿主的模型名列表（去空、去前缀、去重）
function normalizeModelNames(values: readonly string[] | undefined, providerId: string): string[] {
  const names: string[] = [];
  for (const value of values ?? []) {
    const name = toBareRequestName(value, providerId);
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

// info 构造单个供应商账户（保留宿主字段，yuna 缺失字段显式回退）
function buildProviderAccount(
  provider: UserLlmProvider,
  accountId: string,
  host: ProviderAccount | undefined,
  requestNames: readonly string[],
): ProviderAccount {
  const hostPrimary = host?.model ? toBareRequestName(host.model, accountId) : '';
  const primary = hostPrimary || requestNames[0] || '';
  // info 主模型之外的模型合并宿主备用列表与 yuna 条目，避免 yuna 条目被静默丢弃
  const fallback: string[] = [];
  for (const name of [
    ...normalizeModelNames(host?.fallbackModels, accountId),
    ...requestNames,
  ]) {
    if (name !== primary && !fallback.includes(name)) fallback.push(name);
  }
  return {
    id: accountId,
    vendorId: host?.vendorId ?? 'custom',
    label: String(provider.displayName ?? '').trim() || host?.label || accountId,
    authMode: host?.authMode ?? 'api_key',
    ...(provider.baseURL?.trim() || host?.baseUrl
      ? { baseUrl: provider.baseURL?.trim() || host?.baseUrl }
      : {}),
    ...(host?.headers ? { headers: host.headers } : {}),
    ...(host?.proxyUrl ? { proxyUrl: host.proxyUrl } : {}),
    ...(primary ? { model: primary } : {}),
    ...(fallback.length ? { fallbackModels: fallback } : {}),
    ...(host?.fallbackAccountIds ? { fallbackAccountIds: host.fallbackAccountIds } : {}),
    apiProtocol: host?.apiProtocol ?? paradigmToProtocol(provider.paradigm),
    enabled: host?.enabled ?? true,
    isDefault: host?.isDefault ?? false,
    ...(host?.metadata ? { metadata: host.metadata } : {}),
    createdAt: host?.createdAt ?? '',
    updatedAt: host?.updatedAt ?? '',
  };
}

// info 建立宿主模型索引：同时登记 id 原值与 provider/requestName 组合键
function buildHostModelIndex(
  hostModels: readonly HostModelLike[],
): Map<string, HostModelLike> {
  const index = new Map<string, HostModelLike>();
  for (const item of hostModels) {
    const rawId = String(item.id ?? '').trim();
    if (!rawId) continue;
    index.set(rawId, item);
    const providerId = toCliProviderId(String(item.provider ?? '')) ?? String(item.provider ?? '');
    if (providerId) {
      const requestName = toBareRequestName(rawId, providerId);
      index.set(`${providerId}/${requestName}`, item);
    }
  }
  return index;
}

// info 构造单个模型条目（yuna 条目为源，宿主目录补齐推理/类型字段）
function buildModelMeta(
  entry: UserModelEntry,
  ref: YunaEntryRef,
  host: HostModelLike | undefined,
): CodeCliModelMeta {
  return {
    id: ref.modelId,
    name: String(entry.displayName ?? '').trim() || ref.requestName,
    providerId: ref.providerId,
    ...(host?.type ? { type: host.type } : {}),
    ...(entry.contextWindowTokens ?? host?.contextWindow
      ? { contextWindow: entry.contextWindowTokens ?? host?.contextWindow }
      : {}),
    ...(host?.supportsReasoning !== undefined
      ? { supportsReasoning: host.supportsReasoning }
      : {}),
    ...(entry.supportsVision ?? host?.supportsImage
      ? { supportsImage: entry.supportsVision ?? host?.supportsImage }
      : {}),
  };
}

// info 将 yuna 设置快照映射为编码 CLI 供应商/模型列表
export function buildYunaCodeCliSource(input: YunaCodeCliSourceInput): YunaCodeCliSource {
  const snapshotProviders: UserLlmProvider[] = Array.isArray(input.snapshot?.models?.providers)
    ? input.snapshot.models.providers
    : [];
  const snapshotEntries: UserModelEntry[] = Array.isArray(input.snapshot?.models?.entries)
    ? input.snapshot.models.entries
    : [];
  const hostById = new Map<string, ProviderAccount>();
  for (const account of input.hostAccounts ?? []) hostById.set(account.id, account);

  // info 先按原账户 id 聚合平台桥条目，供应商过滤后仅保留有效条目
  const platformProviders = snapshotProviders.filter((provider) =>
    isYunaPlatformProviderId(String(provider.id ?? '')),
  );
  const accountIds: string[] = [];
  for (const provider of platformProviders) {
    const accountId = toCliProviderId(String(provider.id ?? ''));
    if (accountId && !accountIds.includes(accountId)) accountIds.push(accountId);
  }
  const entriesByAccount = new Map<string, YunaEntryRef[]>();
  for (const entry of snapshotEntries) {
    if (!isYunaPlatformEntryId(String(entry.id ?? ''))) continue;
    const ref = resolveYunaEntry(entry, accountIds);
    if (!ref) continue;
    const rows = entriesByAccount.get(ref.providerId) ?? [];
    if (!rows.some((row) => row.modelId === ref.modelId)) rows.push(ref);
    entriesByAccount.set(ref.providerId, rows);
  }

  const providers: ProviderAccount[] = [];
  const providerIds = new Set<string>();
  for (const provider of platformProviders) {
    const accountId = toCliProviderId(String(provider.id ?? ''));
    if (!accountId || providerIds.has(accountId)) continue;
    providerIds.add(accountId);
    const requestNames = (entriesByAccount.get(accountId) ?? []).map((ref) => ref.requestName);
    providers.push(
      buildProviderAccount(provider, accountId, hostById.get(accountId), requestNames),
    );
  }

  const hostModelIndex = buildHostModelIndex(input.hostModels ?? []);
  const models: CodeCliModelMeta[] = [];
  const modelIds = new Set<string>();
  for (const entry of snapshotEntries) {
    if (!isYunaPlatformEntryId(String(entry.id ?? ''))) continue;
    const ref = resolveYunaEntry(entry, accountIds);
    if (!ref || !providerIds.has(ref.providerId) || modelIds.has(ref.modelId)) continue;
    modelIds.add(ref.modelId);
    models.push(buildModelMeta(entry, ref, hostModelIndex.get(ref.modelId)));
  }
  return { providers, models };
}
