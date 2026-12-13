/**
 * judgeCacheWorker 测试：核心键/TTL/FIFO 口径与 worker 往返、内联回落。
 */

import { FindJudgeReplyCache, findJudgeCacheKey } from '../judgeCacheWorkerCore';
import { createJudgeCacheWorker } from '../judgeCacheWorker';

describe('findJudgeCacheCore', () => {
  it('同构请求不同键序命中同一键，模型不同即分键', () => {
    const first = findJudgeCacheKey('m1', {
      state: { b: 1, a: 2 },
      questions: { e0: { type: 'noul', instructions: 'q' } },
    });
    const second = findJudgeCacheKey('m1', {
      questions: { e0: { instructions: 'q', type: 'noul' } },
      state: { a: 2, b: 1 },
    });
    expect(first).toBe(second);
    expect(findJudgeCacheKey('m2', { state: { a: 2, b: 1 } })).not.toBe(first);
  });

  it('超过 TTL 读取即失效', () => {
    const now = 0;
    const cache = new FindJudgeReplyCache(1_000, 10, () => now);
    cache.set('k', 'v');
    expect(cache.get('k', 999)).toBe('v');
    expect(cache.get('k', 1_000)).toBeUndefined();
  });

  it('容量上限按 FIFO 淘汰最早条目', () => {
    const cache = new FindJudgeReplyCache(1_000, 2, () => 0);
    cache.set('a', '1');
    cache.set('b', '2');
    cache.set('c', '3');
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe('2');
    expect(cache.get('c')).toBe('3');
  });
});

describe('createJudgeCacheWorker', () => {
  it('worker 完成写入与读取往返', async () => {
    const runner = createJudgeCacheWorker({ requestTimeoutMs: 5_000 });
    const request = { state: { a: 1 }, questions: { e0: { type: 'noul', instructions: 'q' } } };
    try {
      expect(await runner.get('m1', request)).toBeUndefined();
      await runner.set('m1', request, 'e0: yes');
      expect(await runner.get('m1', request)).toBe('e0: yes');
      expect(await runner.get('m2', request)).toBeUndefined();
    } finally {
      await runner.dispose();
    }
  });

  it('worker 不可用时回落主线程内联缓存', async () => {
    const runner = createJudgeCacheWorker({
      createWorker: () => {
        throw new Error('worker unavailable');
      },
    });
    const request = { state: { a: 1 } };
    try {
      await runner.set('m1', request, 'cached reply');
      expect(await runner.get('m1', request)).toBe('cached reply');
    } finally {
      await runner.dispose();
    }
  });
});
