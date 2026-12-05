/**
 * 命令参数切片替换核心单测：码点边界、切片/插入/删除、非法位置与重叠拒绝
 */

import {
  applyCommandArgSlices,
  applyCommandArgSlicesOrThrow,
  countCodePoints,
  isCodePointBoundary,
} from '../commandArgSliceCore';

/** 判定文本是否含孤立代理项（截断产生的半字符） */
function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return true;
      }
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

describe('countCodePoints · 码点计数', () => {
  it('emoji 代理对按 1 个字符计', () => {
    expect(countCodePoints('a😀b')).toBe(3);
    expect(countCodePoints('👨‍👩‍👧')).toBe(5);
  });

  it('CJK 与组合字符按码点逐个计', () => {
    expect(countCodePoints('你好')).toBe(2);
    expect(countCodePoints('e\u0301')).toBe(2);
  });
});

describe('isCodePointBoundary · 码点边界', () => {
  it('代理对内部不是码点边界', () => {
    expect(isCodePointBoundary('a😀b', 1)).toBe(true);
    expect(isCodePointBoundary('a😀b', 2)).toBe(false);
    expect(isCodePointBoundary('a😀b', 3)).toBe(true);
  });

  it('负数或越界返回 false', () => {
    expect(isCodePointBoundary('abc', -1)).toBe(false);
    expect(isCodePointBoundary('abc', 4)).toBe(false);
  });
});

describe('applyCommandArgSlices · 码点安全切片', () => {
  it('替换 emoji 不产生半字符', () => {
    const result = applyCommandArgSlices({
      text: 'a😀b',
      edits: [{ start: 1, end: 2, text: 'X' }],
    });
    expect(result).toEqual({ ok: true, value: 'aXb' });
  });

  it('CJK 切片保持其余字符完整', () => {
    const result = applyCommandArgSlices({
      text: '你好世界',
      edits: [{ start: 1, end: 3, text: 'X' }],
    });
    expect(result).toEqual({ ok: true, value: '你X界' });
  });

  it('组合字符与其基字保持完整', () => {
    const result = applyCommandArgSlices({
      text: 'e\u0301x😀',
      edits: [{ start: 2, end: 3, text: 'Y' }],
    });
    expect(result).toEqual({ ok: true, value: 'e\u0301Y😀' });
    expect(result.ok && hasLoneSurrogate(result.value)).toBe(false);
  });

  it('start === end 视为插入', () => {
    const result = applyCommandArgSlices({
      text: 'a😀b',
      edits: [{ start: 1, end: 1, text: 'X' }],
    });
    expect(result).toEqual({ ok: true, value: 'aX😀b' });
  });

  it('空替换视为删除', () => {
    const result = applyCommandArgSlices({
      text: 'a😀b',
      edits: [{ start: 1, end: 2, text: '' }],
    });
    expect(result).toEqual({ ok: true, value: 'ab' });
  });

  it('多区间按顺序拼装且互不干扰', () => {
    const result = applyCommandArgSlices({
      text: '你好世界',
      edits: [
        { start: 0, end: 1, text: 'A' },
        { start: 2, end: 3, text: 'B' },
      ],
    });
    expect(result).toEqual({ ok: true, value: 'A好B界' });
  });

  it('同一位置多次插入按原始顺序保留', () => {
    const result = applyCommandArgSlices({
      text: 'ab',
      edits: [
        { start: 1, end: 1, text: 'X' },
        { start: 1, end: 1, text: 'Y' },
      ],
    });
    expect(result).toEqual({ ok: true, value: 'aXYb' });
  });

  it('空编辑列表原样返回', () => {
    expect(applyCommandArgSlices({ text: '😀你好', edits: [] })).toEqual({
      ok: true,
      value: '😀你好',
    });
  });
});

describe('applyCommandArgSlices · 非法输入结构化失败', () => {
  it('负值被拒绝', () => {
    const result = applyCommandArgSlices({
      text: 'abc',
      edits: [{ start: -1, end: 1, text: 'X' }],
    });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.code).toBe('negative-index');
  });

  it('越界被拒绝', () => {
    const result = applyCommandArgSlices({
      text: 'abc',
      edits: [{ start: 2, end: 4, text: 'X' }],
    });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.code).toBe('out-of-bounds');
  });

  it('start 大于 end 被拒绝', () => {
    const result = applyCommandArgSlices({
      text: 'abc',
      edits: [{ start: 2, end: 1, text: 'X' }],
    });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.code).toBe('start-after-end');
  });

  it('重叠区间被拒绝', () => {
    const result = applyCommandArgSlices({
      text: 'abcd',
      edits: [
        { start: 0, end: 2, text: 'X' },
        { start: 1, end: 3, text: 'Y' },
      ],
    });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.code).toBe('overlapping-ranges');
  });

  it('非整数位置被拒绝', () => {
    const result = applyCommandArgSlices({
      text: 'abc',
      edits: [{ start: 1.5, end: 2, text: 'X' }],
    });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.code).toBe('non-integer-index');
  });

  it('抛出包装携带明确原因码', () => {
    expect(() =>
      applyCommandArgSlicesOrThrow({
        text: 'abc',
        edits: [{ start: 0, end: 1, text: 'X' }, { start: 0, end: 1, text: 'Y' }],
      }),
    ).toThrow(/overlapping-ranges/);
  });
});
