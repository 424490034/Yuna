/**
 * magicViewCore 测试 — 长文件摘要、重复行定位、行号引用与长度裁剪
 */
import { blockEnd, fileLines, fileViews } from '../magicViewCore';

/** `count` 个八行函数 step0…；stepN 起始行号为 8*N+1（行尾空行计两行） */
function longSource(count: number): string {
  return Array.from({ length: count }, (_, n) =>
    [
      `export function step${n}(input: number): number {`,
      '\tconst doubled = input * 2;',
      `\tif (doubled > ${n}) {`,
      `\t\treturn doubled - ${n};`,
      '\t}',
      '\treturn doubled;',
      '}',
      '',
      '',
    ].join('\n'),
  ).join('');
}

describe('fileLines / blockEnd', () => {
  it('末尾换行不产生空行', () => {
    expect(fileLines('a\nb\n')).toEqual(['a', 'b']);
    expect(fileLines('a\nb')).toEqual(['a', 'b']);
  });

  it('返回缩进块的最后一行', () => {
    const lines = ['function a() {', '  if (x) {', '    y();', '  }', '}', ''];
    expect(blockEnd(lines, 0)).toBe(4);
    expect(blockEnd(lines, 1)).toBe(3);
  });
});

describe('fileViews', () => {
  const long = longSource(50);
  const markers = (text: string) => text.split('\n').filter((line) => line.startsWith('⋮'));

  it('长文件展示命名行、其代码块、上下文与头尾，其后为全文件', () => {
    const [excerpt, whole] = fileViews(
      long,
      'In `step30()`, replace `return doubled - 30;` with `return doubled + 30;`.',
    );
    expect(excerpt.partial).toBe(true);
    expect(markers(excerpt.text)).toEqual([
      '⋮ lines 13-228 not shown',
      '⋮ lines 260-388 not shown',
    ]);
    expect(excerpt.text).toContain(
      '241-247\texport function step30(input: number): number {\n242\t\tconst doubled = input * 2;',
    );
    expect(excerpt.text.startsWith('1-7\texport function step0(')).toBe(true);
    expect(whole).toEqual({
      partial: false,
      text: expect.stringContaining('\n100\t\t\treturn doubled - 12;\n'),
    });
  });

  it('重复行由其他命名行定位，并读取行号引用', () => {
    const [repeated] = fileViews(
      long,
      'In `step30()`, change `const doubled = input * 2;` to `const doubled = input * 3;`.',
    );
    expect(repeated.text).toContain('\n242\t\tconst doubled = input * 2;\n');
    expect(repeated.text).not.toContain('\n202\t');
    expect(repeated.text).not.toContain('\n322\t');
    expect(markers(repeated.text)).toHaveLength(2);

    const [byNumber] = fileViews(long, 'Delete lines 120-121 and line 300.');
    expect(markers(byNumber.text)).toEqual([
      '⋮ lines 13-107 not shown',
      '⋮ lines 134-287 not shown',
      '⋮ lines 313-388 not shown',
    ]);
  });

  it('短文件、未命名任何行或命名过多时展示全文件', () => {
    const whole = (content: string, change: string) => fileViews(content, change).map((view) => view.partial);
    expect(whole('function f() {\n  return 1;\n}\n', 'In `f`, delete `  return 1;`.')).toEqual([false]);
    expect(whole(long, 'Tidy up the error handling.')).toEqual([false]);
    const many = Array.from({ length: 25 }, (_, n) => `\`step${2 * n}(\``).join(', ');
    expect(whole(long, `Add a comment above each of ${many}.`)).toEqual([false]);
  });

  it('丢弃超过长度上限的视图', () => {
    const named = 'In `step30()`, return `doubled + 30`.';
    expect(fileViews(long, named, 4000).map((view) => view.partial)).toEqual([true]);
    expect(fileViews(long, 'Tidy up the error handling.', 4000)).toEqual([]);
  });
});
