/**
 * reader 回退链的顺序与失败原因测试，提取器全部使用桩函数
 */
import {
  normalizeRemoteReaderTimeoutMs,
  runReaderChain,
  type ReaderChainDeps,
  type ReaderChainOptions,
  type ReaderCandidate,
  type ReaderMethod,
} from '../readerChainCore';

// 基础入参
const baseOptions: ReaderChainOptions = {
  url: 'https://example.com/page',
  html: '<html><body><p>hello</p></body></html>',
  extractMode: 'markdown',
  siteReadersEnabled: false,
  readabilityEnabled: true,
  firecrawlEnabled: false,
};

// 构造成功候选
function ok(method: ReaderMethod, text = 'content'): ReaderCandidate {
  return { method, text };
}

// 构造失败候选
function fail(): null {
  return null;
}

// 构造带桩的依赖
function deps(overrides: Partial<ReaderChainDeps>): ReaderChainDeps {
  return {
    basic: async () => fail(),
    plain: async () => fail(),
    ...overrides,
  };
}

describe('runReaderChain', () => {
  it('readability 成功时只尝试一级', async () => {
    const result = await runReaderChain(
      baseOptions,
      deps({ readability: async () => ok('readability', 'readable') }),
    );
    expect(result.ok).toBe(true);
    expect(result.method).toBe('readability');
    expect(result.attempts.map((item) => item.method)).toEqual(['readability']);
  });

  it('readability 返回空后回退到基础提取器', async () => {
    const result = await runReaderChain(
      baseOptions,
      deps({
        readability: async () => null,
        basic: async () => ok('basic', 'basic text'),
      }),
    );
    expect(result.method).toBe('basic');
    expect(result.attempts.map((item) => item.method)).toEqual(['readability', 'basic']);
    expect(result.attempts[0]).toMatchObject({ ok: false, reason: 'empty' });
  });

  it('readability 抛错后回退并记录错误原因', async () => {
    const result = await runReaderChain(
      baseOptions,
      deps({
        readability: async () => {
          throw new Error('boom');
        },
        basic: async () => ok('basic', 'basic text'),
      }),
    );
    expect(result.method).toBe('basic');
    expect(result.attempts[0].reason).toBe('error:boom');
  });

  it('远端提取器返回墙页时继续回退到本地提取器', async () => {
    const options: ReaderChainOptions = { ...baseOptions, firecrawlEnabled: true };
    const result = await runReaderChain(
      options,
      deps({
        readability: async () => null,
        firecrawl: async () => ok('firecrawl', 'Verify you are human'),
        basic: async () => ok('basic', 'basic text'),
      }),
    );
    expect(result.method).toBe('basic');
    expect(result.attempts[1].reason).toContain('wall');
  });

  it('本地提取器输出短文本时不按墙页误判', async () => {
    const result = await runReaderChain(
      baseOptions,
      deps({
        readability: async () => ok('readability', 'Verify you are human'),
      }),
    );
    expect(result.method).toBe('readability');
  });

  it('全部失败时保留完整尝试顺序与原因', async () => {
    const result = await runReaderChain(
      baseOptions,
      deps({ readability: async () => null }),
    );
    expect(result.ok).toBe(false);
    expect(result.method).toBe('none');
    expect(result.attempts).toHaveLength(3);
    expect(result.attempts.map((item) => item.method)).toEqual([
      'readability',
      'basic',
      'plain',
    ]);
  });

  it('站点规则开启时排在 readability 之前', async () => {
    const options: ReaderChainOptions = { ...baseOptions, siteReadersEnabled: true };
    const result = await runReaderChain(
      options,
      deps({
        site: async () => ok('site', 'site text'),
        readability: async () => ok('readability', 'readable'),
      }),
    );
    expect(result.method).toBe('site');
    expect(result.attempts.map((item) => item.method)).toEqual(['site']);
  });

  it('站点规则关闭时不调用站点提取器', async () => {
    const result = await runReaderChain(
      baseOptions,
      deps({
        site: async () => ok('site', 'site text'),
        readability: async () => ok('readability', 'readable'),
      }),
    );
    expect(result.method).toBe('readability');
  });

  it('Firecrawl 位于 readability 与基础提取器之间', async () => {
    const options: ReaderChainOptions = { ...baseOptions, firecrawlEnabled: true };
    const result = await runReaderChain(
      options,
      deps({
        readability: async () => null,
        firecrawl: async () => ok('firecrawl', 'remote text'),
      }),
    );
    expect(result.method).toBe('firecrawl');
    expect(result.attempts.map((item) => item.method)).toEqual([
      'readability',
      'firecrawl',
    ]);
  });

  it('readability 关闭时从基础提取器开始', async () => {
    const options: ReaderChainOptions = { ...baseOptions, readabilityEnabled: false };
    const result = await runReaderChain(
      options,
      deps({ basic: async () => ok('basic', 'basic text') }),
    );
    expect(result.method).toBe('basic');
    expect(result.attempts.map((item) => item.method)).toEqual(['basic']);
  });
});

