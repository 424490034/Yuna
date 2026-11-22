/**
 * 预合成缓存测试：一次性消费、容量淘汰与清空。
 *
 * @jest-environment node
 */

import { PreparedAudioCache, PREPARED_MAX_ENTRIES } from '../preparedAudioCache';

describe('PreparedAudioCache', () => {
  it('存入后可窥视与取走（取走即移除）', () => {
    const cache = new PreparedAudioCache();
    cache.put('k1', '/tmp/a.wav', 100, 1000);
    expect(cache.peek('k1')?.filePath).toBe('/tmp/a.wav');
    expect(cache.take('k1')?.filePath).toBe('/tmp/a.wav');
    expect(cache.take('k1')).toBeNull();
    expect(cache.size).toBe(0);
  });

  it('未命中返回 null', () => {
    const cache = new PreparedAudioCache();
    expect(cache.take('missing')).toBeNull();
    expect(cache.peek('missing')).toBeNull();
  });

  it('同键覆盖不重复计数', () => {
    const cache = new PreparedAudioCache();
    cache.put('k1', '/tmp/a.wav', 100, 1000);
    cache.put('k1', '/tmp/b.wav', 200, 2000);
    expect(cache.size).toBe(1);
    expect(cache.totalBytes).toBe(200);
    expect(cache.take('k1')?.filePath).toBe('/tmp/b.wav');
  });

  it('超出条目上限时淘汰最旧条目并返回', () => {
    const cache = new PreparedAudioCache({ maxEntries: 2 });
    cache.put('k1', '/tmp/1.wav', 10, 1000);
    cache.put('k2', '/tmp/2.wav', 10, 2000);
    const dropped = cache.put('k3', '/tmp/3.wav', 10, 3000);
    expect(dropped.map((entry) => entry.key)).toEqual(['k1']);
    expect(cache.peek('k1')).toBeNull();
    expect(cache.peek('k3')).not.toBeNull();
  });

  it('超出字节上限时淘汰最旧条目', () => {
    const cache = new PreparedAudioCache({ maxBytes: 250 });
    cache.put('k1', '/tmp/1.wav', 100, 1000);
    cache.put('k2', '/tmp/2.wav', 100, 2000);
    const dropped = cache.put('k3', '/tmp/3.wav', 100, 3000);
    expect(dropped.map((entry) => entry.key)).toEqual(['k1']);
    expect(cache.totalBytes).toBe(200);
  });

  it('清空返回全部条目并归零', () => {
    const cache = new PreparedAudioCache();
    cache.put('k1', '/tmp/1.wav', 10, 1000);
    cache.put('k2', '/tmp/2.wav', 20, 2000);
    const cleared = cache.clear();
    expect(cleared.map((entry) => entry.key)).toEqual(['k1', 'k2']);
    expect(cache.size).toBe(0);
    expect(cache.totalBytes).toBe(0);
  });

  it('默认条目上限为常量值', () => {
    const cache = new PreparedAudioCache();
    for (let index = 0; index < PREPARED_MAX_ENTRIES + 3; index += 1) {
      cache.put(`k${index}`, `/tmp/${index}.wav`, 1, 1000 + index);
    }
    expect(cache.size).toBe(PREPARED_MAX_ENTRIES);
  });

  it('同键在途预合成复用首个任务', async () => {
    const cache = new PreparedAudioCache();
    const task = jest.fn(async () => undefined);
    const first = cache.runInflight('k1', task);
    const second = cache.runInflight('k1', task);
    expect(second).toBe(first);
    expect(cache.pending('k1')).toBe(first);
    await first;
    expect(task).toHaveBeenCalledTimes(1);
    expect(cache.pending('k1')).toBeUndefined();
  });

  it('清空后不再登记在途任务', async () => {
    const cache = new PreparedAudioCache();
    const pending = cache.runInflight('k1', () => new Promise<void>(() => undefined));
    const epochBefore = cache.epoch;
    cache.clear();
    expect(cache.epoch).toBeGreaterThan(epochBefore);
    expect(cache.pending('k1')).toBeUndefined();
    // info 在途任务已从索引移除，后续可重新登记同一键
    const again = cache.runInflight('k1', jest.fn(async () => undefined));
    expect(again).not.toBe(pending);
    await again;
  });
});
