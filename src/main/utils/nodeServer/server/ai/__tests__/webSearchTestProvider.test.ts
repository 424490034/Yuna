// info 网页搜索源连接测试 handler 单元测试
// info 覆盖成功、失败脱敏、超时、缺少 Key 四条路径

import { runEngineSearch } from '../../../../ai/tools/websearch/engine';
import { resolveEngineConfig } from '../../../../ai/tools/openclaw/web/configRuntime';
import { testProviderHandler, TEST_PROVIDER_TIMEOUT_MS } from '../webSearch';

// info 引擎与运行时配置替身，避免触发真实网络与数据库
jest.mock('../../../../ai/tools/websearch/engine', () => ({
  runEngineSearch: jest.fn(),
}));

jest.mock('../../../../ai/tools/openclaw/web/configRuntime', () => ({
  resolveEngineConfig: jest.fn(),
}));

jest.mock('../../../../ai/tools/openclaw/web/WebSearchService', () => ({
  setProviderOverrides: jest.fn(),
  setExecutionConfig: jest.fn(),
  primeWebSearchConfigCache: jest.fn(),
}));

// info 引擎 mock 引用
const runEngineSearchMock = runEngineSearch as jest.MockedFunction<typeof runEngineSearch>;
// info 运行时配置 mock 引用
const resolveEngineConfigMock = resolveEngineConfig as jest.MockedFunction<typeof resolveEngineConfig>;

// info 构造请求体
function makeRequest(body: Record<string, unknown>) {
  return { requestBody: { body } };
}

describe('testProviderHandler 搜索源连接测试', () => {
  // info 每个用例重置 mock 并给出空库内配置
  beforeEach(() => {
    jest.clearAllMocks();
    resolveEngineConfigMock.mockResolvedValue({ keysByProvider: {} });
  });

  // info 成功路径：显式 Key/Base URL 生效并返回样例
  it('成功时返回耗时与首条样例', async () => {
    runEngineSearchMock.mockResolvedValue({
      providerId: 'brave',
      results: [{ title: 'Example', url: 'https://example.com', content: 'c', sourceInput: 'q' }],
      failures: [],
    });

    const result = await testProviderHandler(
      makeRequest({ providerId: 'brave', apiKey: 'BSA-secret-1234', baseUrl: 'https://custom.example' }),
    );

    expect(result.data.ok).toBe(true);
    expect(result.data.latencyMs).toBeGreaterThanOrEqual(0);
    expect(result.data.sample).toEqual({ title: 'Example', url: 'https://example.com' });
    expect(runEngineSearchMock).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: 'brave',
        count: 1,
        config: expect.objectContaining({
          timeoutMs: TEST_PROVIDER_TIMEOUT_MS,
          keysByProvider: { brave: 'BSA-secret-1234' },
          baseUrlByProvider: { brave: 'https://custom.example' },
        }),
      }),
    );
  });

  // info 失败路径：错误信息不得回显完整 Key
  it('失败时返回脱敏错误', async () => {
    const secret = 'sk-supersecretvalue1234';
    runEngineSearchMock.mockResolvedValue({
      providerId: '',
      results: [],
      failures: [{ providerId: 'brave', message: `HTTP 401: invalid key ${secret}` }],
    });

    const result = await testProviderHandler(makeRequest({ providerId: 'brave', apiKey: secret }));

    expect(result.data.ok).toBe(false);
    expect(result.data.error).toBeDefined();
    expect(result.data.error).not.toContain(secret);
    expect(result.data.error).toContain('***');
  });

  // info 超时路径：20 秒后中止并返回超时提示
  it('超时返回明确提示', async () => {
    jest.useFakeTimers();
    runEngineSearchMock.mockImplementation(() => new Promise(() => undefined));

    const pending = testProviderHandler(makeRequest({ providerId: 'brave', apiKey: 'BSA-secret-1234' }));
    await jest.advanceTimersByTimeAsync(TEST_PROVIDER_TIMEOUT_MS);
    const result = await pending;

    expect(result.data.ok).toBe(false);
    expect(result.data.error).toBe('测试超时（20 秒）');
    jest.useRealTimers();
  });

  // info Keenable 无 Key 时不得按预设拦截，应交给引擎验证公共端点
  it('Keenable 无 Key 时调用引擎验证公共端点', async () => {
    runEngineSearchMock.mockResolvedValue({
      providerId: 'keenable',
      results: [{ title: 'Public', url: 'https://example.com/public', content: 'c', sourceInput: 'q' }],
      failures: [],
    });

    const result = await testProviderHandler(makeRequest({ providerId: 'keenable' }));

    expect(result.data.ok).toBe(true);
    expect(runEngineSearchMock).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: 'keenable',
        config: expect.objectContaining({ keysByProvider: {} }),
      }),
    );
  });

  // info 缺 Key 路径：需要 Key 的源直接拒绝且不调用引擎
  it('缺少 API Key 时直接返回提示', async () => {
    const result = await testProviderHandler(makeRequest({ providerId: 'tavily' }));

    expect(result.data.ok).toBe(false);
    expect(result.data.error).toBe('需要 API Key');
    expect(runEngineSearchMock).not.toHaveBeenCalled();
  });
});
