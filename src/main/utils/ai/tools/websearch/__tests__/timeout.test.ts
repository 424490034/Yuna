/**
 * 桥接与抓取硬超时测试
 * 通过拒绝响应的 fetch mock 验证 15s 硬超时约束已传入（无真实网络）
 * @jest-environment node
 */
import { runEngineSearch } from '../engine';
import { fetchUrlContents } from '../fetch';
import type { ParsedSearchRequest } from '../providers/types';

// info 智谱桥接底层走 axios，这里用同期接口 mock 验证超时信号透传
jest.mock('../../openclaw/web/providers/api/ZhipuProvider', () => ({
  ZhipuProvider: class {
    // 模拟智谱搜索：等待硬超时信号中断
    async searchKeywords(
      _input: string,
      _config: unknown,
      httpOptions?: { signal?: AbortSignal },
    ): Promise<{ results: Array<{ title: string; url: string; content: string }> }> {
      return new Promise((_resolve, reject) => {
        const signal = httpOptions?.signal;
        if (!signal) {
          return;
        }
        const onAbort = (): void => reject(new Error('aborted by hard timeout'));
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      });
    }
  },
}));

// 挂起请求，仅在信号中断时拒绝
function hangingFetch(_url: string | URL | Request, init?: RequestInit): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal;
    if (!signal) {
      return;
    }
    const onAbort = (): void => reject(new Error('aborted by hard timeout'));
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

// 构造引擎超时配置
function makeConfig(providerId: string) {
  return { keysByProvider: { [providerId]: 'test-key' }, timeoutMs: 30 };
}

// 构造抓取请求
function makeFetchRequest(timeoutMs: number): ParsedSearchRequest {
  return {
    query: '',
    parsed: { raw: '', text: '', terms: [], sites: [], excludedSites: [], hasDirectives: false },
    sites: [],
    excludedSites: [],
    count: 1,
    timeoutMs,
  };
}

describe('桥接硬超时', () => {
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

  it.each(['deepseek', 'bocha', 'querit', 'zhipu'])('%s 在超时后中断并记录失败', async (providerId) => {
    fetchMock.mockImplementation(hangingFetch);
    const start = Date.now();
    const outcome = await runEngineSearch({
      query: 'timeout',
      providerId,
      config: makeConfig(providerId),
    });
    expect(outcome.results).toHaveLength(0);
    expect(outcome.failures[0]?.providerId).toBe(providerId);
    expect(outcome.failures[0]?.message).toMatch(/abort/i);
    expect(Date.now() - start).toBeLessThan(2000);
  });
});

describe('抓取器硬超时', () => {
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

  it('超时后返回失败而不会无限挂起', async () => {
    fetchMock.mockImplementation(hangingFetch);
    const start = Date.now();
    const { results, errors } = await fetchUrlContents(['https://example.com/slow'], makeFetchRequest(30));
    expect(results).toHaveLength(0);
    expect(errors[0]).toMatch(/abort/i);
    expect(Date.now() - start).toBeLessThan(2000);
  });
});
