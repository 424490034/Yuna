/**
 * grepRgSelectCore 选中测试：每文件上限、文件窗口、skip 分页、round-robin 交错、空结果。
 */

import type { RgSearchMatch } from '../../../../../nodeServer/server/ideAsync/searchRgCore';

import {
  GREP_RG_FILE_WINDOW,
  GREP_RG_PER_FILE_MULTI,
  GREP_RG_PER_FILE_SINGLE,
  selectGrepMatches,
} from '../grepRgSelectCore';

/** 构造一条命中 */
function mk(filePath: string, line: number): RgSearchMatch {
  return { filePath, line, endLine: line, preview: `L${line}`, ranges: [{ start: 0, end: 1 }] };
}

/** 构造一条上下文行 */
function mkContext(filePath: string, line: number): RgSearchMatch {
  return { filePath, line, endLine: line, preview: `C${line}`, ranges: [], isContext: true };
}

/** 生成某文件 n 条命中 */
function mkFile(filePath: string, n: number): RgSearchMatch[] {
  return Array.from({ length: n }, (_, i) => mk(filePath, i + 1));
}

describe('selectGrepMatches 每文件上限', () => {
  it('多文件 scope 每文件上限 10（观测总数保留）', () => {
    const result = selectGrepMatches({ matches: mkFile('a.ts', 15), isMultiScope: true });
    expect(result.files).toHaveLength(1);
    expect(result.files[0].count).toBe(15);
    expect(result.files[0].matches.filter((m) => m.isContext !== true)).toHaveLength(GREP_RG_PER_FILE_MULTI);
    expect(result.truncated).toBe(true);
  });

  it('单文件 scope 每文件上限 50', () => {
    const result = selectGrepMatches({ matches: mkFile('a.ts', 80), isMultiScope: false });
    expect(result.files[0].matches.filter((m) => m.isContext !== true)).toHaveLength(GREP_RG_PER_FILE_SINGLE);
  });

  it('上下文行不计入每文件配额与命中计数', () => {
    const matches = [...mkFile('a.ts', 10), ...Array.from({ length: 20 }, (_, i) => mkContext('a.ts', i + 1))];
    const result = selectGrepMatches({ matches, isMultiScope: true });
    expect(result.files[0].count).toBe(10);
    // info 上下文行随命中保留，但不算配额，因此不触发截断
    expect(result.files[0].matches).toHaveLength(30);
    expect(result.truncated).toBe(false);
  });

  it('超过上限的命中与后续上下文一并丢弃', () => {
    const matches = [...mkFile('a.ts', 12), ...Array.from({ length: 5 }, (_, i) => mkContext('a.ts', i + 20))];
    const result = selectGrepMatches({ matches, isMultiScope: true });
    expect(result.files[0].count).toBe(12);
    expect(result.files[0].matches.filter((m) => m.isContext !== true)).toHaveLength(GREP_RG_PER_FILE_MULTI);
    expect(result.files[0].matches.filter((m) => m.isContext === true)).toHaveLength(0);
    expect(result.truncated).toBe(true);
  });
});

describe('selectGrepMatches 文件窗口与分页', () => {
  it('文件窗口 20，超出标记截断', () => {
    const matches = Array.from({ length: 25 }, (_, i) => mk(`f${i}.ts`, 1));
    const result = selectGrepMatches({ matches, isMultiScope: true });
    expect(result.files).toHaveLength(GREP_RG_FILE_WINDOW);
    expect(result.totalFiles).toBe(25);
    expect(result.truncated).toBe(true);
    expect(result.nextSkip).toBe(GREP_RG_FILE_WINDOW);
  });

  it('skip 翻页返回后续文件窗口', () => {
    const matches = Array.from({ length: 25 }, (_, i) => mk(`f${i}.ts`, 1));
    const result = selectGrepMatches({ matches, isMultiScope: true, skip: 20 });
    expect(result.files).toHaveLength(5);
    expect(result.files[0].path).toBe('f20.ts');
    expect(result.nextSkip).toBe(25);
  });
});

describe('selectGrepMatches round-robin', () => {
  it('两文件交替取命中（上下文行不参与交错）', () => {
    const matches = [...mkFile('a.ts', 2), mkContext('a.ts', 3), ...mkFile('b.ts', 2)];
    const result = selectGrepMatches({ matches, isMultiScope: true });
    expect(result.interleavedMatches.map((m) => m.filePath)).toEqual(['a.ts', 'b.ts', 'a.ts', 'b.ts']);
  });
});

describe('selectGrepMatches 空结果', () => {
  it('无命中返回空分组', () => {
    const result = selectGrepMatches({ matches: [], isMultiScope: true });
    expect(result.files).toEqual([]);
    expect(result.totalFiles).toBe(0);
    expect(result.truncated).toBe(false);
  });
});
