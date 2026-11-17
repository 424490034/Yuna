// info 网页搜索源卡片字段与值映射（预设与库中已存 providers 并集）
import {
  applyProviderPresets,
  mergeProviderPresets,
  WEB_SEARCH_PROVIDER_PRESETS,
} from '../../../../../../../../../shared/websearch/providerPresets';
import type { WebSearchProviderConfig, WebSearchStoreConfig } from '../../../apis/builtinTools';
import type { BuiltinConfigField } from './builtinTools.types';

// info 搜索源 provider 行（并集结果，补全预设后字段完整）
export type WebSearchProviderRow = WebSearchProviderConfig;

// info 默认配置骨架（库内整份缺失时用于保存）
const DEFAULT_WEB_SEARCH_SKELETON: Omit<WebSearchStoreConfig, 'providers'> = {
  enabled: true,
  defaultSearchProvider: 'jina',
  defaultFetchProvider: 'jina-reader',
  timeoutSeconds: 60,
};

// info 构建面板字段清单（预设在前，库中额外项在后）
export function buildWebSearchFields(
  providers: readonly WebSearchProviderConfig[],
): BuiltinConfigField[] {
  return mergeProviderPresets(providers)
    .filter((provider) => provider.type === 'search')
    .map((provider) => ({
      key: `provider.${provider.id}.apiKey`,
      labelKey: 'settings.builtinTools.field.providerKey',
      labelOverride: provider.name,
      kind: 'text' as const,
      secret: true,
    }));
}

// info 组装网页搜索当前值快照（缺失预设行给空值，Base URL 回退预设默认值）
export function buildWebSearchValues(
  providers: readonly WebSearchProviderConfig[],
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const provider of mergeProviderPresets(providers)) {
    values[`provider.${provider.id}.apiKey`] = provider.apiKey;
    values[`provider.${provider.id}.baseUrl`] = provider.baseUrl || defaultBaseUrlFor(provider.id);
    values[`provider.${provider.id}.enabled`] = provider.enabled;
  }
  return values;
}

// info 组装抽屉初始值（含默认搜索源，空串表示自动，缺失时回退骨架默认值）
export function buildWebSearchDrawerValues(
  providers: readonly WebSearchProviderConfig[],
  defaultSearchProvider: string | undefined,
  timeoutSeconds?: number,
): Record<string, unknown> {
  return {
    ...buildWebSearchValues(providers),
    defaultSearchProvider: defaultSearchProvider ?? DEFAULT_WEB_SEARCH_SKELETON.defaultSearchProvider,
    timeoutSeconds: normalizeTimeoutSeconds(timeoutSeconds),
  };
}

// info 检索超时归一（缺省 60，夹取到 1~300）
function normalizeTimeoutSeconds(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return DEFAULT_WEB_SEARCH_SKELETON.timeoutSeconds ?? 60;
  }
  return Math.min(300, Math.max(1, Math.floor(value)));
}

// info 将抽屉表单值应用回整份 provider 列表（缺失预设行自动补齐）
export function applyWebSearchValues(
  providers: readonly WebSearchProviderConfig[],
  values: Record<string, unknown>,
): WebSearchProviderConfig[] {
  return applyProviderPresets(providers, values).map((provider) => ({
    id: provider.id,
    name: provider.name || provider.id,
    type: provider.type,
    apiKey: provider.apiKey,
    baseUrl: provider.baseUrl || defaultBaseUrlFor(provider.id),
    enabled: provider.enabled,
  }));
}

// info 按预设取默认接口地址（库中额外项无预设时返回空串）
function defaultBaseUrlFor(providerId: string): string {
  return WEB_SEARCH_PROVIDER_PRESETS.find((preset) => preset.id === providerId)?.defaultBaseUrl ?? '';
}

// info 将抽屉表单值合并为完整搜索配置（缺 providers 甚至整份缺失时均可保存）
export function mergeWebSearchStoreConfig(
  base: WebSearchStoreConfig | undefined,
  values: Record<string, unknown>,
): WebSearchStoreConfig {
  const providers = Array.isArray(base?.providers) ? base.providers : [];
  const formDefault = values.defaultSearchProvider;
  return {
    enabled: typeof base?.enabled === 'boolean' ? base.enabled : DEFAULT_WEB_SEARCH_SKELETON.enabled,
    defaultSearchProvider:
      typeof formDefault === 'string'
        ? formDefault
        : base?.defaultSearchProvider ?? DEFAULT_WEB_SEARCH_SKELETON.defaultSearchProvider,
    defaultFetchProvider: base?.defaultFetchProvider ?? DEFAULT_WEB_SEARCH_SKELETON.defaultFetchProvider,
    timeoutSeconds: normalizeTimeoutSeconds(values.timeoutSeconds ?? base?.timeoutSeconds),
    providers: applyWebSearchValues(providers, values),
  };
}
