// info yuna 模型目录派生：把设置快照转换为面板模型项与默认模型（纯函数）
import {
  coerceDefaultModel,
  mergeEnabledIdsWithAllModels,
  paradigmForModelEntry,
} from '../../../../packages/ide/src/features/yuna/panelEntry';
import type {
  LoadedSettingsSnapshot,
  ModelPickerItem,
  UserLlmProvider,
  UserModelEntry,
} from '../../../../packages/ide/src/features/yuna/panelEntry';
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
  return entries
    .filter(
      (entry) =>
        enabledSet.has(entry.id) &&
        ((entry.displayName ?? '').trim().length > 0 ||
          (entry.requestName ?? '').trim().length > 0),
    )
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
