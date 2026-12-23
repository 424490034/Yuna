// info 网页搜索源预设（渲染进程与主进程共享）
// info 提供全部搜索源元数据，渲染面板据此与库中已存 providers 取并集

// info 搜索源展示分组
export type WebSearchProviderGroup = 'cn' | 'global' | 'self-hosted';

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
  // info 是否允许选择性配置 API Key（无 Key 时走公共端点）
  keyOptional?: boolean;
  // info 默认接口地址
  defaultBaseUrl: string;
  // info 一句话用途说明
  description: string;
  // info 获取 Key 的控制台或服务说明链接
  docsUrl: string;
  // info 展示分组
  group: WebSearchProviderGroup;
  // info 是否允许自定义 Base URL
  supportsBaseUrl: boolean;
  // info Key 形态提示
  keyPlaceholder: string;
}

// info 全部搜索源预设（顺序即面板展示顺序）
export const WEB_SEARCH_PROVIDER_PRESETS: readonly WebSearchProviderPreset[] = [
  {
    id: 'zhipu', name: '智谱 AI', type: 'search', requiresKey: true,
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    description: '智谱开放平台搜索，中文语料覆盖好', docsUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    group: 'cn', supportsBaseUrl: false, keyPlaceholder: 'id.secret',
  },
  {
    id: 'bocha', name: '博查', type: 'search', requiresKey: true,
    defaultBaseUrl: 'https://api.bochaai.com',
    description: '博查中文搜索 API，适合国内资讯与网页检索', docsUrl: 'https://open.bochaai.com/',
    group: 'cn', supportsBaseUrl: false, keyPlaceholder: 'sk-...',
  },
  {
    id: 'querit', name: 'Querit', type: 'search', requiresKey: true,
    defaultBaseUrl: 'https://api.querit.ai',
    description: 'Querit 通用搜索 API，按查询返回网页结果', docsUrl: 'https://www.querit.ai/',
    group: 'cn', supportsBaseUrl: false, keyPlaceholder: 'qr-...',
  },
  {
    id: 'deepseek', name: 'DeepSeek 搜索', type: 'search', requiresKey: true,
    defaultBaseUrl: 'https://api.deepseek.com',
    description: 'DeepSeek 官方搜索接口，复用 DeepSeek 平台 Key', docsUrl: 'https://platform.deepseek.com/api_keys',
    group: 'cn', supportsBaseUrl: false, keyPlaceholder: 'sk-...',
  },
  {
    id: 'brave', name: 'Brave Search', type: 'search', requiresKey: true,
    defaultBaseUrl: 'https://api.search.brave.com',
    description: 'Brave 独立索引搜索，隐私友好、结果干净', docsUrl: 'https://api-dashboard.search.brave.com/app/keys',
    group: 'global', supportsBaseUrl: false, keyPlaceholder: 'BSA...',
  },
  {
    id: 'jina', name: 'Jina AI', type: 'search', requiresKey: true,
    defaultBaseUrl: 'https://s.jina.ai',
    description: 'Jina 搜索接口，可同时用于结果抓取', docsUrl: 'https://jina.ai/reader/#apiform',
    group: 'global', supportsBaseUrl: false, keyPlaceholder: 'jina_...',
  },
  {
    id: 'tavily', name: 'Tavily', type: 'search', requiresKey: true,
    defaultBaseUrl: 'https://api.tavily.com',
    description: 'Tavily 面向 AI 的搜索 API，返回结构化摘要', docsUrl: 'https://app.tavily.com/home',
    group: 'global', supportsBaseUrl: false, keyPlaceholder: 'tvly-...',
  },
  {
    id: 'exa', name: 'Exa', type: 'search', requiresKey: true,
    defaultBaseUrl: 'https://api.exa.ai',
    description: 'Exa 语义搜索，适合技术资料与长尾内容', docsUrl: 'https://dashboard.exa.ai/api-keys',
    group: 'global', supportsBaseUrl: false, keyPlaceholder: 'exa-...',
  },
  {
    id: 'hackernews', name: 'Hacker News', type: 'search', requiresKey: false,
    defaultBaseUrl: 'https://hn.algolia.com/api/v1',
    description: 'Hacker News 站内搜索，基于 Algolia 公开接口', docsUrl: 'https://hn.algolia.com/api',
    group: 'global', supportsBaseUrl: false, keyPlaceholder: '无需 Key',
  },
  {
    id: 'searxng', name: 'SearXNG', type: 'search', requiresKey: false,
    defaultBaseUrl: 'http://localhost:8080',
    description: '自建 SearXNG 元搜索实例，聚合多家引擎', docsUrl: 'https://docs.searxng.org/admin/installation.html',
    group: 'self-hosted', supportsBaseUrl: true, keyPlaceholder: '无需 Key',
  },
  {
    id: 'kimi', name: 'Kimi 搜索', type: 'search', requiresKey: true,
    defaultBaseUrl: 'https://api.moonshot.cn/v1',
    description: 'Kimi（Moonshot）联网搜索接口', docsUrl: 'https://platform.moonshot.cn/console/api-keys',
    group: 'global', supportsBaseUrl: false, keyPlaceholder: 'sk-...',
  },
  {
    id: 'kagi', name: 'Kagi', type: 'search', requiresKey: true,
    defaultBaseUrl: 'https://kagi.com/api/v0',
    description: 'Kagi 付费搜索 API，结果质量高', docsUrl: 'https://kagi.com/settings?p=api',
    group: 'global', supportsBaseUrl: false, keyPlaceholder: 'API Token',
  },
  {
    id: 'firecrawl', name: 'Firecrawl', type: 'search', requiresKey: true,
    defaultBaseUrl: 'https://api.firecrawl.dev',
    description: 'Firecrawl 网页抓取与搜索 API', docsUrl: 'https://www.firecrawl.dev/app/api-keys',
    group: 'global', supportsBaseUrl: false, keyPlaceholder: 'fc-...',
  },
  {
    id: 'perplexity', name: 'Perplexity', type: 'search', requiresKey: true,
    defaultBaseUrl: 'https://api.perplexity.ai',
    description: 'Perplexity 联网搜索 API，附带引用摘要', docsUrl: 'https://www.perplexity.ai/settings/api',
    group: 'global', supportsBaseUrl: false, keyPlaceholder: 'pplx-...',
  },
  {
    id: 'zai', name: 'Z.ai', type: 'search', requiresKey: true,
    defaultBaseUrl: 'https://api.z.ai',
    description: 'Z.ai 搜索接口，支持中英文检索', docsUrl: 'https://z.ai/manage-apikey/apikey-list',
    group: 'global', supportsBaseUrl: false, keyPlaceholder: 'id.secret',
  },
  {
    id: 'parallel', name: 'Parallel', type: 'search', requiresKey: true,
    defaultBaseUrl: 'https://api.parallel.ai',
    description: 'Parallel 搜索 API，面向 Agent 场景', docsUrl: 'https://platform.parallel.ai/',
    group: 'global', supportsBaseUrl: false, keyPlaceholder: 'API Key',
  },
  {
    id: 'sofya', name: 'Sofya', type: 'search', requiresKey: true,
    defaultBaseUrl: 'https://sofya.co',
    description: 'Sofya 网页搜索 API，站点与日期约束可原生下推', docsUrl: 'https://sofya.co/docs',
    group: 'global', supportsBaseUrl: false, keyPlaceholder: 'API Key',
  },
  {
    id: 'keenable', name: 'Keenable', type: 'search', requiresKey: false, keyOptional: true,
    defaultBaseUrl: 'https://api.keenable.ai',
    description: 'Keenable 搜索 API，未配 Key 时走公共端点，配置 Key 可提升额度', docsUrl: 'https://docs.keenable.ai/api-reference/search',
    group: 'global', supportsBaseUrl: false, keyPlaceholder: '可选 API Key',
  },
  {
    id: 'ollama', name: 'Ollama', type: 'search', requiresKey: false,
    defaultBaseUrl: 'http://localhost:11434',
    description: '本地 Ollama 联网搜索接口，数据不出本机', docsUrl: 'https://docs.ollama.com/api/web-search',
    group: 'self-hosted', supportsBaseUrl: true, keyPlaceholder: '无需 Key',
  },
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
    const baseUrl = values[`provider.${provider.id}.baseUrl`];
    return {
      ...provider,
      ...(apiKey !== undefined ? { apiKey: String(apiKey) } : {}),
      ...(enabled !== undefined ? { enabled: enabled === true } : {}),
      ...(baseUrl !== undefined ? { baseUrl: String(baseUrl) } : {}),
    };
  });
}
