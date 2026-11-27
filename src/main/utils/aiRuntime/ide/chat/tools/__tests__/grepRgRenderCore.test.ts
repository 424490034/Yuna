/**
 * grepRgRenderCore 渲染测试：路径树分组、`*line|text` 命中/上下文、`...` 分隔、跨行标注、分页提示、无命中文案。
 */

import { GREP_RG_NO_MATCHES, renderGrepSelection } from '../grepRgRenderCore';
import type { GrepSelection } from '../grepRgSelectCore';

/** 构造选样结果 */
function sel(partial: Partial<GrepSelection>): GrepSelection {
  return { files: [], totalFiles: 0, truncated: false, nextSkip: 0, interleavedMatches: [], skipOverflow: false, ...partial };
}

describe('renderGrepSelection', () => {
  it('无命中返回固定文案', () => {
    expect(renderGrepSelection(sel({}), { isMultiScope: true })).toBe(GREP_RG_NO_MATCHES);
  });

  it('多文件按路径树分组，命中行 `*line|text`', () => {
    const text = renderGrepSelection(
      sel({
        files: [
          {
            path: 'src/a.ts',
            count: 1,
            matches: [{ filePath: 'src/a.ts', line: 3, endLine: 3, preview: 'const a = 1;', ranges: [] }],
          },
        ],
        totalFiles: 1,
      }),
      { isMultiScope: true },
    );
    expect(text).toContain('# src/');
    expect(text).toContain('## a.ts (1 match)');
    expect(text).toContain('*3|const a = 1;');
  });

  it('上下文行空格前缀，跨行命中标注 (+N)，不连续行以 `...` 分隔', () => {
    const text = renderGrepSelection(
      sel({
        files: [
          {
            path: 'a.ts',
            count: 3,
            matches: [
              { filePath: 'a.ts', line: 1, endLine: 3, preview: 'multi', ranges: [] },
              { filePath: 'a.ts', line: 2, endLine: 2, preview: 'ctx', ranges: [], isContext: true },
              { filePath: 'a.ts', line: 9, endLine: 9, preview: 'far', ranges: [] },
            ],
          },
        ],
        totalFiles: 1,
      }),
      { isMultiScope: true },
    );
    expect(text).toContain('*1|multi (+2)');
    expect(text).toContain(' 2|ctx');
    expect(text).toContain('...');
    expect(text).toContain('*9|far');
  });

  it('跨行命中逐行编号：首行带 (+N)，后续行按起始行递增', () => {
    const text = renderGrepSelection(
      sel({
        files: [
          {
            path: 'a.ts',
            count: 1,
            matches: [
              { filePath: 'a.ts', line: 10, endLine: 12, preview: 'one\ntwo\nthree', ranges: [] },
            ],
          },
        ],
        totalFiles: 1,
      }),
      { isMultiScope: true },
    );
    expect(text).toContain('*10|one (+2)');
    expect(text).toContain(' 11|two');
    expect(text).toContain(' 12|three');
    expect(text).not.toContain('*11|');
  });

  it('跨行命中的结束行参与不连续判断（不产生重复 `...`）', () => {
    const text = renderGrepSelection(
      sel({
        files: [
          {
            path: 'a.ts',
            count: 2,
            matches: [
              { filePath: 'a.ts', line: 1, endLine: 3, preview: 'a\nb\nc', ranges: [] },
              { filePath: 'a.ts', line: 4, endLine: 4, preview: 'd', ranges: [] },
            ],
          },
        ],
        totalFiles: 1,
      }),
      { isMultiScope: true },
    );
    expect(text).not.toContain('...');
    expect(text).toContain('*1|a (+2)');
    expect(text).toContain(' 2|b');
    expect(text).toContain(' 3|c');
    expect(text).toContain('*4|d');
  });

  it('截断附 skip 分页提示', () => {
    const text = renderGrepSelection(
      sel({
        files: [{ path: 'a.ts', count: 1, matches: [{ filePath: 'a.ts', line: 1, endLine: 1, preview: 'x', ranges: [] }] }],
        totalFiles: 25,
        truncated: true,
        nextSkip: 20,
      }),
      { isMultiScope: true },
    );
    expect(text).toContain('Use skip=20 for the next page');
  });

  it('omitPagination 时截断输出不附分页提示', () => {
    const text = renderGrepSelection(
      sel({
        files: [{ path: 'a.ts', count: 1, matches: [{ filePath: 'a.ts', line: 1, endLine: 1, preview: 'x', ranges: [] }] }],
        totalFiles: 25,
        truncated: true,
        nextSkip: 20,
      }),
      { isMultiScope: true, omitPagination: true },
    );
    expect(text).not.toContain('Use skip=');
    expect(text).not.toContain('Showing files');
  });

  it('仅每文件上限截断（无下一页）时不附分页提示', () => {
    const text = renderGrepSelection(
      sel({
        files: [{ path: 'a.ts', count: 30, matches: [{ filePath: 'a.ts', line: 1, endLine: 1, preview: 'x', ranges: [] }] }],
        totalFiles: 1,
        truncated: true,
        nextSkip: 1,
      }),
      { isMultiScope: true },
    );
    expect(text).not.toContain('Showing files');
  });

  it('单文件 scope 不渲染分组头', () => {
    const text = renderGrepSelection(
      sel({
        files: [{ path: 'a.ts', count: 1, matches: [{ filePath: 'a.ts', line: 1, endLine: 1, preview: 'x', ranges: [] }] }],
        totalFiles: 1,
      }),
      { isMultiScope: false },
    );
    expect(text).not.toContain('# ');
    expect(text).toContain('*1|x');
  });

  it('无命中且存在大文件部分覆盖 → headline 声明仅检索前 4MB 而非"不存在"', () => {
    const text = renderGrepSelection(sel({}), {
      isMultiScope: false,
      partialCoverageNote: 'large.txt (only first 4MB searched)',
    });
    expect(text).not.toBe(GREP_RG_NO_MATCHES);
    expect(text).toContain('No matches in searched content');
    expect(text).toContain('large.txt (only first 4MB searched)');
  });

  it('无命中且无部分覆盖 → 维持既有固定文案', () => {
    expect(renderGrepSelection(sel({}), { isMultiScope: false })).toBe(GREP_RG_NO_MATCHES);
  });
  it('skip 越界（无更多文件）→ 输出越界提示而非无命中', () => {
    const text = renderGrepSelection(sel({ files: [], totalFiles: 23, nextSkip: 23, skipOverflow: true }), {
      isMultiScope: true,
    });
    expect(text).toContain('23');
    expect(text).toContain('skip');
    expect(text).not.toBe(GREP_RG_NO_MATCHES);
  });

  it('真无命中（totalFiles=0）→ 维持固定无命中文案，与越界提示可区分', () => {
    const text = renderGrepSelection(sel({ files: [], totalFiles: 0, nextSkip: 0 }), {
      isMultiScope: true,
    });
    expect(text).toBe(GREP_RG_NO_MATCHES);
  });
});

