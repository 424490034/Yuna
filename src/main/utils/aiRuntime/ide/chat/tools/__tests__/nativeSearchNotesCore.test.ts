/**
 * nativeSearchNotesCore 测试：grep 总量上限提示、glob 结果数上限提示的追加/防重复/回退分支。
 */

import {
  appendNativeGlobLimitNote,
  appendNativeGrepTruncationNote,
} from '../nativeSearchNotesCore';

/** 构造含总量下限分页行的原生 grep 文本 */
function mkGrepPagedText(): string {
  return 'Found 123 matches in 20 files.\n\nShowing files 1-20 of 482+. Use skip=20 for the next page, or narrow paths/pattern.';
}

describe('appendNativeGrepTruncationNote', () => {
  it('含总量下限标记时追加提示且保留原文', () => {
    // 构造待处理文本
    const text = mkGrepPagedText();
    // 执行追加
    const out = appendNativeGrepTruncationNote(text);
    // 原文必须完整保留在前
    expect(out.startsWith(text)).toBe(true);
    // 末尾追加 INCOMPLETE 提示（分页建议已由上游分页行给出，不重复）
    expect(out).toBe(
      `${text}\n\n(match limit reached — results are INCOMPLETE, not proof of absence)`,
    );
  });

  it('无 + 但仅展示部分文件（Y < Z）时同样追加提示', () => {
    // info 上游在未触达匹配总量上限时输出精确总数且不带 +，分页行仍表示文件级截断
    const text = 'Showing files 1-20 of 474. Use skip=20 for the next page, or narrow paths/pattern.';
    const out = appendNativeGrepTruncationNote(text);
    expect(out.startsWith(text)).toBe(true);
    expect(out).toBe(
      `${text}\n\n(match limit reached — results are INCOMPLETE, not proof of absence)`,
    );
  });

  it('单页覆盖全部文件时原样返回', () => {
    // 已展示 1-10/10，无 + 标记，结果完整
    const text = 'Showing files 1-10 of 10. Use skip=10 for the next page.';
    expect(appendNativeGrepTruncationNote(text)).toBe(text);
  });

  it('无分页行时原样返回', () => {
    // 没有分页行视为单文件/小结果，不追加
    const text = 'Found 3 matches in 1 file.';
    expect(appendNativeGrepTruncationNote(text)).toBe(text);
  });

  it('已含提示时不重复追加', () => {
    // 构造已带提示的文本
    const text = `${mkGrepPagedText()}\n\n(match limit reached — results are INCOMPLETE, not proof of absence)`;
    // 再次处理必须原样返回
    expect(appendNativeGrepTruncationNote(text)).toBe(text);
  });
});

describe('appendNativeGlobLimitNote', () => {
  it('resultLimitReached 为正数时追加提示并优先展示 fileCount', () => {
    // 构造待处理文本与详情
    const text = 'src/a.ts\nsrc/b.ts';
    const details = { resultLimitReached: 200, fileCount: 200 };
    // 执行追加
    const out = appendNativeGlobLimitNote(text, details);
    // 原文必须完整保留在前
    expect(out.startsWith(text)).toBe(true);
    // 末尾追加结果上限提示
    expect(out).toBe(
      `${text}\n\n(result limit reached — only the first 200 paths are shown; narrow the pattern or scope for the rest)`,
    );
  });

  it('details 缺省时原样返回', () => {
    // 未传详情时原样返回
    const text = 'src/a.ts';
    expect(appendNativeGlobLimitNote(text, undefined)).toBe(text);
  });

  it('resultLimitReached 非 number 时原样返回', () => {
    // 上限值为字符串时视为未触发
    const text = 'src/a.ts';
    expect(appendNativeGlobLimitNote(text, { resultLimitReached: '200' })).toBe(text);
    // 上限值为布尔时视为未触发
    expect(appendNativeGlobLimitNote(text, { resultLimitReached: true })).toBe(text);
  });

  it('resultLimitReached 为 0 时原样返回', () => {
    // 上限值为 0 时视为未触发
    const text = 'src/a.ts';
    expect(appendNativeGlobLimitNote(text, { resultLimitReached: 0, fileCount: 0 })).toBe(text);
  });

  it('fileCount 非 number 时回退用 resultLimitReached', () => {
    // fileCount 缺省时回退上限值
    const text = 'src/a.ts';
    expect(appendNativeGlobLimitNote(text, { resultLimitReached: 100 })).toBe(
      `${text}\n\n(result limit reached — only the first 100 paths are shown; narrow the pattern or scope for the rest)`,
    );
    // fileCount 为字符串时同样回退上限值
    expect(appendNativeGlobLimitNote(text, { resultLimitReached: 100, fileCount: '100' })).toBe(
      `${text}\n\n(result limit reached — only the first 100 paths are shown; narrow the pattern or scope for the rest)`,
    );
  });

  it('已含提示时不重复追加', () => {
    // 构造已带提示的文本
    const text =
      'src/a.ts\n\n(result limit reached — only the first 200 paths are shown; narrow the pattern or scope for the rest)';
    // 再次处理必须原样返回
    expect(appendNativeGlobLimitNote(text, { resultLimitReached: 200, fileCount: 200 })).toBe(
      text,
    );
  });
});
