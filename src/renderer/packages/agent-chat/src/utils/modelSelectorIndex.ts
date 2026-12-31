// info 模型选择器索引：把模型/提供商列表预建为 Map，选择、回显与视觉判定均 O(1) 命中
import type { ModelPickerItem } from '../components/menus/ModelPickerDropdown';
import type { ModelRequestParadigm } from '../types/llmProvider';
import type { TFunction } from '../i18n';
import type { PluginModelEntryView } from '../types/pluginRuntimeTypes';
import type { UserLlmProvider, UserModelEntry } from './modelCatalog';
import { providerDisabledPolicyKeyOf } from './providerDisabledFilter';
import { parsePluginModelRoute } from '../extensions/pluginSlotRenderUtils';

/** 插件模型分组标识（选择器按此插入分组标题行） */
export const PLUGIN_MODEL_GROUP = 'plugin';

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

/** 选择器过滤选项 */
export interface BuildModelPickerItemsOptions {
  // info 已停用提供商的策略键集合（命中条目的提供商即从选择项剔除）
  disabledProviderKeys?: ReadonlySet<string>;
}

/** 构建模型选择器下拉项（启用且具备展示名的条目，提供商标签常数查找；停用提供商条目剔除） */
export function buildModelPickerItems(
  index: ModelSelectorIndex,
  t: TFunction,
  options?: BuildModelPickerItemsOptions,
): ModelPickerItem[] {
  // info 停用提供商策略键集合（未传则不过滤）
  const disabledKeys = options?.disabledProviderKeys;
  // info 选择器展示项（按模型条目原始顺序输出）
  const items: ModelPickerItem[] = [];
  for (const entry of index.entries) {
    if (!index.enabledIdSet.has(entry.id)) {
      continue;
    }
    if (disabledKeys) {
      // info 策略键口径：平台/已迁移提供商按账户 id，其余按 provider id（孤儿条目直接按 providerId 命中）
      const provider = index.providerById.get(entry.providerId);
      const policyKey = provider ? providerDisabledPolicyKeyOf(provider) : entry.providerId;
      if (disabledKeys.has(policyKey)) {
        continue;
      }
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

/** 插件模型条目 → 选择器展示项（追加在用户模型之后；可选为默认/会话模型并编辑能力开关） */
export function buildPluginModelPickerItems(
  models: readonly PluginModelEntryView[]
): ModelPickerItem[] {
  return models.map((model) => ({
    id: model.id,
    label: model.modelName,
    // info 缺省描述置空串（选择器按真值渲染说明行）
    description: typeof model.description === 'string' ? model.description : '',
    providerLabel: model.providerName,
    group: PLUGIN_MODEL_GROUP,
  }));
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

/**
 * 插件模型条目 → 胶囊展示名（剥离 `plm-<provider>:` 路由前缀）
 *
 * 会话覆盖模型未命中用户目录时直接回显整条 id，插件模型会展示
 * `plm-workbuddy-global:deepseek-v4.1-flash` 这类超长前缀；这里按
 * 插件运行态目录命中展示名，缺省回落路由的 modelId 段。
 *
 * @param models 插件运行态模型目录
 * @param modelId 会话生效模型条目 id
 * @returns 胶囊展示名（无前缀）
 */
export function resolvePluginModelPillLabel(
  models: readonly PluginModelEntryView[],
  modelId: string,
): string {
  const entry = models.find((item) => item.id === modelId);
  const name = (entry?.modelName ?? '').trim();
  if (name) {
    return name;
  }
  const route = parsePluginModelRoute(modelId);
  return route.modelId || modelId;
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
