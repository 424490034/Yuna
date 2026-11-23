// info 编辑区间语法守卫：1k/10k 行文件只报告改动区间、基线差集去噪、全量守卫回归
import {
  guardEditedScriptSyntax,
  guardFileSyntax,
  guardFileSyntaxForEdit,
} from '../editSyntaxGuardCore';

/** 生成合法 TS 文件（含 1-based 行注释，便于断言行号） */
function buildValidSource(lines: number): string {
  return Array.from({ length: lines }, (_, index) => `export const value${index} = ${index};`).join(
    '\n',
  );
}

/** 把某一行替换为内容（保持总行数不变） */
function replaceLine(source: string, line: number, text: string): string {
  const rows = source.split('\n');
  rows[line - 1] = text;
  return rows.join('\n');
}

describe('guardEditedScriptSyntax 编辑区间过滤', () => {
  it('10k 行文件中间行破坏语法：只报告改动行邻域', async () => {
    const before = buildValidSource(10_000);
    const after = replaceLine(before, 5_000, 'export const broken = ;');
    const result = await guardEditedScriptSyntax({
      content: after,
      fileName: 'source.ts',
      baselineContent: before,
      ranges: [{ startLine: 5_000, endLine: 5_000 }],
    });
    expect(result.source).toBe('compiler');
    expect(result.ok).toBe(false);
    expect(result.issues.length).toBeGreaterThan(0);
    for (const issue of result.issues) {
      expect(issue.line).toBeGreaterThanOrEqual(4_998);
      expect(issue.line).toBeLessThanOrEqual(5_002);
    }
  });

  it('编辑前已有语法错误：基线差集只保留新引入的问题', async () => {
    const valid = buildValidSource(1_000);
    const before = replaceLine(valid, 10, 'export const legacy = ;');
    const after = replaceLine(before, 500, 'export const fresh = ;');
    const result = await guardEditedScriptSyntax({
      content: after,
      fileName: 'source.ts',
      baselineContent: before,
      ranges: [{ startLine: 500, endLine: 500 }],
    });
    expect(result.ok).toBe(false);
    expect(result.issues.every((issue) => issue.line >= 498 && issue.line <= 502)).toBe(true);
  });

  it('区间外既有错误在无基线时被包含区间过滤（不阻断本次编辑）', async () => {
    const before = buildValidSource(1_000);
    const after = replaceLine(before, 900, 'export const broken = ;');
    const result = await guardEditedScriptSyntax({
      content: after,
      fileName: 'source.ts',
      ranges: [{ startLine: 100, endLine: 110 }],
    });
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
  });
});

describe('guardFileSyntaxForEdit 分派与回归', () => {
  it('1k/10k 行合法脚本通过全量守卫', async () => {
    const oneK = await guardFileSyntax('src/one.ts', buildValidSource(1_000));
    const tenK = await guardFileSyntax('src/ten.ts', buildValidSource(10_000));
    expect(oneK.ok).toBe(true);
    expect(tenK.ok).toBe(true);
    expect(oneK.source).toBe('compiler');
    expect(tenK.source).toBe('compiler');
  });

  it('JSON 编辑区间外的既有错误不重复报告', async () => {
    const rows = Array.from({ length: 20 }, (_, index) => `  "k${index}": ${index},`);
    const before = ['{', '  "broken": ,', ...rows.slice(1), '}'].join('\n');
    const after = ['{', '  "broken": ,', ...rows.slice(1, 17), '  "k17": 99,', ...rows.slice(18), '}'].join('\n');
    const result = await guardFileSyntaxForEdit({
      relPath: 'pkg.json',
      content: after,
      baselineContent: before,
      ranges: [{ startLine: 19, endLine: 19 }],
    });
    expect(result.source).toBe('exact');
    expect(result.ok).toBe(true);
  });

  it('不支持的扩展名保持未检查语义', async () => {
    const result = await guardFileSyntaxForEdit({
      relPath: 'README.md',
      content: '((( ',
      ranges: [{ startLine: 1, endLine: 1 }],
    });
    expect(result.checked).toBe(false);
    expect(result.ok).toBe(true);
  });
});
