/**
 * judgmentCache 测试 — 命中 / 失效 / TTL 过期 / 容量淘汰 / 消息指纹
 */
import {
  JUDGMENT_CACHE_MAX_ENTRIES,
  JUDGMENT_CACHE_TTL_MS,
  judgmentFingerprint,
  JudgmentCache,
} from '../judgmentCache';

/** 构造受控时钟缓存（advance 推进虚拟时间） */
function createCache<V>(options: { ttlMs?: number; maxEntries?: number } = {}) {
  let now = 1_000;
  const cache = new JudgmentCache<V>({
    ttlMs: options.ttlMs,
    maxEntries: options.maxEntries,
    now: () => now,
  });
  return {
    cache,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('JudgmentCache', () => {
  it('写入后命中读取', () => {
    const { cache } = createCache<string>();
    cache.set('k1', 'v1');
    expect(cache.get('k1')).toBe('v1');
  });

  it('删除后失效', () => {
    const { cache } = createCache<string>();
    cache.set('k1', 'v1');
    cache.delete('k1');
    expect(cache.get('k1')).toBeUndefined();
  });

  it('TTL 内命中、过期后失效', () => {
    const { cache, advance } = createCache<string>({ ttlMs: 100 });
    cache.set('k1', 'v1');
    advance(99);
    expect(cache.get('k1')).toBe('v1');
    advance(1);
    expect(cache.get('k1')).toBeUndefined();
  });

  it('容量淘汰最旧条目（FIFO，与既有续跑判定缓存同口径）', () => {
    const { cache } = createCache<string>({ maxEntries: 2 });
    cache.set('a', '1');
    cache.set('b', '2');
    cache.set('c', '3');
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe('2');
    expect(cache.get('c')).toBe('3');
    expect(cache.size()).toBe(2);
  });

  it('clear 清空全部条目', () => {
    const { cache } = createCache<string>();
    cache.set('a', '1');
    cache.set('b', '2');
    cache.clear();
    expect(cache.size()).toBe(0);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBeUndefined();
  });
});

describe('judgmentFingerprint', () => {
  it('同文本指纹一致，不同文本指纹不同', () => {
    expect(judgmentFingerprint('继续执行')).toBe(judgmentFingerprint('继续执行'));
    expect(judgmentFingerprint('a')).not.toBe(judgmentFingerprint('b'));
  });

  it('指纹携带长度前缀（长度变化即不同键）', () => {
    expect(judgmentFingerprint('ab').startsWith('2:')).toBe(true);
  });
});

describe('默认常量', () => {
  it('TTL 与容量上限为正', () => {
    expect(JUDGMENT_CACHE_TTL_MS).toBeGreaterThan(0);
    expect(JUDGMENT_CACHE_MAX_ENTRIES).toBeGreaterThan(0);
  });
});
