// info 模型选择器索引：把模型/提供商列表预建为 Map，选择、回显与视觉判定均 O(1) 命中
import type { ModelPickerItem } from '../components/menus/ModelPickerDropdown';
import type { ModelRequestParadigm } from '../types/llmProvider';
import type { TFunction } from '../i18n';
import type { UserLlmProvider, UserModelEntry } from './modelCatalog';

// info 模型选择器索引（保持模型条目原始顺序，Map 提供按 id 的常数查找）
export type ModelSelectorIndex = {
  // info 模型条目原始数组（保持选择器顺序与重复项语义）
  entries: readonly UserModelEntry[];
  // info 模型 id → 模型条目
  entryById: Map<string, UserModelEntry>;
  // info 提供商 id → 提供商
  providerById: Map<string, UserLlmProvider>;
  // info 启用模型 id 集合（避免过滤时重复建 Set）
  enabledIdSet: Set<string>;
};

/** 构建模型选择器索引（每次 entries/enabledIds/providers 变化时重建一次） */
export function buildModelSelectorIndex(
  entries: readonly UserModelEntry[],
  enabledIds: readonly string[],
  providers: readonly UserLlmProvider[],
): ModelSelectorIndex {
  // info 模型 id → 条目（同 id 后者覆盖，行为与原 find 首次命中差异以顺序遍历为准）
  const entryById = new Map<string, UserModelEntry>();
  for (const entry of entries) {
    entryById.set(entry.id, entry);
  }
  // info 提供商 id → 提供商
  const providerById = new Map<string, UserLlmProvider>();
  for (const provider of providers) {
    providerById.set(provider.id, provider);
  }
  return {
    entries,
    entryById,
    providerById,
    enabledIdSet: new Set(enabledIds),
  };
}

/** 构建模型选择器下拉项（启用且具备展示名的条目，提供商标签常数查找） */
export function buildModelPickerItems(index: ModelSelectorIndex, t: TFunction): ModelPickerItem[] {
  // info 选择器展示项（按模型条目原始顺序输出）
  const items: ModelPickerItem[] = [];
  for (const entry of index.entries) {
    if (!index.enabledIdSet.has(entry.id)) {
      continue;
    }
    const label = ((entry.displayName ?? '').trim() || (entry.requestName ?? '').trim());
    if (!label) {
      continue;
    }
    // info 提供商范式与展示名均按 id 常数命中
    const provider = index.providerById.get(entry.providerId);
    const paradigm: ModelRequestParadigm | undefined = provider?.paradigm;
    const paradigmLabel = paradigm ? t(`settings.paradigm.${paradigm}`) : '—';
    const provLabel = provider?.displayName?.trim() ?? '';
    items.push({
      id: entry.id,
      label: (entry.displayName ?? '').trim() || entry.requestName,
      description: `${paradigmLabel} · ${entry.requestName || t('modelPicker.requestNameMissing')}`,
      providerLabel: provLabel,
    });
  }
  return items;
}

/** 解析当前默认模型的展示文案（按 id 常数命中，未选中返回占位文案） */
export function resolveModelPillLabel(
  index: ModelSelectorIndex,
  defaultModel: string,
  t: TFunction,
): string {
  if (!defaultModel.trim()) {
    return t('modelPicker.selectModel');
  }
  const entry = index.entryById.get(defaultModel);
  return entry ? (entry.displayName ?? '').trim() || entry.requestName || defaultModel : defaultModel;
}

/** 判定模型是否启用视觉输入（多模态显式开关优先，否则回落条目视觉能力） */
export function isModelVisionEnabledByIndex(
  index: ModelSelectorIndex,
  multimodalByModelId: Record<string, boolean>,
  modelId: string,
): boolean {
  if (multimodalByModelId[modelId] === true) {
    return true;
  }
  return index.entryById.get(modelId)?.supportsVision === true;
}