describe('normalizeRemoteReaderTimeoutMs 远端预算', () => {
  it('缺省与非法值回退 10 秒上限', () => {
    expect(normalizeRemoteReaderTimeoutMs(undefined)).toBe(10_000);
    expect(normalizeRemoteReaderTimeoutMs(Number.NaN)).toBe(10_000);
    expect(normalizeRemoteReaderTimeoutMs(-5)).toBe(10_000);
    expect(normalizeRemoteReaderTimeoutMs(0)).toBe(10_000);
  });

  it('合法值保留且超过上限时钳制', () => {
    expect(normalizeRemoteReaderTimeoutMs(1_500)).toBe(1_500);
    expect(normalizeRemoteReaderTimeoutMs(60_000)).toBe(10_000);
  });
});

describe('runReaderChain 远端超时有界', () => {
  it('远端提取器超时后继续回退到本地提取器', async () => {
    const options: ReaderChainOptions = {
      ...baseOptions,
      firecrawlEnabled: true,
      remoteTimeoutMs: 20,
      overallTimeoutMs: 1_000,
    };
    const result = await runReaderChain(
      options,
      deps({
        readability: async () => null,
        firecrawl: (context) =>
          new Promise<ReaderCandidate | null>((_resolve, reject) => {
            // 远端请求挂起，仅在预算中止信号触发时退出
            context.signal?.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            );
          }),
        basic: async () => ok('basic', 'local text'),
      }),
    );
    expect(result.method).toBe('basic');
    expect(result.attempts[1].method).toBe('firecrawl');
    expect(result.attempts[1].reason).toMatch(/^timeout:/);
  });

  it('远端提取器拿到可中止信号', async () => {
    let received: AbortSignal | undefined;
    const options: ReaderChainOptions = {
      ...baseOptions,
      firecrawlEnabled: true,
      remoteTimeoutMs: 20,
      overallTimeoutMs: 1_000,
    };
    await runReaderChain(
      options,
      deps({
        readability: async () => null,
        firecrawl: (context) => {
          received = context.signal;
          return new Promise<ReaderCandidate | null>((_resolve, reject) => {
            context.signal?.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            );
          });
        },
        basic: async () => ok('basic', 'local text'),
      }),
    );
    expect(received).toBeDefined();
    expect(received?.aborted).toBe(true);
  });

  it('整体预算耗尽后跳过远端但保留本地提取', async () => {
    const options: ReaderChainOptions = {
      ...baseOptions,
      firecrawlEnabled: true,
      remoteTimeoutMs: 500,
      overallTimeoutMs: 10,
    };
    const result = await runReaderChain(
      options,
      deps({
        // 本地首级耗时超过整体预算，把剩余预算压到 0
        readability: async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          return null;
        },
        firecrawl: async () => ok('firecrawl', 'remote text'),
        basic: async () => ok('basic', 'local text'),
      }),
    );
    expect(result.method).toBe('basic');
    expect(result.attempts.map((item) => item.method)).toEqual([
      'readability',
      'firecrawl',
      'basic',
    ]);
    expect(result.attempts[1].reason).toBe('budget');
  });
});
