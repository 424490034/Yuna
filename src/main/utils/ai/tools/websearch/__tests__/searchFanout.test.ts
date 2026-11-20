/**
 * 多源扇出检索测试 — 并行合并、并发预算与查询降级（源加载注入，无真实网络）
 * @jest-environment node
 */
import { runSearchFanout } from '../searchFanout';
import { DEFAULT_FANOUT_MAX_PROVIDERS, normalizeFanoutMaxProviders } from '../fanoutPolicy';
import type { EngineConfig } from '../engine';
import type { ParsedSearchRequest, SearchProvider, SearchResultItem } from '../providers/types';

// 免费链源 ID
const FREE_IDS = ['duckduckgo', 'bing', 'startpage', 'mojeek', 'ecosia'] as const;

// 构造引擎配置
function makeConfig(): EngineConfig {
  return { keysByProvider: {}, timeoutMs: 5000 };
}

// 构造结果项
function makeItem(url: string, content = ''): SearchResultItem {
  return { title: url, url, content, sourceInput: 'test' };
}

// 构造伪源
function makeProvider(
  id: string,
  search: (request: ParsedSearchRequest) => Promise<SearchResultItem[]>,
): SearchProvider {
  return { id, label: id, requiresKey: false, search };
}

// 构造覆盖全部免费源的加载器
function makeLoader(
  overrides: Record<string, (request: ParsedSearchRequest) => Promise<SearchResultItem[]>>,
): (id: string) => Promise<SearchProvider> {
  return async (id: string) => {
    const search = overrides[id] ?? (async () => []);
    return makeProvider(id, search);
  };
}

