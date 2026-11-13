/**
 * 调度引擎测试 — 候选链规划、顺序降级与聚合错误（fetch 注入 mock，无真实网络）
 * @jest-environment node
 */
import { planCandidateIds, runEngineSearch, assertEngineOutcome, type EngineConfig } from '../engine';
import { PROVIDER_IDS, PROVIDER_LOADERS, isRegisteredProviderId } from '../providers/registry';

// 构造引擎配置
function makeConfig(overrides?: Partial<EngineConfig>): EngineConfig {
  return {
    keysByProvider: overrides?.keysByProvider ?? {},
    baseUrlByProvider: overrides?.baseUrlByProvider,
    timeoutMs: overrides?.timeoutMs ?? 5000,
    excludeDomains: overrides?.excludeDomains,
  };
}

describe('planCandidateIds 候选链规划', () => {
  it('显式指定源时仅返回该源', () => {
    expect(planCandidateIds('tavily', makeConfig({ keysByProvider: { tavily: 'k' } }))).toEqual(['tavily']);
  });

  it('已配 Key 源在前，免费链兜底', () => {
    const plan = planCandidateIds(undefined, makeConfig({ keysByProvider: { deepseek: 'k1', brave: 'k2' } }));
    expect(plan).toEqual(['deepseek', 'brave', 'duckduckgo', 'bing', 'startpage', 'mojeek', 'ecosia']);
  });

  it('无 Key 时仅免费链', () => {
    expect(planCandidateIds(undefined, makeConfig())).toEqual(['duckduckgo', 'bing', 'startpage', 'mojeek', 'ecosia']);
  });

  it('HN 限定查询把内置 HN 源置于候选链首位', () => {
    const plan = planCandidateIds(undefined, makeConfig({ keysByProvider: { brave: 'k' } }), [
      'news.ycombinator.com',
      'news.ycombinator.com/item',
    ]);
    expect(plan).toEqual([
      'hackernews',
      'brave',
      'duckduckgo',
      'bing',
      'startpage',
      'mojeek',
      'ecosia',
    ]);
  });

  it('混合站点的查询不触发 HN 优先', () => {
    const plan = planCandidateIds(undefined, makeConfig(), ['news.ycombinator.com', 'github.com']);
    expect(plan).toEqual(['duckduckgo', 'bing', 'startpage', 'mojeek', 'ecosia']);
  });

  it('显式指定源优先于 HN 限定', () => {
    expect(planCandidateIds('brave', makeConfig({ keysByProvider: { brave: 'k' } }), ['news.ycombinator.com'])).toEqual([
      'brave',
    ]);
  });
});

