/**
 * WebSearch 运行时配置
 * 合并库内持久化配置与显式内存覆盖，产出引擎与驱动所需配置视图
 */
import type {
  WebSearchExecutionConfig,
  WebSearchProviderId,
  WebSearchProviderOverride,
  WebSearchProviderOverrides,
} from '../../_shared/webSearchTypes';
import type { EngineConfig } from '../../websearch/engine';
import { resolveSearchTimeoutMs } from '../../websearch/timeoutCore';
import { PROVIDER_IDS } from '../../websearch/providers/registry';
import { WebSearchConfigStore } from '../../../../nodeServer/store/ai/webSearch';
import type { WebSearchStoreConfig } from '../../../../nodeServer/store/ai/webSearch';
import { aiLogger } from '../../../../logger';

// 库内配置缓存有效期（毫秒）
const STORE_CONFIG_TTL_MS = 30_000;

// 显式内存覆盖（设置页保存时写入，优先于库内配置）
let providerOverrides: WebSearchProviderOverrides = {};

// 执行配置（结果数量/域名过滤/压缩/检索超时）
let executionConfig: WebSearchExecutionConfig = {
  maxResults: 5,
  excludeDomains: [],
  compression: { method: 'none', cutoffLimit: 2000 },
};

// 库内配置缓存（短 TTL，保存时失效）
let storeConfigCache: { config: WebSearchStoreConfig; expiresAt: number } | null = null;

// 设置 Provider 覆盖配置
export function setProviderOverrides(overrides: WebSearchProviderOverrides): void {
  providerOverrides = overrides;
}

// 获取显式覆盖配置
export function getProviderOverrides(): WebSearchProviderOverrides {
  return providerOverrides;
}

// 设置执行配置
export function setExecutionConfig(config: WebSearchExecutionConfig): void {
  executionConfig = config;
}

// 获取执行配置
export function getExecutionConfig(): WebSearchExecutionConfig {
  return executionConfig;
}

// 失效库内配置缓存（保存后调用）
export function invalidateWebSearchConfigCache(): void {
  storeConfigCache = null;
}

// 用刚保存的配置预热缓存（避免保存后立刻回读数据库）
export function primeWebSearchConfigCache(config: WebSearchStoreConfig): void {
  storeConfigCache = { config, expiresAt: Date.now() + STORE_CONFIG_TTL_MS };
}

// 读取库内配置（带 TTL 缓存；读取失败时回退显式覆盖）
async function loadStoreConfig(): Promise<WebSearchStoreConfig | undefined> {
  const now = Date.now();
  if (storeConfigCache && storeConfigCache.expiresAt > now) {
    return storeConfigCache.config;
  }
  try {
    const config = await WebSearchConfigStore.getConfig();
    storeConfigCache = { config, expiresAt: now + STORE_CONFIG_TTL_MS };
    return config;
  } catch (error) {
    aiLogger.warn(
      `[webSearch] 读取库内配置失败，回退内存覆盖: ${error instanceof Error ? error.message : String(error)}`,
    );
    return undefined;
  }
}

/**
 * 库内配置 → Provider 覆盖
 * 仅保留已注册搜索源，抓取器等非搜索 ID 不进入搜索候选
 */
export function storeConfigToOverrides(config: WebSearchStoreConfig | undefined): WebSearchProviderOverrides {
  const overrides: WebSearchProviderOverrides = {};
  // 库内配置可能为历史空对象或缺失 providers，非数组时直接返回空覆盖
  const providers = config?.providers;
  if (!Array.isArray(providers)) {
    return overrides;
  }
  for (const provider of providers) {
    // 跳过结构异常的 provider 行，避免污染覆盖集合
    if (!provider || typeof provider.id !== 'string') {
      continue;
    }
    if (!PROVIDER_IDS.has(provider.id)) {
      continue;
    }
    const override: WebSearchProviderOverride = {};
    const apiKey = provider.apiKey?.trim();
    if (apiKey) {
      override.apiKeys = [apiKey];
    }
    const baseUrl = provider.baseUrl?.trim();
    if (baseUrl) {
      override.capabilities = { searchKeywords: { apiHost: baseUrl } };
    }
    if (Object.keys(override).length > 0) {
      overrides[provider.id as WebSearchProviderId] = override;
    }
  }
  return overrides;
}

// 合并覆盖：显式内存覆盖逐字段优先于库内配置
function mergeOverrides(
  stored: WebSearchProviderOverrides,
  explicit: WebSearchProviderOverrides,
): WebSearchProviderOverrides {
  const merged: WebSearchProviderOverrides = { ...stored };
  for (const [id, override] of Object.entries(explicit)) {
    const base = merged[id as WebSearchProviderId] ?? {};
    merged[id as WebSearchProviderId] = {
      ...base,
      ...override,
      capabilities: override.capabilities ?? base.capabilities,
    };
  }
  return merged;
}

// 解析生效的 Provider 覆盖（库内配置 + 显式覆盖）
export async function resolveProviderOverrides(): Promise<WebSearchProviderOverrides> {
  const storeConfig = await loadStoreConfig();
  return mergeOverrides(storeConfigToOverrides(storeConfig), providerOverrides);
}

// 由覆盖集合构造引擎配置（Key/baseUrl/超时/域名过滤）
function toEngineConfig(
  overrides: WebSearchProviderOverrides,
  timeoutSeconds?: unknown,
): EngineConfig {
  const keysByProvider: Record<string, string> = {};
  const baseUrlByProvider: Record<string, string> = {};
  for (const [id, override] of Object.entries(overrides)) {
    if (!PROVIDER_IDS.has(id)) {
      continue;
    }
    const apiKey = override?.apiKeys?.find((key) => key.trim().length > 0);
    if (apiKey) {
      keysByProvider[id] = apiKey.trim();
    }
    const baseUrl = override?.capabilities?.searchKeywords?.apiHost;
    if (baseUrl) {
      baseUrlByProvider[id] = baseUrl;
    }
  }
  return {
    keysByProvider,
    baseUrlByProvider,
    // info 显式执行配置 > 库内配置 > 缺省 60s
    timeoutMs: resolveSearchTimeoutMs(timeoutSeconds ?? executionConfig.timeoutSeconds),
    excludeDomains: executionConfig.excludeDomains,
  };
}

// 解析引擎配置（首次调用无需用户先保存即可读取库内 Key）
export async function resolveEngineConfig(): Promise<EngineConfig> {
  const storeConfig = await loadStoreConfig();
  return toEngineConfig(
    await resolveProviderOverrides(),
    executionConfig.timeoutSeconds ?? storeConfig?.timeoutSeconds,
  );
}
