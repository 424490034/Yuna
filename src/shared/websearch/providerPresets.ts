// info 网页搜索源预设（渲染进程与主进程共享）
// info 提供全部搜索源元数据，渲染面板据此与库中已存 providers 取并集

// info 搜索源预设元数据
export interface WebSearchProviderPreset {
  // info 稳定标识
  id: string;
  // info 展示名
  name: string;
  // info 能力类型（当前预设均为搜索）
  type: 'search' | 'fetch';
  // info 是否必须配置 API Key
  requiresKey: boolean;
  // info 默认接口地址
  defaultBaseUrl: string;
}

// info 全部搜索源预设（顺序即面板展示顺序）
export const WEB_SEARCH_PROVIDER_PRESETS: readonly WebSearchProviderPreset[] = [
  { id: 'zhipu', name: '智谱 AI', type: 'search', requiresKey: true, defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4' },
  { id: 'bocha', name: '博查', type: 'search', requiresKey: true, defaultBaseUrl: 'https://api.bochaai.com' },
  { id: 'querit', name: 'Querit', type: 'search', requiresKey: true, defaultBaseUrl: 'https://api.querit.ai' },
  { id: 'deepseek', name: 'DeepSeek 搜索', type: 'search', requiresKey: true, defaultBaseUrl: 'https://api.deepseek.com' },
  { id: 'brave', name: 'Brave Search', type: 'search', requiresKey: true, defaultBaseUrl: 'https://api.search.brave.com' },
  { id: 'jina', name: 'Jina AI', type: 'search', requiresKey: true, defaultBaseUrl: 'https://s.jina.ai' },
  { id: 'tavily', name: 'Tavily', type: 'search', requiresKey: true, defaultBaseUrl: 'https://api.tavily.com' },
  { id: 'exa', name: 'Exa', type: 'search', requiresKey: true, defaultBaseUrl: 'https://api.exa.ai' },
  { id: 'searxng', name: 'SearXNG', type: 'search', requiresKey: false, defaultBaseUrl: 'http://localhost:8080' },
  { id: 'kimi', name: 'Kimi 搜索', type: 'search', requiresKey: true, defaultBaseUrl: 'https://api.moonshot.cn/v1' },
  { id: 'kagi', name: 'Kagi', type: 'search', requiresKey: true, defaultBaseUrl: 'https://kagi.com/api/v0' },
  { id: 'firecrawl', name: 'Firecrawl', type: 'search', requiresKey: true, defaultBaseUrl: 'https://api.firecrawl.dev' },
  { id: 'perplexity', name: 'Perplexity', type: 'search', requiresKey: true, defaultBaseUrl: 'https://api.perplexity.ai' },
  { id: 'zai', name: 'Z.ai', type: 'search', requiresKey: true, defaultBaseUrl: 'https://api.z.ai' },
  { id: 'parallel', name: 'Parallel', type: 'search', requiresKey: true, defaultBaseUrl: 'https://api.parallel.ai' },
  { id: 'ollama', name: 'Ollama', type: 'search', requiresKey: false, defaultBaseUrl: 'http://localhost:11434' },
];

// info 预设 id 索引
export const WEB_SEARCH_PROVIDER_PRESET_MAP: Readonly<Record<string, WebSearchProviderPreset>> =
  Object.freeze(
    WEB_SEARCH_PROVIDER_PRESETS.reduce<Record<string, WebSearchProviderPreset>>((map, preset) => {
      map[preset.id] = preset;
      return map;
    }, {}),
  );

// info 面板 provider 行（与持久层 WebSearchProviderConfig 结构兼容）
export interface WebSearchProviderRowLike {
  // info 提供商标识
  id: string;
  // info 展示名
  name: string;
  // info 能力类型
  type: 'search' | 'fetch';
  // info API Key
  apiKey: string;
  // info 接口地址
  baseUrl: string;
  // info 是否启用
  enabled: boolean;
}

// info 合并预设与库中已存 providers（预设顺序在前，库中额外项追加在后）
export function mergeProviderPresets<T extends WebSearchProviderRowLike>(
  existing: readonly T[],
): Array<T | WebSearchProviderRowLike> {
  const existingById = new Map<string, T>();
  for (const provider of existing) {
    existingById.set(provider.id, provider);
  }
  const rows: Array<T | WebSearchProviderRowLike> = [];
  const usedIds = new Set<string>();
  for (const preset of WEB_SEARCH_PROVIDER_PRESETS) {
    const current = existingById.get(preset.id);
    usedIds.add(preset.id);
    if (current) {
      rows.push({ ...current, name: current.name || preset.name, type: 'search' });
      continue;
    }
    rows.push({
      id: preset.id,
      name: preset.name,
      type: 'search',
      apiKey: '',
      baseUrl: preset.defaultBaseUrl,
      enabled: false,
    });
  }
  for (const provider of existing) {
    if (!usedIds.has(provider.id)) {
      rows.push(provider);
    }
  }
  return rows;
}

// info 将表单值应用回 provider 行（含缺失预设行补齐）
export function applyProviderPresets<T extends WebSearchProviderRowLike>(
  existing: readonly T[],
  values: Record<string, unknown>,
): Array<T | WebSearchProviderRowLike> {
  return mergeProviderPresets(existing).map((provider) => {
    const apiKey = values[`provider.${provider.id}.apiKey`];
    const enabled = values[`provider.${provider.id}.enabled`];
    return {
      ...provider,
      ...(apiKey !== undefined ? { apiKey: String(apiKey) } : {}),
      ...(enabled !== undefined ? { enabled: enabled === true } : {}),
    };
  });
}