describe('runEngineSearch 顺序降级', () => {
  // 每个 case 重建 fetch mock
  let originalFetch: typeof globalThis.fetch;
  const fetchMock = jest.fn();

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    fetchMock.mockReset();
  });

  it('免费链首选 duckduckgo 成功时直接返回', async () => {
    // info DDG HTML fixture（result__a 标题锚结构）
    const fixture = [
      '<a class="result__a" href="https://example.com/hit">Hit Title</a>',
      '<a class="result__snippet">Hit snippet</a>',
    ].join('');
    fetchMock.mockResolvedValue(new Response(fixture, { status: 200 }));
    const outcome = await runEngineSearch({ query: 'test', count: 5, config: makeConfig() });
    expect(outcome.providerId).toBe('duckduckgo');
    expect(outcome.results[0]?.title).toBe('Hit Title');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('HN 限定查询优先请求 HN Search API', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.origin + url.pathname === 'https://hn.algolia.com/api/v1/search') {
        const kind = url.searchParams.get('tags');
        const hits = kind === 'story' ? [{ objectID: '1', title: 'HN story' }] : [];
        return new Response(JSON.stringify({ hits }), { status: 200 });
      }
      throw new Error(`unexpected url: ${String(input)}`);
    });
    const outcome = await runEngineSearch({
      query: 'tern site:news.ycombinator.com',
      config: makeConfig({ keysByProvider: { brave: 'k' } }),
    });
    expect(outcome.providerId).toBe('hackernews');
    expect(outcome.results[0]?.url).toBe('https://news.ycombinator.com/item?id=1');
  });

  it('显式选择 HN 源时只走 HN API', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const kind = url.searchParams.get('tags');
      const hits = kind === 'story' ? [{ objectID: '7', title: 'Explicit HN' }] : [];
      return new Response(JSON.stringify({ hits }), { status: 200 });
    });
    const outcome = await runEngineSearch({ query: 'tern', providerId: 'hackernews', config: makeConfig() });
    expect(outcome.providerId).toBe('hackernews');
    expect(outcome.results[0]?.url).toBe('https://news.ycombinator.com/item?id=7');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('HN 请求失败后按既有顺序降级到免费链', async () => {
    const ddgFixture = '<a class="result__a" href="https://news.ycombinator.com/item?id=99">Free</a>';
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('https://hn.algolia.com/api/v1/search')) {
        return new Response('rate limited', { status: 429 });
      }
      return new Response(ddgFixture, { status: 200 });
    });
    const outcome = await runEngineSearch({ query: 'tern site:news.ycombinator.com', config: makeConfig() });
    expect(outcome.providerId).toBe('duckduckgo');
    expect(outcome.failures[0]?.providerId).toBe('hackernews');
  });

  it('非 HN 站点限定不请求 HN Search API', async () => {
    const ddgFixture = '<a class="result__a" href="https://github.com/example/free">Free</a>';
    fetchMock.mockResolvedValue(new Response(ddgFixture, { status: 200 }));
    const outcome = await runEngineSearch({ query: 'tern site:github.com', config: makeConfig() });
    expect(outcome.providerId).toBe('duckduckgo');
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('hn.algolia.com'))).toBe(false);
  });

  it('duckduckgo 失败后降级到 bing 命中即停止', async () => {
    const bingFixture = [
      '<li class="b_algo"><h2><a href="https://example.com/bing">Bing Title</a></h2>',
      '<div class="b_caption"><p>Bing snippet</p></div></li>',
    ].join('');
    fetchMock
      .mockResolvedValueOnce(new Response('blocked', { status: 403 }))
      .mockResolvedValueOnce(new Response(bingFixture, { status: 200 }));
    const outcome = await runEngineSearch({ query: 'test', count: 5, config: makeConfig() });
    expect(outcome.providerId).toBe('bing');
    expect(outcome.results[0]?.title).toBe('Bing Title');
    expect(outcome.failures.map((f) => f.providerId)).toEqual(['duckduckgo']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('bing 失败后继续降级到 startpage', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('blocked', { status: 403 }))
      .mockResolvedValueOnce(new Response('boom', { status: 500 }))
      .mockResolvedValueOnce(
        new Response(
          '<div class="result"><a class="result-link" href="https://example.com/sp">SP Title</a></div>',
          { status: 200 },
        ),
      );
    const outcome = await runEngineSearch({ query: 'test', count: 5, config: makeConfig() });
    expect(outcome.providerId).toBe('startpage');
    expect(outcome.results[0]?.title).toBe('SP Title');
    expect(outcome.failures.map((f) => f.providerId)).toEqual(['duckduckgo', 'bing']);
  });

  it('全链失败返回聚合错误记录', async () => {
    fetchMock.mockResolvedValue(new Response('nope', { status: 500 }));
    const outcome = await runEngineSearch({ query: 'test', count: 5, config: makeConfig() });
    expect(outcome.results).toHaveLength(0);
    expect(outcome.failures.length).toBe(5);
  });

  it('count 缺省为 5', async () => {
    const fixture = Array.from({ length: 8 }, (_, i) => `<a class="result__a" href="https://example.com/${i}">T${i}</a>`).join('');
    fetchMock.mockResolvedValue(new Response(fixture, { status: 200 }));
    const outcome = await runEngineSearch({ query: 'test', config: makeConfig() });
    expect(outcome.results.length).toBe(5);
  });

  it('显式源失败时只走该源，不降级到免费链', async () => {
    fetchMock.mockResolvedValue(new Response('boom', { status: 500 }));
    const outcome = await runEngineSearch({
      query: 'test',
      providerId: 'deepseek',
      config: makeConfig({ keysByProvider: { deepseek: 'k' } }),
    });
    expect(outcome.results).toHaveLength(0);
    expect(outcome.failures.map((f) => f.providerId)).toEqual(['deepseek']);
    // info 仅命中显式源一次，未触发免费链
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('显式源缺 Key 时返回该源错误而非静默降级', async () => {
    const outcome = await runEngineSearch({
      query: 'test',
      providerId: 'deepseek',
      config: makeConfig(),
    });
    expect(outcome.failures).toEqual([{ providerId: 'deepseek', message: '未配置 API Key' }]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(() => assertEngineOutcome(outcome)).toThrow('deepseek: 未配置 API Key');
  });

  it('excludeDomains 过滤主域及其子域', async () => {
    const fixture = [
      '<a class="result__a" href="https://example.com/a">A</a>',
      '<a class="result__a" href="https://docs.example.com/b">B</a>',
      '<a class="result__a" href="https://other.org/c">C</a>',
    ].join('');
    fetchMock.mockResolvedValue(new Response(fixture, { status: 200 }));
    const outcome = await runEngineSearch({
      query: 'test',
      config: makeConfig({ excludeDomains: ['example.com'] }),
    });
    expect(outcome.results.map((item) => item.url)).toEqual(['https://other.org/c']);
  });
});

describe('源注册表派生', () => {
  it('引擎源集合与加载器表完全一致', () => {
    expect([...PROVIDER_IDS].sort()).toEqual(Object.keys(PROVIDER_LOADERS).sort());
    expect(isRegisteredProviderId('deepseek')).toBe(true);
    expect(isRegisteredProviderId('jina-reader')).toBe(false);
  });
});

describe('assertEngineOutcome 断言', () => {
  it('全失败时抛出聚合错误', () => {
    expect(() =>
      assertEngineOutcome({ providerId: '', results: [], failures: [{ providerId: 'a', message: 'x' }] }),
    ).toThrow('Web search failed');
  });

  it('有结果时原样返回', () => {
    const outcome = { providerId: 'a', results: [{ title: 't', url: 'u', content: 'c', sourceInput: 'q' }], failures: [] };
    expect(assertEngineOutcome(outcome)).toBe(outcome);
  });
});