// info 网页搜索源目录：预设元数据与库中配置合并后的分组视图
import {
  mergeProviderPresets,
  WEB_SEARCH_PROVIDER_PRESET_MAP,
} from '../../../../../../../../../shared/websearch/providerPresets';
import type {
  WebSearchProviderGroup,
  WebSearchProviderPreset,
} from '../../../../../../../../../shared/websearch/providerPresets';
import type { WebSearchProviderConfig } from '../../../apis/builtinTools';

// info 目录条目（行配置 + 预设元数据）
export interface WebSearchProviderEntry {
  // info 库中或补齐后的行配置
  row: WebSearchProviderConfig;
  // info 预设元数据
  preset: WebSearchProviderPreset;
}

// info 分组条目
export interface WebSearchProviderGroupEntry {
  // info 分组标识
  key: WebSearchProviderGroup;
  // info 分组标题 i18n key
  labelKey: string;
  // info 组内条目
  items: WebSearchProviderEntry[];
}

// info 分组展示顺序与标题
const GROUP_META: ReadonlyArray<{ key: WebSearchProviderGroup; labelKey: string }> = [
  { key: 'cn', labelKey: 'settings.builtinTools.ws.groupCn' },
  { key: 'global', labelKey: 'settings.builtinTools.ws.groupGlobal' },
  { key: 'self-hosted', labelKey: 'settings.builtinTools.ws.groupSelfHosted' },
];

// info 免费链展示顺序与名称（与引擎降级顺序一致）
export const WEB_SEARCH_FREE_CHAIN_NAMES: readonly string[] = [
  'DuckDuckGo',
  'Bing',
  'Startpage',
  'Mojeek',
  'Ecosia',
];

// info 列出全部可配置搜索源（预设顺序，忽略无预设的额外项）
export function listWebSearchProviderEntries(
  providers: readonly WebSearchProviderConfig[],
): WebSearchProviderEntry[] {
  const entries: WebSearchProviderEntry[] = [];
  for (const row of mergeProviderPresets(providers)) {
    if (row.type !== 'search') continue;
    const preset = WEB_SEARCH_PROVIDER_PRESET_MAP[row.id];
    if (!preset) continue;
    entries.push({
      row: {
        id: row.id,
        name: row.name || preset.name,
        type: 'search',
        apiKey: row.apiKey,
        baseUrl: row.baseUrl || preset.defaultBaseUrl,
        enabled: row.enabled,
      },
      preset,
    });
  }
  return entries;
}

// info 按中/国际/自建分组（组内保持预设顺序）
export function groupWebSearchProviderEntries(
  entries: readonly WebSearchProviderEntry[],
): WebSearchProviderGroupEntry[] {
  return GROUP_META.map((meta) => ({
    key: meta.key,
    labelKey: meta.labelKey,
    items: entries.filter((entry) => entry.preset.group === meta.key),
  }));
}
