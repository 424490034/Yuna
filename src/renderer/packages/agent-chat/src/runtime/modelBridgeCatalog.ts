// info yuna 模型目录派生：把设置快照转换为面板模型项与默认模型（纯函数）
import {
  coerceDefaultModel,
  mergeEnabledIdsWithAllModels,
  paradigmForModelEntry,
} from '../panelEntry';
import type {
  LoadedSettingsSnapshot,
  ModelPickerItem,
  UserLlmProvider,
  UserModelEntry,
} from '../panelEntry';
import { collectDisabledProviderKeys, providerDisabledPolicyKeyOf } from '../utils/providerDisabledFilter';
import type { YunaPanelProps } from './types';

// info 面板翻译函数类型（与 yuna 面板 props 同口径）
export type Translate = YunaPanelProps['t'];

// info 从设置快照派生面板模型选择项（沿用 yuna 模型目录的启用与展示规则）
export function buildModelPickerItems(
  snapshot: LoadedSettingsSnapshot | null,
  t: Translate,
): ModelPickerItem[] {
  const entries: UserModelEntry[] = Array.isArray(snapshot?.models?.entries)
    ? snapshot.models.entries
    : [];
  const providers: UserLlmProvider[] = Array.isArray(snapshot?.models?.providers)
    ? snapshot.models.providers
    : [];
  const enabledIds = mergeEnabledIdsWithAllModels(entries, snapshot?.models?.enabledIds);
  const enabledSet = new Set(enabledIds);
  // info 已停用提供商策略键集合（providerPolicies：平台按账户 id、本地按 provider id）
  const disabledKeys = collectDisabledProviderKeys(providers, snapshot?.providerPolicies);
  // info 提供商 id → 提供商（策略键解析常数查找）
  const providerById = new Map(providers.map((provider) => [provider.id, provider]));
  return entries
    .filter((entry) => {
      if (!enabledSet.has(entry.id)) {
        return false;
      }
      if (((entry.displayName ?? '').trim().length === 0) && (entry.requestName ?? '').trim().length === 0) {
        return false;
      }
      // info 停用提供商条目剔除（孤儿条目直接按 providerId 命中策略键）
      const provider = providerById.get(entry.providerId);
      const policyKey = provider ? providerDisabledPolicyKeyOf(provider) : entry.providerId;
      return !disabledKeys.has(policyKey);
    })
    .map((entry) => {
      const paradigm = paradigmForModelEntry(entry, providers);
      const paradigmLabel = paradigm ? t(`settings.paradigm.${paradigm}`) : '—';
      const providerLabel =
        providers.find((provider) => provider.id === entry.providerId)?.displayName?.trim() ?? '';
      return {
        id: entry.id,
        label: (entry.displayName ?? '').trim() || entry.requestName,
        description: `${paradigmLabel} · ${entry.requestName || t('modelPicker.requestNameMissing')}`,
        providerLabel,
      };
    });
}

// info 从设置快照解析默认模型（校验启用状态后回退为空）
export function resolveDefaultModel(snapshot: LoadedSettingsSnapshot | null): string {
  const entries: UserModelEntry[] = Array.isArray(snapshot?.models?.entries)
    ? snapshot.models.entries
    : [];
  const enabledIds = mergeEnabledIdsWithAllModels(entries, snapshot?.models?.enabledIds);
  return coerceDefaultModel(snapshot?.defaultModel, entries, enabledIds);
}
