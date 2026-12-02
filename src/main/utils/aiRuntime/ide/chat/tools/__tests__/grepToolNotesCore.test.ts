/**
 * grepToolNotesCore 选中测试：无提示空串、超大文件/缺失路径/上限/超时/分页各提示分支与措辞。
 */

import type { RgSearchMatch, RgSearchRunStats } from '../../../../../nodeServer/server/ideAsync/searchRgCore';

import type { GrepFileGroup, GrepSelection } from '../grepRgSelectCore';

import { GREP_RG_PER_FILE_MULTI, GREP_RG_PER_FILE_SINGLE } from '../grepRgSelectCore';

import { buildGrepNotes, formatCappedFiles, type GrepNotesInput } from '../grepToolNotesCore';

/** 构造一条最小命中 */
function mkMatch(filePath: string, line: number): RgSearchMatch {
  return { filePath, line, endLine: line, preview: `L${line}`, ranges: [{ start: 0, end: 1 }] };
}

/** 构造一组命中分组（count 可大于 matches 长度模拟每文件上限裁剪） */
function mkGroup(filePath: string, count: number, kept: number): GrepFileGroup {
  return {
    path: filePath,
    count,
    matches: Array.from({ length: kept }, (_, i) => mkMatch(filePath, i + 1)),
  };
}

/** 构造选样结果 */
function mkSelection(files: GrepFileGroup[], partial: Partial<GrepSelection> = {}): GrepSelection {
  return {
    files,
    totalFiles: files.length,
    truncated: false,
    nextSkip: files.length,
    interleavedMatches: files.flatMap((f) => f.matches),
    skipOverflow: false,
    ...partial,
  };
}

/** 构造 rg 运行遥测（仅填本模块关心的字段，其余置默认值） */
function mkStats(partial: Partial<RgSearchRunStats> = {}): RgSearchRunStats {
  return {
    rgPath: 'rg',
    args: [],
    exitCode: 0,
    signal: null,
    firstLineMs: 1,
    elapsedMs: 10,
    linesRead: 0,
    filesScanned: 10,
    filesCapped: false,
    emitted: 0,
    hitCount: 0,
    truncated: false,
    aborted: false,
    ...partial,
  } as unknown as RgSearchRunStats;
}

/** 构造默认组装输入（无任何提示的基线） */
function mkInput(partial: Partial<GrepNotesInput> = {}): GrepNotesInput {
  return {
    rootStats: [mkStats()],
    timedOut: false,
    finalizeTimedOut: false,
    timeoutMs: 30_000,
    finalizeTimeoutMs: 10_000,
    maxFilesScanned: 200,
    isMultiScope: true,
    selection: mkSelection([]),
    hasMatches: false,
    ...partial,
  };
}

describe('buildGrepNotes 空提示', () => {
  it('基线输入返回空字符串', () => {
    expect(buildGrepNotes(mkInput())).toBe('');
  });
});

describe('buildGrepNotes 超大文件', () => {
  it('有命中且存在超大文件时提示', () => {
    const out = buildGrepNotes(mkInput({ hasMatches: true, oversizedTargets: ['a.ts', 'b.ts'] }));
    expect(out).toBe('\n(Searched only the first 4MB of large files: a.ts, b.ts)');
  });

  it('无命中时不提示超大文件', () => {
    const out = buildGrepNotes(mkInput({ hasMatches: false, oversizedTargets: ['a.ts'] }));
    expect(out).toBe('');
  });

  it('oversizedTargets 为空数组时不提示', () => {
    const out = buildGrepNotes(mkInput({ hasMatches: true, oversizedTargets: [] }));
    expect(out).toBe('');
  });
});

describe('buildGrepNotes 缺失路径', () => {
  it('存在缺失路径时提示', () => {
    const out = buildGrepNotes(mkInput({ missingPaths: ['gone/'] }));
    expect(out).toBe('\n(Skipped missing paths: gone/)');
  });
});

describe('buildGrepNotes 文件数上限', () => {
  it('任一根 filesCapped 时提示文件数上限', () => {
    const out = buildGrepNotes(mkInput({ rootStats: [mkStats(), mkStats({ filesCapped: true })] }));
    expect(out).toBe('\n(scan stopped after 200 files — results are INCOMPLETE; narrow paths)');
  });
});

describe('buildGrepNotes 命中额度', () => {
  it('truncated 且非 filesCapped 的根取最大 hitCount', () => {
    const rootStats = [mkStats({ truncated: true, hitCount: 300 }), mkStats({ truncated: true, hitCount: 500 })];
    const out = buildGrepNotes(mkInput({ rootStats }));
    expect(out).toBe('\n(match limit reached at 500 hits — results are INCOMPLETE, not proof of absence; narrow the pattern or paths)');
  });

  it('filesCapped 的根不参与命中额度统计', () => {
    const rootStats = [mkStats({ truncated: true, filesCapped: true, hitCount: 999 })];
    const out = buildGrepNotes(mkInput({ rootStats }));
    expect(out).toBe('\n(scan stopped after 200 files — results are INCOMPLETE; narrow paths)');
  });
});

