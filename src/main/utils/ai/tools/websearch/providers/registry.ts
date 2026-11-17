/**
 * 搜索源注册表
 * 汇总全部源的惰性加载器与元数据（含中文桥接、Key 源、免费链、本地实例源）
 */
import type { SearchProvider } from './types';

// 源加载器（惰性加载：仅在被选中时 import 对应模块）
type ProviderLoader = () => Promise<SearchProvider>;

// 源注册表（id → 惰性加载器；顺序即默认候选顺序）
export const PROVIDER_LOADERS: Record<string, ProviderLoader> = {
  // 中文桥接（复用旧 Provider HTTP 逻辑）
  zhipu: () => import('./chineseBridges').then((m) => new m.ZhipuBridgeProvider()),
  bocha: () => import('./chineseBridges').then((m) => new m.BochaBridgeProvider()),
  querit: () => import('./chineseBridges').then((m) => new m.QueritBridgeProvider()),
  // Key 源
  deepseek: () => import('./deepseekBridge').then((m) => new m.DeepseekSearchProvider()),
  brave: () => import('./apiSources').then((m) => new m.BraveProvider()),
  tavily: () => import('./apiSources').then((m) => new m.TavilyProvider()),
  exa: () => import('./apiSources').then((m) => new m.ExaProvider()),
  jina: () => import('./apiSources').then((m) => new m.JinaProvider()),
  kagi: () => import('./apiSourcesMore').then((m) => new m.KagiProvider()),
  firecrawl: () => import('./apiSourcesMore').then((m) => new m.FirecrawlProvider()),
  perplexity: () => import('./apiSourcesMore').then((m) => new m.PerplexityProvider()),
  zai: () => import('./instanceSources').then((m) => new m.ZaiProvider()),
  parallel: () => import('./instanceSources').then((m) => new m.ParallelProvider()),
  tinyfish: () => import('./instanceSources').then((m) => new m.TinyFishProvider()),
  synthetic: () => import('./instanceSources').then((m) => new m.SyntheticProvider()),
  // 扩展 Key 源（Sofya 必配 Key；Keenable 未配 Key 时可显式走公共端点）
  sofya: () => import('./apiSourcesExtra').then((m) => new m.SofyaProvider()),
  keenable: () => import('./apiSourcesExtra').then((m) => new m.KeenableProvider()),
  // 本地/实例源（无需 Key）
  ollama: () => import('./instanceSources').then((m) => new m.OllamaProvider()),
  searxng: () => import('./instanceSources').then((m) => new m.SearxngProvider()),
  google: () => import('./instanceSources').then((m) => new m.GoogleProvider()),
  // 免费链（无需 Key，默认启用）
  duckduckgo: () => import('../scrapers/duckduckgo').then((m) => new m.DuckDuckGoProvider()),
  bing: () => import('../scrapers/bing').then((m) => new m.BingProvider()),
  startpage: () => import('../scrapers/freeChain').then((m) => new m.StartpageProvider()),
  mojeek: () => import('../scrapers/freeChain').then((m) => new m.MojeekProvider()),
  ecosia: () => import('../scrapers/freeChain').then((m) => new m.EcosiaProvider()),
  // 垂直站点源（无需 Key，HN 限定查询时优先启用，不进入免费链）
  hackernews: () => import('./hackernews').then((m) => new m.HackerNewsProvider()),
};

// 已注册源 ID 集合（由加载器表派生，避免双写漂移）
export const PROVIDER_IDS: ReadonlySet<string> = new Set(Object.keys(PROVIDER_LOADERS));

// 判断是否为已注册搜索源
export function isRegisteredProviderId(id: string): boolean {
  return PROVIDER_IDS.has(id);
}

// 免费链顺序（无 Key 源的默认降级链）
export const FREE_CHAIN_IDS = ['duckduckgo', 'bing', 'startpage', 'mojeek', 'ecosia'] as const;

// 需要实例地址的源（baseUrl 缺失时不可用）
export const BASE_URL_REQUIRED_IDS = new Set(['searxng', 'google']);

// 源实例缓存（进程级，避免重复构造）
const providerCache = new Map<string, Promise<SearchProvider>>();

// 按需加载源实例（带缓存）
export function loadProvider(id: string): Promise<SearchProvider> {
  const cached = providerCache.get(id);
  if (cached) return cached;
  const loader = PROVIDER_LOADERS[id];
  if (!loader) {
    return Promise.reject(new Error(`未知的搜索源: ${id}`));
  }
  const instance = loader();
  providerCache.set(id, instance);
  return instance;
}
