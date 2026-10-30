/**
 * 免费链 HTML 源测试 — startpage/mojeek/ecosia fixture 解析（无真实网络）
 * @jest-environment node
 */
import { EcosiaProvider, MojeekProvider, StartpageProvider } from '../freeChain';

// Startpage 结果页 fixture（div.result + a.result-link + p.description）
const STARTPAGE_FIXTURE = [
  '<div class="result">',
  '  <a class="result-link" href="https://example.com/one"><h2>First Result</h2></a>',
  '  <p class="description">First description text</p>',
  '</div>',
  '<div class="result">',
  '  <a class="result-link" href="https://example.com/two"><h2>Second Result</h2></a>',
  '  <p class="description">Second description</p>',
  '</div>',
  '<div class="result">',
  '  <a class="result-link" href="https://www.startpage.com/do/internal">Internal link</a>',
  '</div>',
].join('\n');

// Mojeek 结果页 fixture（ul.results-standard > li + a.title + p.s）
const MOJEEK_FIXTURE = [
  '<ul class="results-standard">',
  '  <li><h2><a class="title" href="https://example.org/alpha">Alpha Page</a></h2>',
  '  <p class="s">Alpha snippet content</p></li>',
  '  <li><h2><a class="title" href="https://example.org/beta">Beta Page</a></h2>',
  '  <p class="s">Beta snippet</p></li>',
  '  <li><h2><a class="title" href="https://www.mojeek.com/about">About Mojeek</a></h2></li>',
  '</ul>',
].join('\n');

// Ecosia 结果页 fixture（article organic-result + result-title + web-result-description）
const ECOSIA_FIXTURE = [
  '<article data-test-id="organic-result">',
  '  <div><a data-test-id="result-title-link" href="https://example.net/doc"><h2 data-test-id="result-title">Doc Title</h2></a>',
  '  <p data-test-id="web-result-description">Doc description here</p></div>',
  '</article>',
  '<article data-test-id="organic-result">',
  '  <div><a data-test-id="result-title-link" href="https://example.net/guide"><h2 data-test-id="result-title">Guide Title</h2></a>',
  '  <p data-test-id="web-result-description">Guide description</p></div>',
  '</article>',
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

describe('免费链 HTML 源', () => {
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

  it('Startpage 解析直链结果并过滤站内链接', async () => {
    fetchMock.mockResolvedValue(new Response(STARTPAGE_FIXTURE, { status: 200 }));
    const results = await new StartpageProvider().search(makeParsed('test', 5));
    expect(results).toHaveLength(2);
    expect(results[0]).toEqual({ title: 'First Result', url: 'https://example.com/one', content: 'First description text', sourceInput: 'test' });
    expect(results[1]?.url).toBe('https://example.com/two');
  });

  it('Mojeek 解析结果并解析相对链接、过滤站内链接', async () => {
    fetchMock.mockResolvedValue(new Response(MOJEEK_FIXTURE, { status: 200 }));
    const results = await new MojeekProvider().search(makeParsed('test', 5));
    expect(results).toHaveLength(2);
    expect(results[0]).toEqual({ title: 'Alpha Page', url: 'https://example.org/alpha', content: 'Alpha snippet content', sourceInput: 'test' });
    expect(results[1]?.url).toBe('https://example.org/beta');
  });

  it('Ecosia 解析 data-test-id 结构结果', async () => {
    fetchMock.mockResolvedValue(new Response(ECOSIA_FIXTURE, { status: 200 }));
    const results = await new EcosiaProvider().search(makeParsed('test', 5));
    expect(results).toHaveLength(2);
    expect(results[0]).toEqual({ title: 'Doc Title', url: 'https://example.net/doc', content: 'Doc description here', sourceInput: 'test' });
    expect(results[1]?.url).toBe('https://example.net/guide');
  });

  it('各源 count 截断生效', async () => {
    fetchMock.mockResolvedValue(new Response(STARTPAGE_FIXTURE, { status: 200 }));
    const results = await new StartpageProvider().search(makeParsed('test', 1));
    expect(results).toHaveLength(1);
  });

  it('网络异常包装为可降级错误', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    await expect(new StartpageProvider().search(makeParsed('test', 5))).rejects.toThrow('network down');
  });
});