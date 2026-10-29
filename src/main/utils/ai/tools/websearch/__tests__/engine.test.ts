/**
 * 调度引擎测试 — 候选链规划、顺序降级与聚合错误（fetch 注入 mock，无真实网络）
 * @jest-environment node
 */
import { planCandidateIds, runEngineSearch, assertEngineOutcome, type EngineConfig } from '../engine';

// 构造引擎配置
function makeConfig(overrides?: Partial<EngineConfig>): EngineConfig {
  return {
    keysByProvider: overrides?.keysByProvider ?? {},
    baseUrlByProvider: overrides?.baseUrlByProvider,
    timeoutMs: overrides?.timeoutMs ?? 5000,
  };
}

describe('planCandidateIds 候选链规划', () => {
  it('显式指定源时仅返回该源', () => {
    expect(planCandidateIds('tavily', makeConfig({ keysByProvider: { tavily: 'k' } }))).toEqual(['tavily']);
  });

  it('已配 Key 源在前，免费链兜底', () => {
    const plan = planCandidateIds(undefined, makeConfig({ keysByProvider: { deepseek: 'k1', brave: 'k2' } }));
    expect(plan).toEqual(['deepseek', 'brave', 'duckduckgo', 'startpage', 'mojeek', 'ecosia']);
  });

  it('无 Key 时仅免费链', () => {
    expect(planCandidateIds(undefined, makeConfig())).toEqual(['duckduckgo', 'startpage', 'mojeek', 'ecosia']);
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

  it('首选源失败时降级到下一源', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('blocked', { status: 403 }))
      .mockResolvedValueOnce(
        new Response(
          '<div class="result"><a class="result-link" href="https://example.com/sp">SP Title</a></div>',
          { status: 200 },
        ),
      );
    const outcome = await runEngineSearch({ query: 'test', count: 5, config: makeConfig() });
    expect(outcome.providerId).toBe('startpage');
    expect(outcome.results[0]?.title).toBe('SP Title');
    expect(outcome.failures.map((f) => f.providerId)).toEqual(['duckduckgo']);
  });

  it('全链失败返回聚合错误记录', async () => {
    fetchMock.mockResolvedValue(new Response('nope', { status: 500 }));
    const outcome = await runEngineSearch({ query: 'test', count: 5, config: makeConfig() });
    expect(outcome.results).toHaveLength(0);
    expect(outcome.failures.length).toBe(4);
  });

  it('count 缺省为 5', async () => {
    const fixture = Array.from({ length: 8 }, (_, i) => `<a class="result__a" href="https://example.com/${i}">T${i}</a>`).join('');
    fetchMock.mockResolvedValue(new Response(fixture, { status: 200 }));
    const outcome = await runEngineSearch({ query: 'test', config: makeConfig() });
    expect(outcome.results.length).toBe(5);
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