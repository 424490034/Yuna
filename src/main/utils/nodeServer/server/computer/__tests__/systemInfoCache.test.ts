/**
 * systemInfoCache 单测：并发合流、成功缓存与失败重试。
 */
import { getCachedSystemInfo, resetSystemInfoCacheForTest } from '../systemInfoCache';

describe('getCachedSystemInfo', () => {
  beforeEach(() => {
    resetSystemInfoCacheForTest();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('同一查询键的并发调用只加载一次，TTL 内复用成功结果', async () => {
    let resolveLoad: ((value: { ok: boolean }) => void) | undefined;
    const loader = jest.fn(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const options = { key: 'computer:test', ttlMs: 60_000, loader };
    const first = getCachedSystemInfo(options);
    const second = getCachedSystemInfo(options);
    expect(loader).toHaveBeenCalledTimes(1);
    resolveLoad?.({ ok: true });
    await expect(first).resolves.toEqual({ ok: true });
    await expect(second).resolves.toEqual({ ok: true });
    await expect(getCachedSystemInfo(options)).resolves.toEqual({ ok: true });
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('加载失败不缓存，下次调用重新加载', async () => {
    const loader = jest
      .fn<Promise<{ ok: boolean }>, []>()
      .mockRejectedValueOnce(new Error('WMI 暂不可用'))
      .mockResolvedValue({ ok: true });
    const options = { key: 'computer:retry', ttlMs: 60_000, loader };
    await expect(getCachedSystemInfo(options)).rejects.toThrow('WMI 暂不可用');
    await expect(getCachedSystemInfo(options)).resolves.toEqual({ ok: true });
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('TTL 过期后先返回旧值后台刷新，下次读取拿到新值', async () => {
    let now = 1_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const loader = jest.fn(async () => ({ at: now }));
    const options = { key: 'computer:ttl', ttlMs: 5_000, loader };
    await expect(getCachedSystemInfo(options)).resolves.toEqual({ at: 1_000 });
    now = 6_001;
    await expect(getCachedSystemInfo(options)).resolves.toEqual({ at: 1_000 });
    expect(loader).toHaveBeenCalledTimes(2);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await expect(getCachedSystemInfo(options)).resolves.toEqual({ at: 6_001 });
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('过期后台刷新失败时保留旧值，下次调用重新加载', async () => {
    let now = 1_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const loader = jest
      .fn<Promise<{ at: number }>, []>()
      .mockImplementationOnce(async () => ({ at: now }))
      .mockRejectedValueOnce(new Error('WMI 暂不可用'))
      .mockImplementation(async () => ({ at: now }));
    const options = { key: 'computer:stale', ttlMs: 5_000, loader };
    await expect(getCachedSystemInfo(options)).resolves.toEqual({ at: 1_000 });
    now = 6_001;
    await expect(getCachedSystemInfo(options)).resolves.toEqual({ at: 1_000 });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    // info 刷新失败不抛给调用方，旧值仍可立即返回
    await expect(getCachedSystemInfo(options)).resolves.toEqual({ at: 1_000 });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await expect(getCachedSystemInfo(options)).resolves.toEqual({ at: 6_001 });
    expect(loader).toHaveBeenCalledTimes(3);
  });
});
