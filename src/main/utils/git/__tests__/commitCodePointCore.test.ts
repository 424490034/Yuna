/**
 * commitCodePointCore 测试 — 提交消息/路径/ref 的码点安全切片与拼接
 */

import {
  countCommitCodePoints,
  isCommitCodePointBoundary,
  joinCommitPath,
  joinCommitTextParts,
  shortCommitRef,
  sliceCommitCodePoints,
  truncateCommitCodePoints,
  truncateCommitCodePointsOrThrow,
} from '../commitCodePointCore';

/** 判定文本是否含孤立代理项（切片产生的半字符） */
function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return true;
      }
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

describe('countCommitCodePoints · 码点计数', () => {
  it('emoji 代理对按 1 个字符计', () => {
    expect(countCommitCodePoints('a😀b')).toBe(3);
    expect(countCommitCodePoints('👨‍👩‍👧‍👦')).toBe(7);
  });

  it('CJK 与组合字符按码点逐个计', () => {
    expect(countCommitCodePoints('你好')).toBe(2);
    expect(countCommitCodePoints('e\u0301')).toBe(2);
    expect(countCommitCodePoints('')).toBe(0);
  });
});

describe('isCommitCodePointBoundary · 码点边界', () => {
  it('代理对内部不是码点边界', () => {
    expect(isCommitCodePointBoundary('a😀b', 1)).toBe(true);
    expect(isCommitCodePointBoundary('a😀b', 2)).toBe(false);
    expect(isCommitCodePointBoundary('a😀b', 3)).toBe(true);
  });

  it('负数、越界与非整数返回 false', () => {
    expect(isCommitCodePointBoundary('abc', -1)).toBe(false);
    expect(isCommitCodePointBoundary('abc', 4)).toBe(false);
    expect(isCommitCodePointBoundary('abc', 1.5)).toBe(false);
  });
});

describe('sliceCommitCodePoints · 码点安全切片', () => {
  it('CJK 切片保持其余字符完整', () => {
    expect(sliceCommitCodePoints({ text: '你好世界', start: 1, end: 3 })).toEqual({
      ok: true,
      value: '好世',
    });
  });

  it('emoji 切片不产生半字符', () => {
    const result = sliceCommitCodePoints({ text: 'a😀b', start: 1, end: 2 });
    expect(result).toEqual({ ok: true, value: '😀' });
    expect(result.ok && hasLoneSurrogate(result.value)).toBe(false);
  });

  it('组合字符与基字整体保留', () => {
    expect(sliceCommitCodePoints({ text: 'e\u0301x😀', start: 0, end: 2 })).toEqual({
      ok: true,
      value: 'e\u0301',
    });
  });

  it('空文本与 start === end 返回空串', () => {
    expect(sliceCommitCodePoints({ text: '', start: 0, end: 0 })).toEqual({ ok: true, value: '' });
    expect(sliceCommitCodePoints({ text: '你好', start: 1, end: 1 })).toEqual({ ok: true, value: '' });
  });

  it('负值被拒绝', () => {
    const result = sliceCommitCodePoints({ text: 'abc', start: -1, end: 1 });
    expect(!result.ok && result.code).toBe('negative-index');
  });

  it('越界被拒绝', () => {
    const result = sliceCommitCodePoints({ text: '😀', start: 1, end: 3 });
    expect(!result.ok && result.code).toBe('out-of-bounds');
  });

  it('start 大于 end 被拒绝', () => {
    const result = sliceCommitCodePoints({ text: 'abc', start: 2, end: 1 });
    expect(!result.ok && result.code).toBe('start-after-end');
  });

  it('非整数位置被拒绝', () => {
    const result = sliceCommitCodePoints({ text: 'abc', start: 1.5, end: 2 });
    expect(!result.ok && result.code).toBe('non-integer-index');
  });
});

