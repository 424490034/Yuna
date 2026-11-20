/**
 * WebSearchService 配置解析测试
 * 覆盖库内 Key 冷启动、显式覆盖优先、缓存失效、脏抓取候选与域名过滤（无真实网络）
 * @jest-environment node
 */
import type { WebSearchStoreConfig, WebSearchProviderConfig } from '../../../../../nodeServer/store/ai/webSearch';
import {
  webSearchService,
  setProviderOverrides,
  setExecutionConfig,
  invalidateWebSearchConfigCache,
} from '../WebSearchService';
import { resolveEngineConfig, storeConfigToOverrides } from '../configRuntime';

// info 库内配置读取 mock（默认无数据库）
const mockGetConfig = jest.fn();

jest.mock('../../../../../nodeServer/store/ai/webSearch', () => ({
  WebSearchConfigStore: {
    getConfig: () => mockGetConfig(),
  },
}));

// 构造库内配置
function makeStoreConfig(providers: WebSearchProviderConfig[]): WebSearchStoreConfig {
  return {
    enabled: true,
    defaultSearchProvider: 'deepseek',
    defaultFetchProvider: 'fetch',
    providers,
  };
}

// 构造搜索提供商配置
function makeProvider(id: string, type: 'search' | 'fetch', apiKey: string): WebSearchProviderConfig {
  return { id, name: id, type, apiKey, baseUrl: '', enabled: true };
}

// 构造 DeepSeek 搜索响应
function deepseekResponse(urls: string[]): Response {
  return new Response(
    JSON.stringify({
      results: urls.map((url, index) => ({ title: `T${index}`, url, content: 'C', snippet: 'S' })),
    }),
    { status: 200 },
  );
}

