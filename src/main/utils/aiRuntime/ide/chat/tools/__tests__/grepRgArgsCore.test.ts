/**
 * grepRgArgsCore 纯映射测试：默认值、路径拆分、scope 判定、type/glob 与内置排除。
 */

import {
  GREP_RG_INTERNAL_TOTAL_CAP,
  GREP_RG_MAX_FILE_BYTES,
  buildGrepRgSearchParams,
  collectExplicitFileTargets,
  splitGrepPathList,
} from '../grepRgArgsCore';

describe('collectExplicitFileTargets', () => {
  it('仅返回显式文件目标（剥离选择器/排除目录与 glob）', () => {
    expect(collectExplicitFileTargets('src/a.ts;lib/;b.md:1-5;*.ts')).toEqual(['src/a.ts', 'b.md']);
  });
});

describe('splitGrepPathList', () => {
  it('缺省/空白返回根目录', () => {
    expect(splitGrepPathList()).toEqual(['.']);
    expect(splitGrepPathList('  ')).toEqual(['.']);
  });

  it('`;` 分隔并归一（去 ./、去尾斜杠、反斜杠转正斜杠）', () => {
    expect(splitGrepPathList('src; lib/; .\\a.ts')).toEqual(['src', 'lib', 'a.ts']);
  });
});

describe('buildGrepRgSearchParams 默认值', () => {
  it('默认大小写敏感 + 遵循 gitignore + 4MiB 窗口 + 内部上限', () => {
    const { rg, isMultiScope } = buildGrepRgSearchParams({ root: '/w', pattern: 'Foo' });
    expect(rg.matchCase).toBe(true);
    expect(rg.respectGitIgnore).toBe(true);
    expect(rg.maxFileSize).toBe(GREP_RG_MAX_FILE_BYTES);
    expect(rg.maxResults).toBe(GREP_RG_INTERNAL_TOTAL_CAP);
    expect(rg.directory).toBe('/w');
    expect(isMultiScope).toBe(true);
  });

  it('显式关闭大小写与 gitignore', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', case: false, gitignore: false });
    expect(rg.matchCase).toBe(false);
    expect(rg.respectGitIgnore).toBe(false);
  });

  it('内置排除含依赖目录与版本库元数据', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x' });
    expect(rg.exclude).toEqual(expect.arrayContaining(['**/node_modules', '**/.git']));
  });
});

describe('buildGrepRgSearchParams scope 判定', () => {
  it('目录目标以 `<dir>/**` 收窄且为多文件 scope', () => {
    const { rg, isMultiScope } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'src' });
    expect(rg.include).toContain('src/**');
    expect(isMultiScope).toBe(true);
  });

  it('单文件目标为单文件 scope，include 含该文件', () => {
    const { rg, isMultiScope } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'src/a.ts' });
    expect(rg.include).toContain('src/a.ts');
    expect(isMultiScope).toBe(false);
  });

  it('多路径条目为多文件 scope', () => {
    const { isMultiScope } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'a.ts;b.ts' });
    expect(isMultiScope).toBe(true);
  });
});

describe('buildGrepRgSearchParams 行范围选择器', () => {
  it('剥离 `path:N-M` 选择器，路径入 include，范围入 selectors', () => {
    const { rg, selectors, isMultiScope } = buildGrepRgSearchParams({
      root: '/w',
      pattern: 'x',
      path: 'src/a.ts:50-100',
    });
    expect(rg.include).toContain('src/a.ts');
    expect(selectors).toEqual([{ path: 'src/a.ts', ranges: [{ startLine: 50, endLine: 100 }] }]);
    expect(isMultiScope).toBe(false);
  });
});

describe('buildGrepRgSearchParams 过滤', () => {
  it('type 过滤展开为扩展名 glob', () => {
    const { rg, isMultiScope } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', type: 'ts' });
    expect(rg.include).toEqual(expect.arrayContaining(['*.ts', '*.tsx']));
    expect(isMultiScope).toBe(true);
  });

  it('glob 过滤追加为 include', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', glob: '**/*.md' });
    expect(rg.include).toContain('**/*.md');
  });
});
