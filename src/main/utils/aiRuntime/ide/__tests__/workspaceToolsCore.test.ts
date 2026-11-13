import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  isBinaryFileExtension,
  isPathAllowedRead,
  renderReadFileWithLineNumbers,
  matchGlobPattern,
  filterGlobMatches,
  compileGrepRegExp,
  grepFileContent,
  formatGrepHits,
} from '../chat/workspaceToolsCore';
import { listWorkspaceRelativeFiles } from '../chat/workspaceContextCore';

describe('workspaceToolsCore 读/搜工具纯核心', () => {
  it('isPathAllowedRead 工作区根与额外可读根白名单', () => {
    const ws = path.resolve('/ws');
    const skillDir = path.resolve('/ws/.yuna/skills/demo');
    // info 工作区内路径恒放行
    expect(isPathAllowedRead(path.join(ws, 'src/a.ts'), ws)).toBe(true);
    // info 工作区外且无额外根：拒绝
    expect(isPathAllowedRead(path.resolve('/outside/f.txt'), ws)).toBe(false);
    // info 激活 skill 目录后其资源放行（readableRoots 语义）
    expect(isPathAllowedRead(path.join(skillDir, 'ref.md'), ws, [skillDir])).toBe(true);
    // info 额外根外的路径仍拒绝
    expect(isPathAllowedRead(path.resolve('/outside/f.txt'), ws, [skillDir])).toBe(false);
    // info 空根条目跳过不误放行
    expect(isPathAllowedRead(path.resolve('/outside/f.txt'), ws, ['', skillDir])).toBe(false);
  });

  it('isBinaryFileExtension 判定二进制扩展名', () => {
    expect(isBinaryFileExtension('a/b.png')).toBe(true);
    expect(isBinaryFileExtension('a/b.WEBP')).toBe(true);
    expect(isBinaryFileExtension('a/b.ts')).toBe(false);
    expect(isBinaryFileExtension('README')).toBe(false);
  });

  it('renderReadFileWithLineNumbers 带行号分页并报告截断/越界', () => {
    const content = ['l0', 'l1', 'l2', 'l3'].join('\n');
    const full = renderReadFileWithLineNumbers(content, 1, 2000);
    expect(full.truncated).toBe(false);
    expect(full.text).toContain('     1|l0');
    expect(full.text).toContain('     4|l3');
    const page = renderReadFileWithLineNumbers(content, 2, 2);
    expect(page.text).toContain('     2|l1');
    expect(page.text).toContain('     3|l2');
    expect(page.text).not.toContain('     4|l3');
    expect(page.truncated).toBe(true);
    expect(page.totalLines).toBe(4);
    // info offset 越界标记（read_file 工具据此报 past end of file）
    const pastEnd = renderReadFileWithLineNumbers(content, 9, 10);
    expect(pastEnd.pastEnd).toBe(true);
    const inRange = renderReadFileWithLineNumbers(content, 4, 10);
    expect(inRange.pastEnd).toBe(false);
  });

  it('renderReadFileWithLineNumbers 超长单行文件按字符上限截断（行数限制对 minified 内容无效）', () => {
    // info 12 万字符的单行文件：行数 limit 拦不住，字符闸兜底
    const singleLine = 'a'.repeat(120_000);
    const out = renderReadFileWithLineNumbers(singleLine, 1, 2000);
    expect(out.charsTruncated).toBe(true);
    expect(out.text.length).toBeLessThanOrEqual(51_000);
    // info 单行文件无行数截断（truncated 仅指行数），字符截断由 charsTruncated 承载
    expect(out.truncated).toBe(false);
    // info 正常小文件不触发字符截断
    const small = renderReadFileWithLineNumbers('hello', 1, 2000);
    expect(small.charsTruncated).toBe(false);
  });

  it('字符闸截断行中时 lastCompleteLine 停在截断点前的完整行', () => {
    // info 多行文件，每行 2 万字符：字符闸 5 万约容下 2 行（含行号前缀），第 3 行被拦腰截断
    const lines = Array.from({ length: 6 }, (_, i) => `${'b'.repeat(20_000)}-${i + 1}`);
    const out = renderReadFileWithLineNumbers(lines.join('\n'), 1, 2000);
    expect(out.charsTruncated).toBe(true);
    // info 半截行不完整：完整展示的末行号早于行数窗口末行（6）
    expect(out.lastCompleteLine).toBeLessThan(6);
    expect(out.lastCompleteLine).toBeGreaterThanOrEqual(1);
    // info 无字符截断时完整末行 = 窗口末行
    const normal = renderReadFileWithLineNumbers('a\nb\nc', 1, 2000);
    expect(normal.charsTruncated).toBe(false);
    expect(normal.lastCompleteLine).toBe(3);
  });

  it('renderReadFileWithLineNumbers 超宽行按列宽截断并附明确标记', () => {
    const longLine = `${'x'.repeat(900)}-tail`;
    const out = renderReadFileWithLineNumbers(`ok\n${longLine}\nend`, 1, 2000);
    expect(out.columnTruncated).toBe(true);
    expect(out.columnFirstLine).toBe(2);
    expect(out.columnLastLine).toBe(2);
    expect(out.text).toContain('[Some lines truncated to 512 chars]');
    expect(out.text).toContain('…');
    // info 截断后的单行显示宽度受预算约束（含行号前缀与省略号）
    const cutRow = out.text.split('\n').find((row) => row.includes('…')) ?? '';
    expect(cutRow.length).toBeLessThanOrEqual(512);
  });

  it('renderReadFileWithLineNumbers 普通行不追加列宽标记', () => {
    const out = renderReadFileWithLineNumbers('a\nb\nc', 1, 2000);
    expect(out.columnTruncated).toBe(false);
    expect(out.text).not.toContain('Some lines truncated');
  });

  it('matchGlobPattern 支持 ** 与单段 *', () => {
    expect(matchGlobPattern('src/a/b.ts', 'src/**/*.ts')).toBe(true);
    expect(matchGlobPattern('src/b.ts', 'src/**/*.ts')).toBe(true);
    expect(matchGlobPattern('a/x.ts', 'src/**/*.ts')).toBe(false);
    expect(matchGlobPattern('pkg.json', '*.json')).toBe(true);
    expect(matchGlobPattern('a/pkg.json', '*.json')).toBe(false);
    expect(matchGlobPattern('src/index.ts', 'src/?.ts')).toBe(false);
    expect(matchGlobPattern('src/x.ts', 'src/?.ts')).toBe(true);
  });

  it('matchGlobPattern 尾部 ** 匹配目录下任意文件（minimatch 语义）', () => {
    expect(matchGlobPattern('src/a.ts', 'src/**')).toBe(true);
    expect(matchGlobPattern('src/a/b/c.ts', 'src/**')).toBe(true);
    expect(matchGlobPattern('other/a.ts', 'src/**')).toBe(false);
    expect(matchGlobPattern('any/deep/file.md', '**')).toBe(true);
    expect(matchGlobPattern('file.md', '**')).toBe(true);
  });

  it('matchGlobPattern 支持花括号交替与字符类', () => {
    expect(matchGlobPattern('src/a.ts', 'src/{a,b}.ts')).toBe(true);
    expect(matchGlobPattern('src/b.ts', 'src/{a,b}.ts')).toBe(true);
    expect(matchGlobPattern('src/c.ts', 'src/{a,b}.ts')).toBe(false);
    expect(matchGlobPattern('src/a.ts', 'src/[ab].ts')).toBe(true);
    expect(matchGlobPattern('src/c.ts', 'src/[ab].ts')).toBe(false);
    expect(matchGlobPattern('src/c.ts', 'src/[!ab].ts')).toBe(true);
  });

  it('matchGlobPattern 支持大小写不敏感选项', () => {
    expect(matchGlobPattern('SRC/Index.TS', 'src/index.ts')).toBe(false);
    expect(matchGlobPattern('SRC/Index.TS', 'src/index.ts', { caseInsensitive: true })).toBe(true);
  });

  it('filterGlobMatches 排序 + 截断并报告全量命中数', () => {
    const candidates = ['b.ts', 'a.ts', 'c.md', 'd.ts'];
    const result = filterGlobMatches(candidates, '*.ts');
    expect(result.hits).toEqual(['a.ts', 'b.ts', 'd.ts']);
    expect(result.totalMatches).toBe(3);
    const limited = filterGlobMatches(candidates, '*.ts', { limit: 1 });
    expect(limited.hits).toEqual(['a.ts']);
    expect(limited.totalMatches).toBe(3);
  });

  it('grepFileContent 返回行级命中并支持 files_with_matches/count 模式', () => {
    const re = compileGrepRegExp('foo', true)!;
    expect(re).not.toBeNull();
    const hits = grepFileContent('a.ts', 'foo\nbar\nFOO baz', re, {});
    expect(hits).toEqual([
      { path: 'a.ts', line: 1, text: 'foo', isMatch: true },
      { path: 'a.ts', line: 3, text: 'FOO baz', isMatch: true },
    ]);
    const fwm = grepFileContent('a.ts', 'foo', re, { outputMode: 'files_with_matches' });
    expect(fwm).toEqual([{ path: 'a.ts', line: 0, text: '', isMatch: true }]);
    const count = grepFileContent('a.ts', 'foo\nbar\nFOO baz', re, { outputMode: 'count' });
    expect(count).toEqual([{ path: 'a.ts', line: 2, text: '2', isMatch: true }]);
    const none = grepFileContent('a.ts', 'qux', re, {});
    expect(none).toEqual([]);
  });

  it('grepFileContent 支持上下文行与 multiline 跨行匹配', () => {
    const re = compileGrepRegExp('needle', false)!;
    const content = 'a\nneedle\nb\nc\nneedle\nd';
    const withCtx = grepFileContent('a.ts', content, re, { contextBefore: 1, contextAfter: 1 });
    // info 直接断言窗口：行1(needle)+行0(a)+行2(b)、行4(needle)+行3(c)+行5(d)
    expect(withCtx.map((h) => `${h.line}${h.isMatch ? '*' : ''}`)).toEqual([
      '1', '2*', '3', '4', '5*', '6',
    ]);
    const ml = compileGrepRegExp('needle[\\s\\S]{0,3}end', false, true)!;
    const mlHits = grepFileContent('a.ts', 'x\nneedle end\ny', ml, {});
    expect(mlHits).toEqual([
      { path: 'a.ts', line: 2, text: 'needle end', isMatch: true },
    ]);
  });

  it('compileGrepRegExp 非法模式返回 null', () => {
    expect(compileGrepRegExp('([', false)).toBeNull();
    expect(compileGrepRegExp('valid', false)).not.toBeNull();
  });

  it('formatGrepHits 输出 ripgrep 风格与空结果提示', () => {
    expect(formatGrepHits([])).toBe(
      'No matches. Check spelling or broaden the pattern / path filters.',
    );
    const text = formatGrepHits([{ path: 'a.ts', line: 3, text: 'const x = 1', isMatch: true }]);
    expect(text).toBe('a.ts:3: const x = 1');
    // info 上下文行用 - 分隔符
    const ctxText = formatGrepHits([
      { path: 'a.ts', line: 2, text: 'ctx', isMatch: false },
      { path: 'a.ts', line: 3, text: 'hit', isMatch: true },
    ]);
    expect(ctxText).toBe('a.ts-2- ctx\na.ts:3: hit');
    // info files_with_matches 模式（line=0）仅输出路径
    expect(formatGrepHits([{ path: 'b.ts', line: 0, text: '', isMatch: true }])).toBe('b.ts');
  });
});

