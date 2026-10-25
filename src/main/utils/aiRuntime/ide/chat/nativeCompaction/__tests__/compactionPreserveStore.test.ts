/** 有界压缩缓存 */
import { createCompactionPreserveStore } from '../compactionPreserveStore';

describe('压缩结果有界缓存', () => {
  it('超过容量淘汰最旧条目', () => {
    const store = createCompactionPreserveStore<{ text: string }>(2);
    store.set('a', { text: '1' });
    store.set('b', { text: '2' });
    store.set('c', { text: '3' });
    expect(store.get('a')).toBeUndefined();
    expect(store.get('c')).toEqual({ text: '3' });
    expect(store.size()).toBe(2);
  });

  it('读取命中刷新 LRU 次序', () => {
    const store = createCompactionPreserveStore<{ text: string }>(2);
    store.set('a', { text: '1' });
    store.set('b', { text: '2' });
    expect(store.get('a')).toEqual({ text: '1' });
    store.set('c', { text: '3' });
    expect(store.get('b')).toBeUndefined();
    expect(store.get('a')).toEqual({ text: '1' });
  });
});
