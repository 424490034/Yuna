// info 联网搜索配置 API handler
import { WebSearchConfigStore, normalizeWebSearchConfig } from '../../store/ai/webSearch';
import type { WebSearchStoreConfig } from '../../store/ai/webSearch';
import {
  setProviderOverrides,
  setExecutionConfig,
  primeWebSearchConfigCache,
} from '../../../ai/tools/openclaw/web/WebSearchService';
import { resolveEngineConfig } from '../../../ai/tools/openclaw/web/configRuntime';
import { runEngineSearch, type EngineConfig } from '../../../ai/tools/websearch/engine';
import { isRegisteredProviderId } from '../../../ai/tools/websearch/providers/registry';
import { WEB_SEARCH_PROVIDER_PRESET_MAP } from '../../../../../shared/websearch/providerPresets';

// info 连接测试超时（毫秒）
export const TEST_PROVIDER_TIMEOUT_MS = 20_000;

// info 连接测试入参
export interface WebSearchTestProviderInput {
  // info 搜索源标识
  providerId: string;
  // info 本次测试使用的 API Key（缺省回退库内配置）
  apiKey?: string;
  // info 本次测试使用的接口地址（缺省回退库内配置或预设默认值）
  baseUrl?: string;
}

// info 连接测试结果
export interface WebSearchTestProviderResult {
  // info 是否测试成功
  ok: boolean;
  // info 耗时（毫秒）
  latencyMs: number;
  // info 首条结果样例
  sample?: { title: string; url: string };
  // info 失败原因（已脱敏）
  error?: string;
}

// info 测试超时错误（用于区分超时与普通失败）
class ProviderTestTimeoutError extends Error {
  constructor() {
    super('provider test timeout');
    this.name = 'ProviderTestTimeoutError';
  }
}

// info 为任务附加硬超时（到点中止请求并拒绝）
function runWithTimeout<T>(task: Promise<T>, controller: AbortController): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new ProviderTestTimeoutError());
    }, TEST_PROVIDER_TIMEOUT_MS);
    task.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

// info 脱敏错误信息（移除完整 Key 与常见 Key 形态）
function redactSecrets(text: string, secrets: readonly string[]): string {
  let output = text;
  for (const secret of secrets) {
    if (secret && secret.length >= 4) {
      output = output.split(secret).join('***');
    }
  }
  return output.replace(/\b(?:sk|tvly|fc|pplx|exa|jina|BSA|qr)-[A-Za-z0-9_-]{4,}/gi, '***');
}

// info 组装失败结果
function failResult(startedAt: number, error: string): { data: WebSearchTestProviderResult } {
  return { data: { ok: false, latencyMs: Date.now() - startedAt, error } };
}

// info 测试单个搜索源连接（显式源、单条结果、不降级）
export async function testProviderHandler({
  requestBody,
}: {
  requestBody: { body: Partial<WebSearchTestProviderInput> };
}): Promise<{ data: WebSearchTestProviderResult }> {
  const startedAt = Date.now();
  const body = requestBody?.body ?? {};
  const providerId = typeof body.providerId === 'string' ? body.providerId.trim() : '';
  const inputApiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const inputBaseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim() : '';

  if (!providerId) {
    return failResult(startedAt, '缺少搜索源标识');
  }
  if (!isRegisteredProviderId(providerId)) {
    return failResult(startedAt, '未知的搜索源');
  }

  // info 合并库内运行时配置与本次显式入参
  let engineConfig: EngineConfig = { keysByProvider: {} };
  try {
    engineConfig = await resolveEngineConfig();
  } catch {
    engineConfig = { keysByProvider: {} };
  }
  const keysByProvider: Record<string, string> = { ...engineConfig.keysByProvider };
  const baseUrlByProvider: Record<string, string> = { ...(engineConfig.baseUrlByProvider ?? {}) };
  const preset = WEB_SEARCH_PROVIDER_PRESET_MAP[providerId];
  const effectiveKey = inputApiKey || keysByProvider[providerId] || '';

  // info 需要 Key 的源在缺失 Key 时直接给出明确提示
  if (preset?.requiresKey && !effectiveKey) {
    return failResult(startedAt, '需要 API Key');
  }
  if (effectiveKey) {
    keysByProvider[providerId] = effectiveKey;
  }
  const effectiveBaseUrl = inputBaseUrl || baseUrlByProvider[providerId] || preset?.defaultBaseUrl || '';
  if (effectiveBaseUrl) {
    baseUrlByProvider[providerId] = effectiveBaseUrl;
  }

  const controller = new AbortController();
  try {
    const outcome = await runWithTimeout(
      runEngineSearch({
        query: 'web search connection test',
        providerId,
        count: 1,
        signal: controller.signal,
        config: {
          keysByProvider,
          baseUrlByProvider,
          timeoutMs: TEST_PROVIDER_TIMEOUT_MS,
          excludeDomains: [],
        },
      }),
      controller,
    );
    const latencyMs = Date.now() - startedAt;
    const first = outcome.results[0];
    if (first) {
      return { data: { ok: true, latencyMs, sample: { title: first.title, url: first.url } } };
    }
    const reason = outcome.failures[0]?.message ?? '未获取到搜索结果';
    return { data: { ok: false, latencyMs, error: redactSecrets(reason, [inputApiKey, effectiveKey]) } };
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    if (error instanceof ProviderTestTimeoutError) {
      return { data: { ok: false, latencyMs, error: '测试超时（20 秒）' } };
    }
    const message = error instanceof Error ? error.message : String(error);
    return { data: { ok: false, latencyMs, error: redactSecrets(message, [inputApiKey, effectiveKey]) } };
  }
}

// info 获取联网搜索配置
export async function getConfigHandler(): Promise<{ data: WebSearchStoreConfig }> {
  const config = await WebSearchConfigStore.getConfig();
  return { data: config };
}

// info 保存联网搜索配置
export async function saveConfigHandler({
  requestBody,
}: {
  requestBody: { body: WebSearchStoreConfig };
}): Promise<{ data: { ok: boolean } }> {
  // info 落库前归一化，保证超时等字段取值始终合法
  const config = normalizeWebSearchConfig(requestBody.body);
  await WebSearchConfigStore.saveConfig(config);

  // 保存后同步运行时缓存，避免下次搜索回读数据库
  primeWebSearchConfigCache(config);

  // 同步到 WebSearchService 运行时内存
  // 将前端配置转换为后端 providerOverrides 格式
  const overrides: Record<string, { apiKeys?: string[]; capabilities?: Record<string, { apiHost?: string }> }> = {};
  for (const provider of config.providers) {
    const override: { apiKeys?: string[]; capabilities?: Record<string, { apiHost?: string }> } = {};
    if (provider.apiKey) {
      override.apiKeys = [provider.apiKey];
    }
    if (provider.baseUrl) {
      override.capabilities = {};
      if (provider.type === 'search') {
        override.capabilities.searchKeywords = { apiHost: provider.baseUrl };
      }
      if (provider.type === 'fetch') {
        override.capabilities.fetchUrls = { apiHost: provider.baseUrl };
      }
    }
    if (Object.keys(override).length > 0) {
      overrides[provider.id] = override;
    }
  }
  setProviderOverrides(overrides);

  // 更新执行配置
  setExecutionConfig({
    maxResults: 5,
    excludeDomains: [],
    compression: { method: 'none', cutoffLimit: 2000 },
    ...(config.timeoutSeconds !== undefined ? { timeoutSeconds: config.timeoutSeconds } : {}),
  });

  return { data: { ok: true } };
}