describe('listWorkspaceRelativeFiles 枚举顺序与配额语义', () => {
  it('当前层文件先于子目录收集：根级文件不会被深层大目录挤掉配额', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'yuna-glob-'));
    try {
      // info aaa/ 11 个文件填满配额（字母序先于 package.json），复现根级文件漏枚举
      mkdirSync(path.join(root, 'aaa'));
      for (let i = 1; i <= 11; i++) {
        writeFileSync(path.join(root, 'aaa', `f${String(i).padStart(2, '0')}.ts`), 'x');
      }
      mkdirSync(path.join(root, 'zdir'));
      writeFileSync(path.join(root, 'zdir', 'README.md'), 'x');
      writeFileSync(path.join(root, 'package.json'), '{}');

      const files = await listWorkspaceRelativeFiles(root, 12);
      // info 当前层文件优先：package.json 第一位，配额耗尽只丢深层 zdir
      expect(files[0]).toBe('package.json');
      expect(files).toHaveLength(12);
      expect(files).not.toContain('zdir/README.md');

      // info 无上限枚举（glob/grep/@ 展开调用形态）：全量收集 + 匹配后截断
      const all = await listWorkspaceRelativeFiles(root, Infinity);
      expect(all).toHaveLength(13);
      expect(all).toContain('package.json');
      expect(all).toContain('zdir/README.md');

      // info 端到端：无上限候选集 + 精确 pattern 命中根级 package.json
      const hits = filterGlobMatches(all, 'package.json');
      expect(hits.hits).toEqual(['package.json']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
