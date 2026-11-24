/**
 * 符号索引与查询缓存有界性测试：索引容量上限、查询缓存 LRU 与按根失效。
 */

import { MAX_SYMBOL_FILES, createSymbolIndexStore } from '../chat/symbolIndexCore';
import { createSymbolQueryCache } from '../chat/symbolQueryCacheCore';

/** 测试工作区根 */
const ROOT = 'C:/fake-root';

describe('符号索引容量有界', () => {
  it('单根索引条目按上限淘汰最早写入', () => {
    const store = createSymbolIndexStore();
    for (let i = 0; i < MAX_SYMBOL_FILES + 5; i += 1) {
      store.set(ROOT, `f${i}.ts`, { mtimeMs: i, size: 0, fingerprint: 'x', symbols: [] });
    }
    expect(store.size(ROOT)).toBe(MAX_SYMBOL_FILES);
    expect(store.get(ROOT)?.has('f0.ts')).toBe(false);
    expect(store.get(ROOT)?.has(`f${MAX_SYMBOL_FILES + 4}.ts`)).toBe(true);
  });
});

describe('符号查询缓存', () => {
  it('LRU 有界且按根失效（不误伤前缀相近根）', () => {
    const cache = createSymbolQueryCache(2);
    cache.set('r', 'a', 10, []);
    cache.set('r', 'b', 10, []);
    cache.set('r', 'c', 10, []);
    expect(cache.size()).toBe(2);
    expect(cache.get('r', 'a', 10)).toBeUndefined();
    expect(cache.get('r', 'c', 10)).toEqual([]);
    cache.set('root', 'a', 10, []);
    cache.invalidateRoot('r');
    expect(cache.get('r', 'c', 10)).toBeUndefined();
    expect(cache.get('root', 'a', 10)).toEqual([]);
  });
});
