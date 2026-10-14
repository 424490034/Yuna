/**
 * grepSelectorCore 测试：行范围解析（含别名/开放区间/合并）、命中判定、路径选择器拆分。
 */

import { isLineInRanges, parseLineRanges, splitPathSelector } from '../grepSelectorCore';

describe('parseLineRanges', () => {
  it('单个裸数字视为自该行起（开放区间）', () => {
    expect(parseLineRanges('50')).toEqual([{ startLine: 50 }]);
  });

  it('`N-M` 闭区间', () => {
    expect(parseLineRanges('5-16')).toEqual([{ startLine: 5, endLine: 16 }]);
  });

  it('`N-` 至文件尾，`N+K` 计数区间，`..` 别名', () => {
    expect(parseLineRanges('301-')).toEqual([{ startLine: 301 }]);
    expect(parseLineRanges('50+10')).toEqual([{ startLine: 50, endLine: 59 }]);
    expect(parseLineRanges('2724..2727')).toEqual([{ startLine: 2724, endLine: 2727 }]);
  });

  it('逗号列表合并重叠/相邻且裸数字为单行', () => {
    expect(parseLineRanges('19,59')).toEqual([{ startLine: 19, endLine: 19 }, { startLine: 59, endLine: 59 }]);
    expect(parseLineRanges('5-10,8-12,13-20')).toEqual([{ startLine: 5, endLine: 20 }]);
  });

  it('非法输入返回 null', () => {
    expect(parseLineRanges('abc')).toBeNull();
    expect(parseLineRanges('0')).toBeNull();
    expect(parseLineRanges('10-5')).toBeNull();
  });
});

describe('isLineInRanges', () => {
  it('闭区间与开放区间命中判定', () => {
    expect(isLineInRanges(7, [{ startLine: 5, endLine: 10 }])).toBe(true);
    expect(isLineInRanges(4, [{ startLine: 5, endLine: 10 }])).toBe(false);
    expect(isLineInRanges(999, [{ startLine: 301 }])).toBe(true);
  });
});

describe('splitPathSelector', () => {
  it('拆分 `path:N-M`', () => {
    expect(splitPathSelector('src/a.ts:50-100')).toEqual({
      path: 'src/a.ts',
      ranges: [{ startLine: 50, endLine: 100 }],
    });
  });

  it('无选择器时原样返回', () => {
    expect(splitPathSelector('src/a.ts')).toEqual({ path: 'src/a.ts' });
    expect(splitPathSelector('src/a.ts:notrange')).toEqual({ path: 'src/a.ts:notrange' });
  });
});
