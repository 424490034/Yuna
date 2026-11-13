/**
 * 引擎站点范围后置过滤测试 — 多站点包含与排除站点统一生效
 * @jest-environment node
 */
import { runEngineSearch } from '../engine';
import { makeConfig, makeFetch } from '../providers/__tests__/helpers/extraSources';

// 混合域名结果夹具（覆盖主域、子域与非目标域）
const SCOPED_RESULTS = {
  results: [
    { title: 'GitHub', url: 'https://github.com/a', snippet: 'gh' },
    { title: 'Docs', url: 'https://docs.rs/b', snippet: 'docs' },
    { title: 'Gist', url: 'https://gist.github.com/c', snippet: 'gist' },
    { title: 'Evil', url: 'https://evil.com/d', snippet: 'evil' },
    { title: 'Sub Evil', url: 'https://sub.evil.com/e', snippet: 'sub' },
  ],
};

describe('runEngineSearch 站点范围后置过滤', () => {
  // 每个用例替换全局 fetch
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  // 多站点限定即使源未原生支持，也要在结果层统一过滤
  it('多站点 site: 限定只保留命中主域及子域的结果', async () => {
    globalThis.fetch = makeFetch([], SCOPED_RESULTS);

    const outcome = await runEngineSearch({
      query: 'bun site:github.com site:docs.rs',
      providerId: 'keenable',
      count: 10,
      config: makeConfig(),
    });

    expect(outcome.providerId).toBe('keenable');
    expect(outcome.results.map((item) => item.url)).toEqual([
      'https://github.com/a',
      'https://docs.rs/b',
      'https://gist.github.com/c',
    ]);
  });

  // 排除站点在结果层统一生效，并覆盖其全部子域
  it('排除站点 -site: 统一剔除主域与子域结果', async () => {
    globalThis.fetch = makeFetch([], SCOPED_RESULTS);

    const outcome = await runEngineSearch({
      query: 'bun -site:evil.com',
      providerId: 'keenable',
      count: 10,
      config: makeConfig(),
    });

    expect(outcome.results.map((item) => item.url)).toEqual([
      'https://github.com/a',
      'https://docs.rs/b',
      'https://gist.github.com/c',
    ]);
  });
});
