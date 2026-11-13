/**
 * Sofya 搜索源测试：请求映射、结果归一、错误分类与数量裁剪
 * @jest-environment node
 */
import { ProviderSearchError } from '../types';
import { SofyaProvider } from '../apiSourcesExtra';
import {
  SOFYA_RESULTS,
  makeFetch,
  makeRequest,
  type Captured,
} from './helpers/extraSources';

describe('Sofya 搜索源', () => {
  // 每个用例替换全局 fetch
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('使用 Bearer 鉴权并以 snippets 深度请求', async () => {
    const captured: Captured[] = [];
    globalThis.fetch = makeFetch(captured, SOFYA_RESULTS);

    const results = await new SofyaProvider().search(
      makeRequest('bun runtime release notes', { apiKey: 'sofya-key', count: 10 }),
    );

    expect(captured).toHaveLength(1);
    expect(captured[0].url).toBe('https://sofya.co/v1/search');
    expect(captured[0].headers.authorization).toBe('Bearer sofya-key');
    expect(captured[0].body).toEqual({ query: 'bun runtime release notes', search_depth: 'snippets', max_results: 10 });
    expect(captured[0].hasSignal).toBe(true);
    expect(results).toHaveLength(2);
  });

  it('归一结果：去重、丢弃非 http、空标题回退 URL、空白折叠', async () => {
    globalThis.fetch = makeFetch([], SOFYA_RESULTS);

    const results = await new SofyaProvider().search(makeRequest('bun', { apiKey: 'k', count: 10 }));

    expect(results[0]).toEqual({
      title: 'Bun v1.4.3',
      url: 'https://bun.com/blog/bun-v1.4.3',
      content: 'Fixes 166 issues, addressing 122.',
      sourceInput: 'bun',
    });
    expect(results[1].title).toBe('https://bun.com/docs');
    expect(results[1].content).toBe('');
  });

  it('把站点与日期约束下推为原生字段', async () => {
    const captured: Captured[] = [];
    globalThis.fetch = makeFetch(captured, SOFYA_RESULTS);

    await new SofyaProvider().search(
      makeRequest('"error handling" rust -unsafe site:github.com -site:reddit.com after:2025-01-01 before:2026-01-01', {
        apiKey: 'k',
      }),
    );

    expect(captured[0].body).toEqual({
      query: '"error handling" rust -unsafe',
      search_depth: 'snippets',
      max_results: 5,
      include_domains: ['github.com'],
      exclude_domains: ['reddit.com'],
      freshness: '2025-01-01:2026-01-01',
    });
  });

  it('开放日期边界补齐闭合区间', async () => {
    const captured: Captured[] = [];
    globalThis.fetch = makeFetch(captured, SOFYA_RESULTS);

    await new SofyaProvider().search(makeRequest('bun after:2025-01-01', { apiKey: 'k' }));

    expect(captured[0].body.freshness).toBe(`2025-01-01:${new Date().toISOString().slice(0, 10)}`);
  });

  it('纯站点查询不把算子当作关键词', async () => {
    const captured: Captured[] = [];
    globalThis.fetch = makeFetch(captured, SOFYA_RESULTS);

    await new SofyaProvider().search(makeRequest('site:github.com site:docs.rs', { apiKey: 'k' }));

    expect(captured[0].body.query).toBe('github.com docs.rs');
  });

  it('仅日期查询抛致命错误且不发请求', async () => {
    const captured: Captured[] = [];
    globalThis.fetch = makeFetch(captured, SOFYA_RESULTS);

    const task = new SofyaProvider().search(makeRequest('after:2025-01-01', { apiKey: 'k' }));

    await expect(task).rejects.toBeInstanceOf(ProviderSearchError);
    await expect(task).rejects.toMatchObject({ providerId: 'sofya', kind: 'fatal' });
    expect(captured).toHaveLength(0);
  });

  it('限流响应归类为可降级错误', async () => {
    globalThis.fetch = makeFetch([], { detail: 'rate limited' }, 429);

    await expect(new SofyaProvider().search(makeRequest('bun', { apiKey: 'k' }))).rejects.toMatchObject({
      providerId: 'sofya',
      kind: 'retriable',
      status: 429,
    });
  });

  it('响应结构异常归为致命错误', async () => {
    globalThis.fetch = makeFetch([], { results: 'nope' });

    await expect(new SofyaProvider().search(makeRequest('bun', { apiKey: 'k' }))).rejects.toMatchObject({
      providerId: 'sofya',
      kind: 'fatal',
    });
  });

  it('结果数量上限压到 20', async () => {
    const captured: Captured[] = [];
    globalThis.fetch = makeFetch(captured, SOFYA_RESULTS);

    await new SofyaProvider().search(makeRequest('bun', { apiKey: 'k', count: 500 }));

    expect(captured[0].body.max_results).toBe(20);
  });
});