describe('buildGrepNotes 每文件上限', () => {
  it('多文件 scope 提示并列出被裁剪文件', () => {
    const selection = mkSelection([mkGroup('a.ts', 30, GREP_RG_PER_FILE_MULTI), mkGroup('b.ts', 5, 5)]);
    const out = buildGrepNotes(mkInput({ isMultiScope: true, selection, hasMatches: true }));
    expect(out).toBe(
      `\nMore than ${GREP_RG_PER_FILE_MULTI} matches in a.ts; grep keeps the first ${GREP_RG_PER_FILE_MULTI} per file when searching several. Search one file alone for up to ${GREP_RG_PER_FILE_SINGLE}.`,
    );
  });

  it('单文件 scope 提示加行号区间或收窄 pattern', () => {
    const selection = mkSelection([mkGroup('a.ts', 250, GREP_RG_PER_FILE_SINGLE)]);
    const out = buildGrepNotes(mkInput({ isMultiScope: false, selection, hasMatches: true }));
    expect(out).toBe(
      `\nMore than ${GREP_RG_PER_FILE_SINGLE} matches; grep keeps the first ${GREP_RG_PER_FILE_SINGLE} in a file. Add a line range (path:N-M) or narrow the pattern for the rest.`,
    );
  });
});

describe('buildGrepNotes 超时', () => {
  it('搜索超时优先于收尾超时（互斥）', () => {
    const out = buildGrepNotes(mkInput({ timedOut: true, timeoutMs: 29_500, finalizeTimedOut: true }));
    expect(out).toBe('\n(scan timed out after 30s — results are INCOMPLETE, not proof of absence; narrow paths/pattern)');
  });

  it('仅收尾超时时提示收尾超时', () => {
    const out = buildGrepNotes(mkInput({ finalizeTimedOut: true, finalizeTimeoutMs: 9_400 }));
    expect(out).toBe('\n(result delivery timed out after 9s — results are INCOMPLETE, not proof of absence)');
  });
});

describe('buildGrepNotes 分页', () => {
  it('selection.truncated 时提示翻页', () => {
    const files = [mkGroup('a.ts', 1, 1), mkGroup('b.ts', 1, 1)];
    const selection = mkSelection(files, { totalFiles: 25, truncated: true, nextSkip: 20 });
    const out = buildGrepNotes(mkInput({ selection, hasMatches: true }));
    expect(out).toBe('\n\nShowing files 19-20 of 25. Use skip=20 for the next page, or narrow paths/pattern.');
  });

  it('每文件上限截断但无下一页时不提示翻页', () => {
    const selection = mkSelection([mkGroup('a.ts', 30, GREP_RG_PER_FILE_MULTI)], {
      truncated: true,
      nextSkip: 1,
    });
    const out = buildGrepNotes(mkInput({ selection, hasMatches: true }));
    expect(out).not.toContain('Showing files');
    expect(out).toContain(`More than ${GREP_RG_PER_FILE_MULTI} matches`);
  });
});

describe('buildGrepNotes 多提示顺序', () => {
  it('按超大文件→缺失路径→文件数上限→命中额度顺序拼接', () => {
    const out = buildGrepNotes(
      mkInput({
        rootStats: [mkStats({ filesCapped: true, truncated: true, hitCount: 100 })],
        hasMatches: true,
        oversizedTargets: ['big.log'],
        missingPaths: ['nope/'],
      }),
    );
    expect(out).toBe(
      '\n(Searched only the first 4MB of large files: big.log)' +
        '\n(Skipped missing paths: nope/)' +
        '\n(scan stopped after 200 files — results are INCOMPLETE; narrow paths)',
    );
  });
});

describe('formatCappedFiles', () => {
  it('不超过 5 个时返回逗号列表', () => {
    expect(formatCappedFiles(['a', 'b', 'c'])).toBe('a, b, c');
  });

  it('恰好 5 个时仍只返回逗号列表', () => {
    expect(formatCappedFiles(['a', 'b', 'c', 'd', 'e'])).toBe('a, b, c, d, e');
  });

  it('6 个时追加 and 1 more file（单数）', () => {
    expect(formatCappedFiles(['a', 'b', 'c', 'd', 'e', 'f'])).toBe('a, b, c, d, e and 1 more file');
  });

  it('7 个时追加 and 2 more files（复数）', () => {
    expect(formatCappedFiles(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toBe('a, b, c, d, e and 2 more files');
  });
});
