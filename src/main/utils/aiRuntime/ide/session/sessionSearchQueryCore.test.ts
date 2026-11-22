/**
 * 会话检索词解析测试
 *
 * 覆盖：短语前缀、跨词不命中、重音折叠、多词全含、空词与命中定位。
 */

import { wordQuery } from './sessionSearchQueryCore';

describe('sessionSearchQueryCore', () => {
  it('连字符词按连续词元短语匹配，末段为前缀', () => {
    const words = wordQuery('git-commit');
    expect(words).toBeDefined();
    expect(words?.test('git commit')).toBe(true);
    expect(words?.test('Git commits')).toBe(true);
    expect(words?.test('commit to git')).toBe(false);
    expect(words?.match).toBe('"git commit"*');
  });

  it('前缀命中整词开头，不命中词中片段', () => {
    expect(wordQuery('arch')?.test('open the archive')).toBe(true);
    expect(wordQuery('chiv')?.test('open the archive')).toBe(false);
  });

  it('多个词必须同时命中', () => {
    const words = wordQuery('git commit');
    expect(words?.test('git commit message')).toBe(true);
    expect(words?.test('git message')).toBe(false);
  });

  it('大小写与拉丁重音不敏感', () => {
    expect(wordQuery('resume')?.test('Résumé draft')).toBe(true);
    expect(wordQuery('café')?.test('the cafe')).toBe(true);
  });

  it('不含字母或数字时返回 undefined', () => {
    expect(wordQuery('   ---  ')).toBeUndefined();
  });

  it('locate 返回首个命中的字符区间', () => {
    const range = wordQuery('arch')?.locate('the archive here');
    expect(range).toBeDefined();
    expect('the archive here'.slice(range?.start, range?.end)).toBe('archive');
  });

  it('中文词按整词前缀命中并可定位', () => {
    const words = wordQuery('构建流程');
    expect(words?.test('这里构建流程说明')).toBe(true);
    const range = words?.locate('这里构建流程说明');
    expect('这里构建流程说明'.slice(range?.start, range?.end)).toBe('构建流程');
  });
});
