/**
 * Bing 免费搜索源测试 — 结果块解析与跳转链接解码（无真实网络）
 * @jest-environment node
 */
import { BingProvider, parseBing } from '../bing';

// Bing 包裹跳转参数（a1 + base64url）
const WRAPPED_PARAM = `a1${Buffer.from('https://example.com/wrapped?x=1&y=2').toString('base64url')}`;

// Bing 结果页 fixture（包裹跳转 + 直链 + 缺字段 + 解码失败）
const FIXTURE = [
  '<ol id="b_results">',
  '  <li class="b_algo" data-id iid=SERP.1>',
  `    <h2><a href="https://www.bing.com/ck/a?!&&p=abc&u=${WRAPPED_PARAM}&ntb=1"><strong>Wrapped</strong> Title</a></h2>`,
  '    <div class="b_caption"><p>Wrapped snippet</p></div>',
  '  </li>',
  '  <li class="b_algo" data-id iid=SERP.2>',
  '    <h2><a href="https://example.org/direct?a=1&amp;b=2">Direct Title</a></h2>',
  '    <p>Direct snippet</p>',
  '  </li>',
  '  <li class="b_algo" data-id iid=SERP.3>',
  '    <h2><a>Missing Href</a></h2>',
  '  </li>',
  '  <li class="b_algo" data-id iid=SERP.4>',
  '    <h2><a href="https://www.bing.com/ck/a?u=a1!!!invalid">Bad Wrap</a></h2>',
  '  </li>',
  '  <li class="b_algo" data-id iid=SERP.5>',
  '    <h2><a href="https://example.net/empty"></a></h2>',
  '  </li>',
  '</ol>',
].join('\n');

// 构造最小 ParsedSearchRequest
function makeParsed(query: string, count: number) {
  return {
    query,
    parsed: { raw: query, text: query, terms: [], sites: [], excludedSites: [], hasDirectives: false },
    sites: [],
    excludedSites: [],
    count,
    timeoutMs: 5000,
  };
}

describe('BingProvider', () => {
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
    jest.restoreAllMocks();
  });

  it('元信息正确（无 Key 免费源）', () => {
    const provider = new BingProvider();
    expect(provider.id).toBe('bing');
    expect(provider.label).toBe('Bing');
    expect(provider.requiresKey).toBe(false);
  });

  it('解析包裹跳转与直链，跳过缺字段与解码失败项', async () => {
    fetchMock.mockResolvedValue(new Response(FIXTURE, { status: 200 }));
    const results = await new BingProvider().search(makeParsed('opencode', 5));
    expect(results).toHaveLength(2);
    expect(results[0]).toEqual({
      title: 'Wrapped Title',
      url: 'https://example.com/wrapped?x=1&y=2',
      content: 'Wrapped snippet',
      sourceInput: 'opencode',
    });
    expect(results[1]).toEqual({
      title: 'Direct Title',
      url: 'https://example.org/direct?a=1&b=2',
      content: 'Direct snippet',
      sourceInput: 'opencode',
    });
  });

  it('结果数量受 count 截断', async () => {
    fetchMock.mockResolvedValue(new Response(FIXTURE, { status: 200 }));
    const results = await new BingProvider().search(makeParsed('opencode', 1));
    expect(results).toHaveLength(1);
    expect(results[0]?.url).toBe('https://example.com/wrapped?x=1&y=2');
  });

  it('空页返回空数组并打印一次日志', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    fetchMock.mockResolvedValue(new Response('<html><body>无结果</body></html>', { status: 200 }));
    const results = await new BingProvider().search(makeParsed('opencode', 5));
    expect(results).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('解析器对非结果页返回空数组', () => {
    expect(parseBing('<div class="result">not bing</div>')).toEqual([]);
  });

  it('非 200 抛出带状态码错误', async () => {
    fetchMock.mockResolvedValue(new Response('blocked', { status: 503 }));
    await expect(new BingProvider().search(makeParsed('opencode', 5))).rejects.toThrow('HTTP 503');
  });
});