describe('renderGrepSelection pagination offset', () => {
  it('skip>0 uses the real first/last file numbers', () => {
    const files = Array.from({ length: 5 }, (_, i) => ({
      path: `f${i}.ts`,
      count: 1,
      matches: [{ filePath: `f${i}.ts`, line: 1, endLine: 1, preview: 'x', ranges: [] }],
    }));
    const text = renderGrepSelection(
      sel({ files, totalFiles: 40, truncated: true, nextSkip: 25 }),
      { isMultiScope: true },
    );
    expect(text).toContain('Showing files 21-25 of 40');
    expect(text).not.toContain('Showing files 1-5');
  });

  it('每行按 512 列裁剪，输出总字节不超过 50KB', () => {
    const text = renderGrepSelection(
      sel({
        files: [{
          path: 'a.ts',
          count: 1,
          matches: [{ filePath: 'a.ts', line: 1, endLine: 1, preview: 'x'.repeat(1200), ranges: [] }],
        }],
        totalFiles: 1,
      }),
      { isMultiScope: true },
    );
    const hit = text.split('\n').find((line) => line.startsWith('*1|')) ?? '';
    expect(Buffer.byteLength(hit, 'utf8')).toBeLessThanOrEqual(512 + 10);
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThanOrEqual(50 * 1024 + 500);
  });
});