describe('WebSearchService 配置解析', () => {
  let originalFetch: typeof globalThis.fetch;
  const fetchMock = jest.fn();

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;
    mockGetConfig.mockReset();
    setProviderOverrides({});
    setExecutionConfig({
      maxResults: 5,
      excludeDomains: [],
      compression: { method: 'none', cutoffLimit: 2000 },
    });
    invalidateWebSearchConfigCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    fetchMock.mockReset();
    setProviderOverrides({});
    invalidateWebSearchConfigCache();
  });

  it('冷启动直接使用库内已存 Key，无需先调用 setProviderOverrides', async () => {
    mockGetConfig.mockResolvedValue(makeStoreConfig([makeProvider('deepseek', 'search', 'store-key')]));
    fetchMock.mockResolvedValue(deepseekResponse(['https://example.com/a']));

    const response = await webSearchService.searchKeywords({
      keywords: ['cold start'],
      providerId: 'deepseek',
    });

    // info 请求头使用库内 Key
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer store-key');
    expect(response.providerId).toBe('deepseek');
  });

  it('显式内存覆盖优先于库内配置', async () => {
    mockGetConfig.mockResolvedValue(makeStoreConfig([makeProvider('deepseek', 'search', 'store-key')]));
    setProviderOverrides({ deepseek: { apiKeys: ['memory-key'] } });
    fetchMock.mockResolvedValue(deepseekResponse(['https://example.com/a']));

    await webSearchService.searchKeywords({ keywords: ['override'], providerId: 'deepseek' });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer memory-key');
  });

  it('缓存失效后重新读取库内配置', async () => {
    mockGetConfig
      .mockResolvedValueOnce(makeStoreConfig([makeProvider('deepseek', 'search', 'key-1')]))
      .mockResolvedValueOnce(makeStoreConfig([makeProvider('deepseek', 'search', 'key-2')]));
    fetchMock.mockImplementation(() => Promise.resolve(deepseekResponse(['https://example.com/a'])));

    await webSearchService.searchKeywords({ keywords: ['first'], providerId: 'deepseek' });
    invalidateWebSearchConfigCache();
    await webSearchService.searchKeywords({ keywords: ['second'], providerId: 'deepseek' });

    const [, firstInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    const [, secondInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect((firstInit.headers as Record<string, string>).Authorization).toBe('Bearer key-1');
    expect((secondInit.headers as Record<string, string>).Authorization).toBe('Bearer key-2');
  });

  it('抓取器 ID 不进入搜索候选，也不产生失败记录', async () => {
    mockGetConfig.mockResolvedValue(makeStoreConfig([makeProvider('jina-reader', 'fetch', 'reader-key')]));
    const engineConfig = await resolveEngineConfig();
    expect(engineConfig.keysByProvider).toEqual({});
    expect(engineConfig.baseUrlByProvider).toEqual({});

    // info 免费链成功，未因 jina-reader 未知源报错
    fetchMock.mockResolvedValue(
      new Response('<a class="result__a" href="https://example.com/free">Free</a>', { status: 200 }),
    );
    const response = await webSearchService.searchKeywords({ keywords: ['free'] });
    expect(response.providerId).toBe('duckduckgo');
    expect(response.providerIds).toBeUndefined();
  });

  it('库内配置为空对象时仍走免费链而不抛错', async () => {
    // info 历史脏配置：空对象缺 providers
    mockGetConfig.mockResolvedValue({} as WebSearchStoreConfig);
    fetchMock.mockResolvedValue(
      new Response('<a class="result__a" href="https://example.com/free">Free</a>', { status: 200 }),
    );

    const response = await webSearchService.searchKeywords({ keywords: ['legacy'] });
    expect(response.providerId).toBe('duckduckgo');
  });

  it('storeConfigToOverrides 忽略缺失 providers 的配置', () => {
    expect(storeConfigToOverrides({} as WebSearchStoreConfig)).toEqual({});
    expect(storeConfigToOverrides({ providers: null } as unknown as WebSearchStoreConfig)).toEqual({});
  });

  it('显式源缺 Key 时直接返回该源错误', async () => {
    mockGetConfig.mockResolvedValue(makeStoreConfig([]));
    await expect(
      webSearchService.searchKeywords({ keywords: ['missing'], providerId: 'tavily' }),
    ).rejects.toThrow('tavily: 未配置 API Key');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('executionConfig.excludeDomains 在新引擎过滤主域与子域', async () => {
    mockGetConfig.mockResolvedValue(makeStoreConfig([makeProvider('deepseek', 'search', 'store-key')]));
    setExecutionConfig({
      maxResults: 5,
      excludeDomains: ['example.com'],
      compression: { method: 'none', cutoffLimit: 2000 },
    });
    fetchMock.mockResolvedValue(
      deepseekResponse(['https://example.com/a', 'https://docs.example.com/b', 'https://other.org/c']),
    );

    const response = await webSearchService.searchKeywords({
      keywords: ['exclude'],
      providerId: 'deepseek',
    });

    expect(response.results.map((item) => item.url)).toEqual(['https://other.org/c']);
  });

  it('检索超时按执行配置归一化（秒转毫秒）', async () => {
    mockGetConfig.mockResolvedValue(makeStoreConfig([]));
    setExecutionConfig({
      maxResults: 5,
      excludeDomains: [],
      compression: { method: 'none', cutoffLimit: 2000 },
      timeoutSeconds: 45,
    });
    const config = await resolveEngineConfig();
    expect(config.timeoutMs).toBe(45_000);
  });

  it('执行配置未指定时读取库内超时配置', async () => {
    mockGetConfig.mockResolvedValue({ ...makeStoreConfig([]), timeoutSeconds: 90 });
    const config = await resolveEngineConfig();
    expect(config.timeoutMs).toBe(90_000);
  });

  it('部分源失败时仍返回成功结果并上报失败源详情', async () => {
    mockGetConfig.mockResolvedValue(makeStoreConfig([makeProvider('deepseek', 'search', 'store-key')]));
    fetchMock.mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes('deepseek')) {
        return Promise.resolve(new Response('upstream error', { status: 500 }));
      }
      return Promise.resolve(
        new Response('<a class="result__a" href="https://example.com/free">Free</a>', { status: 200 }),
      );
    });

    const response = await webSearchService.searchKeywords({ keywords: ['partial failure'] });

    expect(response.results.length).toBeGreaterThan(0);
    expect(response.providerId).toBe('duckduckgo');
    expect(response.failures?.some((failure) => failure.providerId === 'deepseek')).toBe(true);
    expect(response.failures?.every((failure) => failure.message.length > 0)).toBe(true);
  });
});
