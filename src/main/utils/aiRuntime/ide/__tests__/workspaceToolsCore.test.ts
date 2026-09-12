import {
  isBinaryFileExtension,
  renderReadFileWithLineNumbers,
  matchGlobPattern,
  filterGlobMatches,
  compileGrepRegExp,
  grepFileContent,
  formatGrepHits,
} from '../chat/workspaceToolsCore';

describe('workspaceToolsCore 读/搜工具纯核心', () => {
  it('isBinaryFileExtension 判定二进制扩展名', () => {
    expect(isBinaryFileExtension('a/b.png')).toBe(true);
    expect(isBinaryFileExtension('a/b.WEBP')).toBe(true);
    expect(isBinaryFileExtension('a/b.ts')).toBe(false);
    expect(isBinaryFileExtension('README')).toBe(false);
  });

  it('renderReadFileWithLineNumbers 带行号分页并报告截断', () => {
    const content = ['l0', 'l1', 'l2', 'l3'].join('\n');
    const full = renderReadFileWithLineNumbers(content, 1, 2000);
    expect(full.truncated).toBe(false);
    expect(full.text).toContain('1→l0');
    expect(full.text).toContain('4→l3');
    const page = renderReadFileWithLineNumbers(content, 2, 2);
    expect(page.text).toContain('2→l1');
    expect(page.text).toContain('3→l2');
    expect(page.text).not.toContain('4→l3');
    expect(page.truncated).toBe(true);
    expect(page.totalLines).toBe(4);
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

  it('grepFileContent 返回行级命中并支持 filesWithMatches', () => {
    const re = compileGrepRegExp('foo', true)!;
    expect(re).not.toBeNull();
    const hits = grepFileContent('a.ts', 'foo\nbar\nFOO baz', re, {});
    expect(hits).toEqual([
      { path: 'a.ts', line: 1, text: 'foo' },
      { path: 'a.ts', line: 3, text: 'FOO baz' },
    ]);
    const fwm = grepFileContent('a.ts', 'foo', re, { filesWithMatches: true });
    expect(fwm).toEqual([{ path: 'a.ts', line: 0, text: '' }]);
    const none = grepFileContent('a.ts', 'qux', re, {});
    expect(none).toEqual([]);
  });

  it('compileGrepRegExp 非法模式返回 null', () => {
    expect(compileGrepRegExp('([', false)).toBeNull();
    expect(compileGrepRegExp('valid', false)).not.toBeNull();
  });

  it('formatGrepHits 输出 ripgrep 风格与空结果提示', () => {
    expect(formatGrepHits([])).toBe('No matches.');
    const text = formatGrepHits([{ path: 'a.ts', line: 3, text: 'const x = 1' }]);
    expect(text).toBe('a.ts:3: const x = 1');
    // info filesWithMatches 模式（line=0）仅输出路径
    expect(formatGrepHits([{ path: 'b.ts', line: 0, text: '' }])).toBe('b.ts');
  });
});
