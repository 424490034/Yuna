/**
 * Keenable 搜索源测试：鉴权/公共端点切换、结果归一、约束下推与错误分类
 * @jest-environment node
 */
import { KeenableProvider } from '../apiSourcesExtra';
import {
  KEENABLE_RESULTS,
  makeFetch,
  makeRequest,
  type Captured,
} from './helpers/extraSources';

describe('Keenable 搜索源', () => {
  // 每个用例替换全局 fetch
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('配置 Key 时请求带鉴权端点', async () => {
    const captured: Captured[] = [];
    globalThis.fetch = makeFetch(captured, KEENABLE_RESULTS);

    await new KeenableProvider().search(makeRequest('bun', { apiKey: 'keen-key', count: 10 }));

    expect(captured[0].url).toBe('https://api.keenable.ai/v1/search');
    expect(captured[0].headers['x-api-key']).toBe('keen-key');
    expect(captured[0].headers['x-keenable-title']).toBeUndefined();
    expect(captured[0].body).toEqual({ query: 'bun', max_results: 10 });
  });

  it('无 Key 时回退公共端点并携带应用标识', async () => {
    const captured: Captured[] = [];
    globalThis.fetch = makeFetch(captured, KEENABLE_RESULTS);

    await new KeenableProvider().search(makeRequest('bun', { count: 10 }));

    expect(captured[0].url).toBe('https://api.keenable.ai/v1/search/public');
    expect(captured[0].headers['x-keenable-title']).toBe('yuna-platform');
    expect(captured[0].headers['x-api-key']).toBeUndefined();
    expect(captured[0].hasSignal).toBe(true);
  });

  it('结果归一：snippet 优先、description 兜底、非 http 丢弃', async () => {
    globalThis.fetch = makeFetch([], KEENABLE_RESULTS);

    const results = await new KeenableProvider().search(makeRequest('bun', { count: 10 }));

    expect(results).toHaveLength(2);
    expect(results[0].content).toBe('release notes');
    expect(results[1].content).toBe('legacy description');
  });

  it('单一站点下推 site，多站点留给后置过滤', async () => {
    const captured: Captured[] = [];
    globalThis.fetch = makeFetch(captured, KEENABLE_RESULTS);

    await new KeenableProvider().search(makeRequest('tokio site:github.com', { count: 10 }));
    await new KeenableProvider().search(makeRequest('tokio site:github.com site:docs.rs', { count: 10 }));

    expect(captured[0].body).toEqual({ query: 'tokio', max_results: 10, site: 'github.com' });
    expect(captured[1].body.site).toBeUndefined();
  });

  it('日期约束映射为发布区间', async () => {
    const captured: Captured[] = [];
    globalThis.fetch = makeFetch(captured, KEENABLE_RESULTS);

    await new KeenableProvider().search(makeRequest('bun after:2025-01-01 before:2026-01-01', { count: 10 }));

    expect(captured[0].body.published_after).toBe('2025-01-01');
    expect(captured[0].body.published_before).toBe('2026-01-01');
  });

  it('结果数量上限压到 50', async () => {
    const captured: Captured[] = [];
    globalThis.fetch = makeFetch(captured, KEENABLE_RESULTS);

    await new KeenableProvider().search(makeRequest('bun', { count: 500 }));

    expect(captured[0].body.max_results).toBe(50);
  });

  it('额度不足归为可降级错误，参数错误归为致命错误', async () => {
    globalThis.fetch = makeFetch([], { detail: 'credits exhausted' }, 402);
    await expect(new KeenableProvider().search(makeRequest('bun', { apiKey: 'k' }))).rejects.toMatchObject({
      providerId: 'keenable',
      kind: 'retriable',
      status: 402,
    });

    globalThis.fetch = makeFetch([], { detail: 'bad request' }, 400);
    await expect(new KeenableProvider().search(makeRequest('bun'))).rejects.toMatchObject({
      providerId: 'keenable',
      kind: 'fatal',
      status: 400,
    });
  });
});