describe('truncateCommitCodePoints · 码点安全截断', () => {
  it('未超限时原样返回', () => {
    expect(truncateCommitCodePoints({ text: '你好😀', maxCodePoints: 3 })).toEqual({
      ok: true,
      value: '你好😀',
    });
  });

  it('超限时保留码点并追加标记', () => {
    expect(truncateCommitCodePoints({ text: 'abcdef', maxCodePoints: 4, ellipsis: '…' })).toEqual({
      ok: true,
      value: 'abcd…',
    });
  });

  it('emoji 截断不产生半字符', () => {
    const result = truncateCommitCodePoints({ text: 'a😀b😀c', maxCodePoints: 3 });
    expect(result).toEqual({ ok: true, value: 'a😀b' });
    expect(result.ok && hasLoneSurrogate(result.value)).toBe(false);
  });

  it('CJK 截断按字符边界', () => {
    expect(truncateCommitCodePoints({ text: '你好世界', maxCodePoints: 2 })).toEqual({
      ok: true,
      value: '你好',
    });
  });

  it('上限为 0 时返回空串', () => {
    expect(truncateCommitCodePoints({ text: '你好', maxCodePoints: 0 })).toEqual({
      ok: true,
      value: '',
    });
  });

  it('负数上限被拒绝', () => {
    const result = truncateCommitCodePoints({ text: 'abc', maxCodePoints: -1 });
    expect(!result.ok && result.code).toBe('negative-index');
  });

  it('非整数上限被拒绝', () => {
    const result = truncateCommitCodePoints({ text: 'abc', maxCodePoints: 1.5 });
    expect(!result.ok && result.code).toBe('non-integer-index');
  });

  it('抛出包装携带明确原因码', () => {
    expect(() => truncateCommitCodePointsOrThrow({ text: 'abc', maxCodePoints: -1 })).toThrow(
      /negative-index/,
    );
  });
});

describe('joinCommitTextParts · 提交消息与 ref 拼接', () => {
  it('正常拼接保留分隔符', () => {
    expect(
      joinCommitTextParts({ parts: ['feat(web)', '支持多源搜索'], separator: ': ' }),
    ).toBe('feat(web): 支持多源搜索');
  });

  it('空值与空串被跳过', () => {
    expect(
      joinCommitTextParts({ parts: [null, 'feat', undefined, '', '修复'], separator: ': ' }),
    ).toBe('feat: 修复');
  });

  it('全部为空时返回空串', () => {
    expect(joinCommitTextParts({ parts: [null, undefined, ''], separator: ': ' })).toBe('');
  });

  it('CJK 与 emoji 拼接不改写原字符', () => {
    expect(
      joinCommitTextParts({ parts: ['feat', '支持😀与中文'], separator: ': ' }),
    ).toBe('feat: 支持😀与中文');
  });
});

describe('joinCommitPath · 文件路径拼接', () => {
  it('空目录段直接返回文件名', () => {
    expect(joinCommitPath(['', 'src/a.ts'])).toBe('src/a.ts');
  });

  it('正常目录与文件拼接', () => {
    expect(joinCommitPath(['src/components', 'button.tsx'])).toBe('src/components/button.tsx');
  });

  it('片段边界多余分隔符被规范化', () => {
    expect(joinCommitPath(['src/', '/a.ts'])).toBe('src/a.ts');
  });

  it('全部为空时返回空串', () => {
    expect(joinCommitPath([null, undefined, ''])).toBe('');
  });

  it('Unicode 路径片段逐字保留', () => {
    expect(joinCommitPath(['文档/中文😀', '说明.md'])).toBe('文档/中文😀/说明.md');
  });
});

describe('shortCommitRef · 提交引用短展示', () => {
  it('空值返回占位文本', () => {
    expect(shortCommitRef(null)).toBe('(no commits yet)');
    expect(shortCommitRef(undefined)).toBe('(no commits yet)');
    expect(shortCommitRef('')).toBe('(no commits yet)');
  });

  it('未超限引用原样返回', () => {
    expect(shortCommitRef('abc123')).toBe('abc123');
  });

  it('超限引用按码点截断', () => {
    expect(shortCommitRef('abcdefghijklmn')).toBe('abcdefghij');
  });

  it('emoji 引用截断不产生半字符', () => {
    const result = shortCommitRef('😀'.repeat(12), 10);
    expect(countCommitCodePoints(result)).toBe(10);
    expect(hasLoneSurrogate(result)).toBe(false);
  });
});
