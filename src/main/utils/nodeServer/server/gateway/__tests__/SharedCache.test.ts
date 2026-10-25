// info SharedCache 单测：命名空间复用、TTL 过期、变更通知
import { getOrCreateCache, SharedCache } from '../SharedCache';

describe('SharedCache', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  // info 同名命名空间返回同一实例
  it('getOrCreateCache 复用同命名空间实例', () => {
    const first = getOrCreateCache<string>('test-ns', 'store-a');
    const second = getOrCreateCache<string>('test-ns', 'store-a');
    expect(first).toBe(second);
  });

  // info 写入后可读取并通知监听器
  it('set 写入并触发变更监听', () => {
    const cache = new SharedCache<number>('demo', 'store-b');
    const listener = jest.fn();
    cache.onChange(listener);
    cache.set('k', 1);
    expect(cache.get('k')).toBe(1);
    expect(listener).toHaveBeenCalledWith('k', 1);
  });

  // info TTL 过期后 get/has 视为未命中
  it('TTL 到期后缓存未命中', () => {
    const cache = new SharedCache<number>('demo', 'store-c');
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000);
    cache.set('k', 1, true, 50);
    expect(cache.get('k')).toBe(1);

    nowSpy.mockReturnValue(1_051);
    expect(cache.get('k')).toBeUndefined();
    expect(cache.has('k')).toBe(false);
  });

  // info 过期条目不进入持久化/枚举结果
  it('过期条目从 entries 与持久化数据中剔除', () => {
    const cache = new SharedCache<number>('demo', 'store-d');
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(2_000);
    cache.set('expired', 1, true, 10);
    cache.set('alive', 2, true, 10_000);

    nowSpy.mockReturnValue(2_011);
    expect(cache.entries().map((item) => item.key)).toEqual(['alive']);
    expect(cache.getPersistentData()).toEqual({ alive: 2 });
  });
});
