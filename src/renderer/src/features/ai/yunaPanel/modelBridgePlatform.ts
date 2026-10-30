// info yuna 平台模型桥：复用平台目录桥接并合并进设置快照（无 React 依赖）
import {
  fetchOpenClawModelBridge,
  mergeEnabledIdsWithAllModels,
} from '../../../../packages/ide/src/features/yuna/panelEntry';
import type {
  LoadedSettingsSnapshot,
  OpenClawModelBridgeData,
  UserLlmProvider,
  UserModelEntry,
} from '../../../../packages/ide/src/features/yuna/panelEntry';

// info 平台提供商稳定 id 前缀（与设置页桥接一致）
const PLATFORM_PROVIDER_ID_PREFIX = 'ocp-';
// info 平台模型条目稳定 id 前缀（与设置页桥接一致）
const PLATFORM_ENTRY_ID_PREFIX = 'ocm-';

// info 平台桥接结果（与 IDE 平台同步同一数据形状）
export type PlatformModelBridgeData = OpenClawModelBridgeData;

// info 判断平台提供商 id
function isPlatformProviderId(value: string): boolean {
  return value.startsWith(PLATFORM_PROVIDER_ID_PREFIX);
}

// info 判断平台模型条目 id
function isPlatformEntryId(value: string): boolean {
  return value.startsWith(PLATFORM_ENTRY_ID_PREFIX);
}

// info 拉取平台提供商与模型目录；失败返回 null（不伪造数据）
export async function fetchPlatformModelBridge(): Promise<PlatformModelBridgeData | null> {
  try {
    return await fetchOpenClawModelBridge();
  } catch {
    return null;
  }
}

// info 平台条目整替、本地条目保留：与 IDE 侧平台同步同一合并口径
export function mergePlatformModelCatalog(
  snapshot: LoadedSettingsSnapshot | null,
  platform: PlatformModelBridgeData,
): LoadedSettingsSnapshot {
  const base = snapshot ?? {};
  const diskProviders = Array.isArray(base.models?.providers) ? base.models.providers : [];
  const diskEntries = Array.isArray(base.models?.entries) ? base.models.entries : [];
  const localProviders = diskProviders.filter(
    (provider: UserLlmProvider) => !isPlatformProviderId(String(provider?.id ?? '')),
  );
  const localEntries = diskEntries.filter(
    (entry: UserModelEntry) => !isPlatformEntryId(String(entry?.id ?? '')),
  );
  const providers = [...localProviders, ...platform.providers];
  const entries = [...localEntries, ...platform.entries];
  const enabledIds = mergeEnabledIdsWithAllModels(entries, base.models?.enabledIds);
  return {
    ...base,
    models: {
      ...(base.models ?? {}),
      providers,
      entries,
      enabledIds,
    },
  };
}

// info 宿主 settings 注入前剥离平台派生条目，避免 ocm-/ocp- 回灌落盘
export function stripPlatformModelsFromSnapshot(
  snapshot: LoadedSettingsSnapshot,
): LoadedSettingsSnapshot {
  const models = snapshot.models;
  if (!models) {
    return snapshot;
  }
  const diskEntries = Array.isArray(models.entries) ? models.entries : [];
  const platformEntryIds = new Set(
    diskEntries.filter((entry) => isPlatformEntryId(String(entry?.id ?? ''))).map((entry) => entry.id),
  );
  const providers = Array.isArray(models.providers)
    ? models.providers.filter((provider) => !isPlatformProviderId(String(provider?.id ?? '')))
    : models.providers;
  const entries = Array.isArray(models.entries)
    ? diskEntries.filter((entry) => !platformEntryIds.has(entry.id))
    : models.entries;
  const enabledIds = Array.isArray(models.enabledIds)
    ? models.enabledIds.filter((id) => !platformEntryIds.has(id))
    : models.enabledIds;
  return {
    ...snapshot,
    models: {
      ...models,
      providers,
      entries,
      enabledIds,
    },
  };
}
