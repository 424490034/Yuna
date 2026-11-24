/**
 * tokenizer 文本分片缓存测试：命中 / 失效 / 有界 LRU / 增量计数一致
 */
import { gptTokenizerCounter } from '../gptTokenizerCounter';
import { countTokensSync } from '../tokenizerFacade';
import { invalidateEstimateCache } from '../tokenizerEstimateCache';
import {
  createFragmentCache,
  FRAGMENT_CACHE_MAX_ENTRIES,
  FRAGMENT_CACHE_MAX_TEXT_LENGTH,
  FRAGMENT_CACHE_MAX_TOTAL_CHARS,
} from '../tokenizerFragmentCache';

describe('分片缓存 · 读写与失效', () => {
  it('写入后命中，未写入返回未命中', () => {
    const cache = createFragmentCache({ maxEntries: 4 });
    expect(cache.read('gpt-4o|local-exact', 'hello')).toBeUndefined();
    cache.write('gpt-4o|local-exact', 'hello', 2);

    expect(cache.read('gpt-4o|local-exact', 'hello')).toBe(2);
    expect(cache.stats()).toMatchObject({ hit: 1, miss: 1 });
  });

  it('不同 scope 相互隔离', () => {
    const cache = createFragmentCache({ maxEntries: 4 });
    cache.write('scope-a', 'same text', 3);

    expect(cache.read('scope-b', 'same text')).toBeUndefined();
    expect(cache.read('scope-a', 'same text')).toBe(3);
  });

  it('失效清空并提升版本号', () => {
    const cache = createFragmentCache({ maxEntries: 4 });
    const before = cache.version();
    cache.write('s', 'text', 1);
    cache.invalidate();

    expect(cache.version()).toBe(before + 1);
    expect(cache.read('s', 'text')).toBeUndefined();
    expect(cache.stats().invalidate).toBe(1);
  });
});

describe('分片缓存 · 有界 LRU', () => {
  it('超容量淘汰最旧文本，命中刷新次序', () => {
    const cache = createFragmentCache({ maxEntries: 2 });
    cache.write('s', 'a', 1);
    cache.write('s', 'b', 2);
    // 命中 a 后刷新次序，淘汰对象变为 b
    expect(cache.read('s', 'a')).toBe(1);
    cache.write('s', 'c', 3);

    expect(cache.read('s', 'b')).toBeUndefined();
    expect(cache.read('s', 'a')).toBe(1);
    expect(cache.read('s', 'c')).toBe(3);
    expect(cache.stats().evict).toBe(1);
  });

  it('字符总量超限按 LRU 淘汰', () => {
    const cache = createFragmentCache({ maxEntries: 8, maxTextLength: 16, maxTotalChars: 10 });
    cache.write('s', 'aaa', 1);
    cache.write('s', 'bbb', 2);
    cache.write('s', 'cccc', 3);
    cache.write('s', 'dddd', 4);

    expect(cache.read('s', 'aaa')).toBeUndefined();
    expect(cache.read('s', 'bbb')).toBeUndefined();
    expect(cache.read('s', 'cccc')).toBe(3);
    expect(cache.read('s', 'dddd')).toBe(4);
    expect(cache.stats().evict).toBeGreaterThanOrEqual(2);
  });

  it('超长文本跳过缓存', () => {
    const cache = createFragmentCache({ maxEntries: 4, maxTextLength: 4 });
    cache.write('s', '12345', 9);
    expect(cache.read('s', '12345')).toBeUndefined();
    expect(cache.stats().skip).toBeGreaterThanOrEqual(2);
  });

  it('默认容量、长度与字符总量上限为正数常量', () => {
    expect(FRAGMENT_CACHE_MAX_ENTRIES).toBeGreaterThan(0);
    expect(FRAGMENT_CACHE_MAX_TEXT_LENGTH).toBeGreaterThan(0);
    expect(FRAGMENT_CACHE_MAX_TOTAL_CHARS).toBeGreaterThan(0);
  });
});

describe('分片缓存 · 增量计数', () => {
  beforeEach(() => {
    invalidateEstimateCache();
  });

  it('历史片段复用，只对新增片段调用后端，总数与整段口径一致', () => {
    const baseTexts = ['alpha beta', 'gamma'];
    const nextTexts = ['alpha beta', 'gamma', 'delta epsilon'];
    const baseExpected = gptTokenizerCounter.count(baseTexts, { modelId: 'gpt-4o' });
    const nextExpected = gptTokenizerCounter.count(nextTexts, { modelId: 'gpt-4o' });

    const spy = jest.spyOn(gptTokenizerCounter, 'count');
    try {
      const first = countTokensSync({ modelId: 'gpt-4o', texts: baseTexts });
      expect(first.tokens).toBe(baseExpected);
      expect(spy).toHaveBeenCalledTimes(2);

      spy.mockClear();
      const second = countTokensSync({ modelId: 'gpt-4o', texts: nextTexts });
      expect(second.tokens).toBe(nextExpected);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0]?.[0]).toEqual(['delta epsilon']);

      spy.mockClear();
      const third = countTokensSync({ modelId: 'gpt-4o', texts: nextTexts });
      expect(third.tokens).toBe(nextExpected);
      expect(spy).toHaveBeenCalledTimes(0);

      invalidateEstimateCache();
      spy.mockClear();
      const cold = countTokensSync({ modelId: 'gpt-4o', texts: nextTexts });
      expect(cold.tokens).toBe(nextExpected);
      expect(spy).toHaveBeenCalledTimes(3);
    } finally {
      spy.mockRestore();
    }
  });

  it('重复文本按出现次数计数，与整段口径一致', () => {
    const texts = ['repeat me', 'repeat me', 'tail'];
    const expected = gptTokenizerCounter.count(texts, { modelId: 'gpt-4o' });
    const outcome = countTokensSync({ modelId: 'gpt-4o', texts });
    expect(outcome.tokens).toBe(expected);
  });
});
