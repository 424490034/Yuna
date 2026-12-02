/**
 * tokenCore 单测
 * 覆盖 CJK / emoji / 整词边界、截断幂等、NFC 快路径、代理对安全。
 */
import {
  countCjkChars,
  estimateTextTokens,
  estimateTokensFromCjkStats,
  truncateToTokens,
} from '../tokenCore';

describe('countCjkChars / estimateTextTokens', () => {
  it('ASCII 按 4 字符 1 token 向上取整', () => {
    expect(estimateTextTokens('')).toBe(0);
    expect(estimateTextTokens('abcd')).toBe(1);
    expect(estimateTextTokens('abcde')).toBe(2);
    expect(estimateTextTokens('x'.repeat(400))).toBe(100);
  });

  it('CJK 按 1 token/字计（避免 chars/4 低估 4 倍）', () => {
    expect(countCjkChars('你好世界')).toBe(4);
    expect(estimateTextTokens('中文文本')).toBe(4);
    // info 2 CJK + 4 ascii → 2 + ceil(4/4)=1 → 3
    expect(estimateTextTokens('中文abcd')).toBe(3);
  });

  it('emoji 按码元折算，单 emoji 计 1 token', () => {
    expect(estimateTextTokens('😀')).toBe(1);
    expect(countCjkChars('😀')).toBe(0);
  });

  it('统计口径辅助函数与文本口径一致', () => {
    const text = '计量 hello';
    expect(estimateTokensFromCjkStats({ chars: text.length, cjk: countCjkChars(text) })).toBe(
      estimateTextTokens(text),
    );
  });
});

describe('truncateToTokens', () => {
  it('未超预算原样返回', () => {
    expect(truncateToTokens('hello', 100)).toBe('hello');
    expect(truncateToTokens('', 10)).toBe('');
  });

  it('非正/非法预算返回空串', () => {
    expect(truncateToTokens('hello', 0)).toBe('');
    expect(truncateToTokens('hello', -3)).toBe('');
    expect(truncateToTokens('hello', Number.NaN)).toBe('');
  });

  it('ASCII 截断保留整词', () => {
    // info 预算 2 token → 'hello ' 恰好 2 token，'world' 整词舍弃
    expect(truncateToTokens('hello world', 2)).toBe('hello ');
  });

  it('CJK 在字符边界截断（每字 1 token）', () => {
    expect(truncateToTokens('你好世界', 2)).toBe('你好');
    expect(truncateToTokens('你好世界', 3)).toBe('你好世');
  });

  it('截断结果不超预算且幂等', () => {
    const text = 'hello 世界 '.repeat(50);
    const once = truncateToTokens(text, 30);
    expect(estimateTextTokens(once)).toBeLessThanOrEqual(30);
    const twice = truncateToTokens(once, 30);
    expect(twice).toBe(once);
  });

  it('emoji 截断不劈开代理对', () => {
    const text = '😀'.repeat(10);
    const result = truncateToTokens(text, 2);
    // info 结尾不得是孤立高代理，长度须为偶数（每个 emoji 2 个码元）
    expect(/[\uD800-\uDBFF]$/.test(result)).toBe(false);
    expect(result.length % 2).toBe(0);
    expect(text.startsWith(result)).toBe(true);
  });

  it('非 ASCII 文本截断保持合法前缀（NFC 保护不产生孤立组合标记）', () => {
    const text = 'a\u0301'.repeat(6);
    const result = truncateToTokens(text, 1);
    expect(text.startsWith(result)).toBe(true);
    // info 结果不得以高/低代理单侧结尾，也不得从组合标记起始
    expect(/[\uD800-\uDBFF]$/.test(result)).toBe(false);
    expect(/^\p{M}/u.test(result)).toBe(false);
  });
});
