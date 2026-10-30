/**
 * DuckDuckGo 免费链搜索源测试 — HTML fixture 解析（无真实网络）
 * @jest-environment node
 */
import { DuckDuckGoProvider } from '../duckduckgo';

// 构造 DDG HTML 结果页 fixture（两条结果 + 一条广告行）
const FIXTURE = [
  '<div class="result results_links web-result">',
  '  <h2 class="result__title">',
  '    <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa&amp;rut=abc">Example <b>Title</b> A</a>',
  '  </h2>',
  '  <a class="result__snippet" href="#">First <b>snippet</b> text here</a>',
  '</div>',
  '<div class="result results_links web-result">',
  '  <h2 class="result__title">',
  '    <a rel="nofollow" class="result__a" href="https://example.org/b">Second Title</a>',
  '  </h2>',
  '  <a class="result__snippet" href="#">Second snippet</a>',
  '</div>',
  '<div class="result result--ad">',
  '  <a class="result__a" href="https://ad.example/c">Ad Title</a>',
  '</div>',
].join('\n');

describe('DuckDuckGoProvider', () => {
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

  it('元信息正确（无 Key 免费源）', () => {
    const provider = new DuckDuckGoProvider();
    expect(provider.id).toBe('duckduckgo');
    expect(provider.requiresKey).toBe(false);
  });

  it('解析标题/URL/摘要并还原 uddg 包裹链接', async () => {
    fetchMock.mockResolvedValue(new Response(FIXTURE, { status: 200 }));
    const provider = new DuckDuckGoProvider();
    const results = await provider.search({
      query: 'example',
      parsed: { raw: 'example', text: 'example', terms: [], sites: [], excludedSites: [], hasDirectives: false },
      sites: [],
      excludedSites: [],
      count: 5,
      timeoutMs: 5000,
    });
    expect(results).toHaveLength(3);
    expect(results[0]).toEqual({
      title: 'Example Title A',
      url: 'https://example.com/a',
      content: 'First snippet text here',
      sourceInput: 'example',
    });
    expect(results[1]?.url).toBe('https://example.org/b');
  });

  it('结果数量受 count 截断', async () => {
    fetchMock.mockResolvedValue(new Response(FIXTURE, { status: 200 }));
    const provider = new DuckDuckGoProvider();
    const results = await provider.search({
      query: 'example',
      parsed: { raw: 'example', text: 'example', terms: [], sites: [], excludedSites: [], hasDirectives: false },
      sites: [],
      excludedSites: [],
      count: 2,
      timeoutMs: 5000,
    });
    expect(results).toHaveLength(2);
  });

  it('HTTP 403 归类为可降级错误', async () => {
    fetchMock.mockResolvedValue(new Response('blocked', { status: 403 }));
    const provider = new DuckDuckGoProvider();
    await expect(
      provider.search({
        query: 'example',
        parsed: { raw: 'example', text: 'example', terms: [], sites: [], excludedSites: [], hasDirectives: false },
        sites: [],
        excludedSites: [],
        count: 5,
        timeoutMs: 5000,
      }),
    ).rejects.toThrow('HTTP 403');
  });
});