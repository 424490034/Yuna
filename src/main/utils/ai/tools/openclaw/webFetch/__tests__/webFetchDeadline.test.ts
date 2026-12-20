/**
 * @jest-environment node
 */

import { fetchFirecrawlContent } from '../tool';

describe('fetchFirecrawlContent deadline', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('请求成功后释放 deadline 定时器', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { markdown: 'ok' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    await expect(
      fetchFirecrawlContent({
        url: 'https://example.com',
        extractMode: 'markdown',
        apiKey: 'test-key',
        baseUrl: 'https://api.example.com',
        onlyMainContent: true,
        maxAgeMs: 1000,
        proxy: 'auto',
        storeInCache: false,
        timeoutSeconds: 10,
      }),
    ).resolves.toMatchObject({ text: 'ok' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });
});
