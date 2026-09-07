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

  it('filterGlobMatches 按上限截断', () => {
    const candidates = ['a.ts', 'b.ts', 'c.md'];
    expect(filterGlobMatches(candidates, '*.ts')).toEqual(['a.ts', 'b.ts']);
    expect(filterGlobMatches(candidates, '*.ts', 1)).toEqual(['a.ts']);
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