describe('runSearchFanout 多源扇出', () => {
  it('并行查询多个源并按共识排序', async () => {
    const loader = makeLoader({
      duckduckgo: async () => [makeItem('https://example.com/a'), makeItem('https://example.com/b')],
      bing: async () => [makeItem('https://example.com/b'), makeItem('https://example.com/c')],
      startpage: async () => [makeItem('https://example.com/a')],
    });
    const outcome = await runSearchFanout({
      keywords: ['test'],
      config: makeConfig(),
      loadProviderImpl: loader,
      fanoutMaxProviders: 5,
      budget: { concurrency: 5, softDeadlineMs: 1000, hardDeadlineMs: 1000 },
    });
    expect(outcome.results.map((item) => item.url)).toEqual([
      'https://example.com/a',
      'https://example.com/b',
      'https://example.com/c',
    ]);
    expect(outcome.providerIds).toEqual(['duckduckgo', 'bing', 'startpage']);
    expect(outcome.failures.map((failure) => failure.providerId).sort()).toEqual(['ecosia', 'mojeek']);
  });

  it('并发不超过预算上限', async () => {
    const tracker = { active: 0, max: 0 };
    const loader = makeLoader(
      Object.fromEntries(
        FREE_IDS.map((id) => [
          id,
          async () => {
            tracker.active += 1;
            tracker.max = Math.max(tracker.max, tracker.active);
            await new Promise((resolve) => setTimeout(resolve, 10));
            tracker.active -= 1;
            return [makeItem(`https://example.com/${id}`)];
          },
        ]),
      ),
    );
    const outcome = await runSearchFanout({
      keywords: ['test'],
      config: makeConfig(),
      loadProviderImpl: loader,
      fanoutMaxProviders: 5,
      budget: { concurrency: 2, softDeadlineMs: 1000, hardDeadlineMs: 1000 },
    });
    expect(outcome.results).toHaveLength(5);
    expect(tracker.max).toBeLessThanOrEqual(2);
  });

  it('多关键词并行并保留各关键词结果', async () => {
    const loader = makeLoader({
      duckduckgo: async (request) => [makeItem(`https://example.com/${encodeURIComponent(request.query)}`)],
    });
    const outcome = await runSearchFanout({
      keywords: ['alpha', 'beta'],
      config: makeConfig(),
      loadProviderImpl: loader,
      budget: { concurrency: 5, softDeadlineMs: 1000, hardDeadlineMs: 1000 },
    });
    expect(outcome.results).toHaveLength(2);
    expect(outcome.results.map((item) => item.sourceInput)).toEqual(['alpha', 'beta']);
  });

  it('空结果源记为失败', async () => {
    const loader = makeLoader({});
    const outcome = await runSearchFanout({
      keywords: ['test'],
      config: makeConfig(),
      loadProviderImpl: loader,
      fanoutMaxProviders: 5,
      budget: { concurrency: 5, softDeadlineMs: 1000, hardDeadlineMs: 1000 },
    });
    expect(outcome.results).toHaveLength(0);
    expect(outcome.failures).toHaveLength(5);
    expect(outcome.failures.every((failure) => failure.message === '无结果')).toBe(true);
  });

  it('免费 HTML 引擎查询降级路径型 site', async () => {
    let captured = '';
    const loader = makeLoader({
      duckduckgo: async (request) => {
        captured = request.query;
        return [makeItem('https://github.com/anthropics/sdk')];
      },
    });
    await runSearchFanout({
      keywords: ['sdk site:github.com/anthropics'],
      config: makeConfig(),
      loadProviderImpl: loader,
      budget: { concurrency: 5, softDeadlineMs: 1000, hardDeadlineMs: 1000 },
    });
    expect(captured).toContain('github.com/anthropics');
    expect(captured).not.toContain('site:github.com/anthropics');
  });

  it('软截止提前返回时不为慢源登记超时失败', async () => {
    const loader = makeLoader({
      duckduckgo: async () => [makeItem('https://example.com/fast')],
      bing: async () => {
        await new Promise((resolve) => setTimeout(resolve, 200));
        return [makeItem('https://example.com/slow')];
      },
    });
    const outcome = await runSearchFanout({
      keywords: ['test'],
      config: makeConfig(),
      loadProviderImpl: loader,
      fanoutMaxProviders: 2,
      budget: { concurrency: 2, softDeadlineMs: 10, hardDeadlineMs: 300 },
    });
    expect(outcome.results.map((item) => item.url)).toEqual(['https://example.com/fast']);
    expect(outcome.failures.some((failure) => failure.message === '总预算耗尽未完成')).toBe(false);
  });

  it('硬截止到期时返回超时失败记录', async () => {
    const loader = makeLoader(
      Object.fromEntries(
        FREE_IDS.map((id) => [
          id,
          async () => {
            await new Promise((resolve) => setTimeout(resolve, 80));
            return [makeItem(`https://example.com/${id}`)];
          },
        ]),
      ),
    );
    const outcome = await runSearchFanout({
      keywords: ['test'],
      config: makeConfig(),
      loadProviderImpl: loader,
      fanoutMaxProviders: 5,
      budget: { concurrency: 5, softDeadlineMs: 10, hardDeadlineMs: 20 },
    });
    expect(outcome.results).toHaveLength(0);
    expect(outcome.failures.some((failure) => failure.message === '总预算耗尽未完成')).toBe(true);
  });

  it('默认按 fanoutMaxProviders 收敛单个关键词的请求量', async () => {
    const called: string[] = [];
    const loader = makeLoader(
      Object.fromEntries(
        FREE_IDS.map((id) => [
          id,
          async () => {
            called.push(id);
            return [makeItem(`https://example.com/${id}`)];
          },
        ]),
      ),
    );
    const outcome = await runSearchFanout({
      keywords: ['test'],
      config: makeConfig(),
      loadProviderImpl: loader,
      budget: { concurrency: 5, softDeadlineMs: 1000, hardDeadlineMs: 1000 },
    });
    expect(called).toHaveLength(DEFAULT_FANOUT_MAX_PROVIDERS);
    expect(called).toEqual(['duckduckgo', 'bing', 'startpage']);
    expect(outcome.providerIds).toEqual(['duckduckgo', 'bing', 'startpage']);
  });

  it('自定义 fanoutMaxProviders 进一步限制请求量', async () => {
    const called: string[] = [];
    const loader = makeLoader(
      Object.fromEntries(
        FREE_IDS.map((id) => [
          id,
          async () => {
            called.push(id);
            return [makeItem(`https://example.com/${id}`)];
          },
        ]),
      ),
    );
    const outcome = await runSearchFanout({
      keywords: ['alpha', 'beta'],
      config: makeConfig(),
      loadProviderImpl: loader,
      fanoutMaxProviders: 1,
      budget: { concurrency: 5, softDeadlineMs: 1000, hardDeadlineMs: 1000 },
    });
    expect(called).toEqual(['duckduckgo', 'duckduckgo']);
    expect(outcome.providerIds).toEqual(['duckduckgo']);
    expect(outcome.results).toHaveLength(2);
  });

  it('显式 providerId 仅请求指定源并保持顺序路径', async () => {
    const called: string[] = [];
    const loader = makeLoader(
      Object.fromEntries(
        FREE_IDS.map((id) => [
          id,
          async () => {
            called.push(id);
            return [makeItem(`https://example.com/${id}`)];
          },
        ]),
      ),
    );
    const outcome = await runSearchFanout({
      keywords: ['alpha', 'beta'],
      providerId: 'bing',
      config: makeConfig(),
      loadProviderImpl: loader,
      budget: { concurrency: 5, softDeadlineMs: 1000, hardDeadlineMs: 1000 },
    });
    expect(called).toEqual(['bing', 'bing']);
    expect(outcome.providerIds).toEqual(['bing']);
  });
});

describe('normalizeFanoutMaxProviders 请求量配置', () => {
  it('非法值回退默认值', () => {
    expect(normalizeFanoutMaxProviders(undefined)).toBe(DEFAULT_FANOUT_MAX_PROVIDERS);
    expect(normalizeFanoutMaxProviders(0)).toBe(DEFAULT_FANOUT_MAX_PROVIDERS);
    expect(normalizeFanoutMaxProviders(-3)).toBe(DEFAULT_FANOUT_MAX_PROVIDERS);
    expect(normalizeFanoutMaxProviders(Number.NaN)).toBe(DEFAULT_FANOUT_MAX_PROVIDERS);
  });

  it('合法值取整并钳制上限', () => {
    expect(normalizeFanoutMaxProviders(2.9)).toBe(2);
    expect(normalizeFanoutMaxProviders(999)).toBe(32);
  });
});
