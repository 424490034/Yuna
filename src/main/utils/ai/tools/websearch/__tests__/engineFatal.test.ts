/**
 * 引擎错误分类消费测试 — fatal 直接终止，可降级错误继续换源
 * @jest-environment node
 */
import { runEngineSearch } from '../engine';
import { makeConfig } from '../providers/__tests__/helpers/extraSources';

// 免费链成功响应夹具（引擎降级到 DuckDuckGo 时命中）
const DDG_FIXTURE = '<a class="result__a" href="https://example.com/free">Free</a>';

describe('runEngineSearch 错误分类', () => {
  // 请求桩与全局 fetch 备份
  const fetchMock = jest.fn();
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    fetchMock.mockReset();
  });

  // 鉴权/限流/额度错误统一走可降级路径
  it.each([429, 402])('Keenable 返回 %i 时降级到免费链', async (status) => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('api.keenable.ai')) {
        return new Response(JSON.stringify({ detail: 'retriable' }), { status });
      }
      return new Response(DDG_FIXTURE, { status: 200 });
    });

    const outcome = await runEngineSearch({
      query: 'bun',
      config: makeConfig({ keysByProvider: { keenable: 'k' } }),
    });

    expect(outcome.providerId).toBe('duckduckgo');
    expect(outcome.failures[0]).toMatchObject({ providerId: 'keenable' });
  });

  // 参数错误属于 fatal，必须直接抛出且不再尝试其他源
  it('Keenable 返回 400 时直接抛出致命错误', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ detail: 'bad request' }), { status: 400 }));

    await expect(
      runEngineSearch({
        query: 'bun',
        config: makeConfig({ keysByProvider: { keenable: 'k' } }),
      }),
    ).rejects.toMatchObject({ providerId: 'keenable', kind: 'fatal', status: 400 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
