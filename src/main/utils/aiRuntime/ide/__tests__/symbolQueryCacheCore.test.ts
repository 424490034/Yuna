/**
 * 符号索引与查询缓存有界性测试：索引容量上限、查询缓存 LRU 与按根失效。
 */

import {
  DEFAULT_MAX_SYMBOL_FILES,
  MAX_SYMBOL_FILES,
  createSymbolIndexStore,
  resolveSymbolFileLimit,
  type SymbolEntry,
} from '../chat/symbolIndexCore';
import { createSymbolQueryCache } from '../chat/symbolQueryCacheCore';

/** 测试工作区根 */
const ROOT = 'C:/fake-root';

describe('符号索引容量有界', () => {
  it('单根索引条目按默认上限淘汰最早写入', () => {
    const store = createSymbolIndexStore();
    expect(store.maxFiles).toBe(DEFAULT_MAX_SYMBOL_FILES);
    for (let i = 0; i < MAX_SYMBOL_FILES + 5; i += 1) {
      store.set(ROOT, `f${i}.ts`, { mtimeMs: i, size: 0, fingerprint: 'x', symbols: [] });
    }
    expect(store.size(ROOT)).toBe(MAX_SYMBOL_FILES);
    expect(store.get(ROOT)?.has('f0.ts')).toBe(false);
    expect(store.get(ROOT)?.has(`f${MAX_SYMBOL_FILES + 4}.ts`)).toBe(true);
  });

  it('容量上限可配置并生效', () => {
    const store = createSymbolIndexStore({ maxFiles: 2 });
    expect(store.maxFiles).toBe(2);
    store.set(ROOT, 'a.ts', { mtimeMs: 1, size: 0, fingerprint: 'x', symbols: [] });
    store.set(ROOT, 'b.ts', { mtimeMs: 2, size: 0, fingerprint: 'x', symbols: [] });
    store.set(ROOT, 'c.ts', { mtimeMs: 3, size: 0, fingerprint: 'x', symbols: [] });
    expect(store.size(ROOT)).toBe(2);
    expect(store.get(ROOT)?.has('a.ts')).toBe(false);
    expect(store.get(ROOT)?.has('c.ts')).toBe(true);
  });

  it('非法上限回退默认值，避免无界扫描', () => {
    expect(resolveSymbolFileLimit(0)).toBe(DEFAULT_MAX_SYMBOL_FILES);
    expect(resolveSymbolFileLimit(-1)).toBe(DEFAULT_MAX_SYMBOL_FILES);
    expect(resolveSymbolFileLimit(Number.NaN)).toBe(DEFAULT_MAX_SYMBOL_FILES);
    expect(resolveSymbolFileLimit(8.9)).toBe(8);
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

  it('读写均返回副本，调用方原地修改不污染缓存', () => {
    const cache = createSymbolQueryCache(2);
    const source: SymbolEntry[] = [{ name: 'alpha', path: 'a.ts', line: 1, kind: 'function' }];
    cache.set(ROOT, 'a', 10, source);
    // info 写入后修改入参不影响缓存
    source[0].name = 'mutated';
    source.push({ name: 'extra', path: 'b.ts', line: 2, kind: 'function' });
    const first = cache.get(ROOT, 'a', 10);
    expect(first?.map((hit) => hit.name)).toEqual(['alpha']);
    // info 读取后修改返回结果不影响缓存
    first![0].name = 'hacked';
    expect(cache.get(ROOT, 'a', 10)?.map((hit) => hit.name)).toEqual(['alpha']);
  });
});
