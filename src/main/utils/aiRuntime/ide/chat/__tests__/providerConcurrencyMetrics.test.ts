/**
 * provider 并发窄括号与排队指标测试：释放时机 / 深层子代理 / 取消归还 / 峰值可观测
 *
 * @jest-environment node
 */

import {
  getProviderConcurrencySnapshots,
  getProviderSemaphore,
  resetProviderConcurrencyStateForTest,
  withProviderConcurrency,
  withProviderConcurrencyFetch,
  type ProviderFetchLike,
} from '../providerConcurrencyCore';

/** 构造永不结束的流式响应 */
function openResponse(chunk = 'x'): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(chunk));
      },
    }),
  );
}

/** 读取快照 */
function snapshot(providerId: string) {
  return getProviderConcurrencySnapshots(providerId)[0];
}

describe('provider 并发指标', () => {
  beforeEach(() => {
    resetProviderConcurrencyStateForTest();
  });

  it('队列、峰值与累计获得/释放可观测', async () => {
    let started = 0;
    const base: ProviderFetchLike = async () => {
      started += 1;
      return openResponse();
    };
    const limited = withProviderConcurrencyFetch('metrics-provider', base, 2);

    const first = await limited('http://example.com');
    const second = await limited('http://example.com');
    const thirdPromise = limited('http://example.com');
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(started).toBe(2);
    const busy = snapshot('metrics-provider');
    expect(busy).toMatchObject({
      limit: 2,
      inFlight: 2,
      waiting: 1,
      peakInFlight: 2,
      totalAcquired: 2,
    });

    await first.body?.cancel();
    const third = await thirdPromise;
    const after = snapshot('metrics-provider');
    expect(after.totalReleased).toBe(1);
    expect(after.peakInFlight).toBe(2);
    expect(after.waiting).toBe(0);

    await second.body?.cancel();
    await third.body?.cancel();
    const settled = snapshot('metrics-provider');
    expect(settled.inFlight).toBe(0);
    expect(settled.totalAcquired).toBe(3);
    expect(settled.totalReleased).toBe(3);
  });

  it('排队取消归还名额并计数', async () => {
    const base: ProviderFetchLike = async () => openResponse();
    const limited = withProviderConcurrencyFetch('cancel-provider', base, 1);

    const held = await limited('http://example.com');
    const controller = new AbortController();
    const queued = limited('http://example.com', { signal: controller.signal });
    expect(snapshot('cancel-provider').waiting).toBe(1);

    controller.abort();
    await expect(queued).rejects.toThrow('aborted');
    const cancelled = snapshot('cancel-provider');
    expect(cancelled.waiting).toBe(0);
    expect(cancelled.totalCancelled).toBe(1);
    expect(cancelled.inFlight).toBe(1);

    await held.body?.cancel();
    expect(snapshot('cancel-provider').inFlight).toBe(0);
  });
});

describe('深层子代理不死锁', () => {
  beforeEach(() => {
    resetProviderConcurrencyStateForTest();
  });

  it('父请求结束即释放，子请求可继续获得名额', async () => {
    const semaphore = getProviderSemaphore('deep-provider', 1);
    await semaphore.acquire();
    const child = withProviderConcurrency({
      providerId: 'deep-provider',
      limit: 1,
      run: async () => 'child',
    });
    // info 父请求仍占用时子请求排队
    expect(snapshot('deep-provider').waiting).toBe(1);
    semaphore.release();
    await expect(child).resolves.toBe('child');
    expect(snapshot('deep-provider').inFlight).toBe(0);
  });

  it('结算回调内再发请求不会因父级占槽死锁', async () => {
    const result = await withProviderConcurrency({
      providerId: 'nested-provider',
      limit: 1,
      run: async () => 'parent',
      settled: async () =>
        withProviderConcurrency({
          providerId: 'nested-provider',
          limit: 1,
          run: async () => 'child',
        }),
    });
    expect(result).toBe('parent');
    // info 结算回调异步执行，等它跑完再核对名额已归还
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(snapshot('nested-provider').inFlight).toBe(0);
  });
});
