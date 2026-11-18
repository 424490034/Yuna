/**
 * @jest-environment node
 */
// info 统计查询内核：缓存命中、显式刷新、单飞合并、停止即返回、超时回退旧值

import { StatsQueryCore } from '../statsQueryCore';

/** 构造永不自行结束的执行体（由外部信号中止） */
function neverRun<T>(signal: AbortSignal): Promise<T> {
  return new Promise<T>((_resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('aborted'));
      return;
    }
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
}

describe('StatsQueryCore 统计查询内核', () => {
  it('首次执行写入缓存，后续直接命中缓存', async () => {
    const core = new StatsQueryCore<number>();
    const run = jest.fn(async () => 42);
    const first = await core.query({ key: 'k', scope: 's', run });
    const second = await core.query({ key: 'k', scope: 's', run });
    expect(first).toMatchObject({ status: 'fresh', result: 42 });
    expect(second).toMatchObject({ status: 'cached', result: 42 });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('refresh=true 绕过缓存并覆盖旧值', async () => {
    const core = new StatsQueryCore<number>();
    let value = 1;
    const run = jest.fn(async () => value);
    await core.query({ key: 'k', scope: 's', run });
    value = 2;
    const refreshed = await core.query({ key: 'k', scope: 's', run, refresh: true });
    expect(refreshed).toMatchObject({ status: 'fresh', result: 2 });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('同范围并发请求合并为一次执行（无刷新抖动）', async () => {
    const core = new StatsQueryCore<number>();
    let release: (value: number) => void = () => undefined;
    const run = jest.fn(
      () =>
        new Promise<number>((resolve) => {
          release = resolve;
        }),
    );
    const first = core.query({ key: 'k', scope: 's', run });
    const second = core.query({ key: 'k', scope: 's', run });
    release(7);
    await expect(Promise.all([first, second])).resolves.toEqual([
      { status: 'fresh', result: 7 },
      { status: 'fresh', result: 7 },
    ]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('stopScope 立即返回：无缓存记为 stopped，有缓存回退旧值', async () => {
    const core = new StatsQueryCore<number>();
    const pending = core.query({ key: 'k', scope: 'stop-me', run: neverRun<number> });
    core.stopScope('stop-me');
    await expect(pending).resolves.toMatchObject({ status: 'stopped', result: null });

    await core.query({ key: 'k2', scope: 'warm', run: async () => 9 });
    const pendingWithCache = core.query({
      key: 'k2',
      scope: 'stop-me-2',
      run: neverRun<number>,
      refresh: true,
    });
    core.stopScope('stop-me-2');
    await expect(pendingWithCache).resolves.toMatchObject({ status: 'stale', result: 9 });
  });

  it('超时返回旧缓存；无缓存归类为 timeout', async () => {
    const core = new StatsQueryCore<number>();
    await core.query({ key: 'k', scope: 'warm', run: async () => 3 });
    const stale = await core.query({
      key: 'k',
      scope: 'slow',
      run: neverRun<number>,
      refresh: true,
      timeoutMs: 20,
    });
    expect(stale).toMatchObject({ status: 'stale', result: 3 });

    const timedOut = await core.query({
      key: 'cold',
      scope: 'slow',
      run: neverRun<number>,
      timeoutMs: 20,
    });
    expect(timedOut).toMatchObject({ status: 'timeout', result: null });
  });

  it('执行失败时回退旧缓存，无缓存返回 error', async () => {
    const core = new StatsQueryCore<number>();
    await core.query({ key: 'k', scope: 'warm', run: async () => 5 });
    const stale = await core.query({
      key: 'k',
      scope: 's',
      refresh: true,
      run: async () => {
        throw new Error('boom');
      },
    });
    expect(stale).toMatchObject({ status: 'stale', result: 5 });
    expect((stale.error as Error).message).toBe('boom');

    const failed = await core.query({
      key: 'cold',
      scope: 's',
      run: async () => {
        throw new Error('cold-boom');
      },
    });
    expect(failed).toMatchObject({ status: 'error', result: null });
  });

  it('clearCache 后重新执行；dispose 中止在途请求', async () => {
    const core = new StatsQueryCore<number>();
    const run = jest.fn(async () => 1);
    await core.query({ key: 'k', scope: 's', run });
    core.clearCache();
    await core.query({ key: 'k', scope: 's', run });
    expect(run).toHaveBeenCalledTimes(2);

    const pending = core.query({ key: 'k2', scope: 's', run: neverRun<number> });
    core.dispose();
    await expect(pending).resolves.toMatchObject({ status: 'stopped' });
  });
});
