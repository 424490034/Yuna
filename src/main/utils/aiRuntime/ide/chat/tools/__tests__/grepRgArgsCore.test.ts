/**
 * grepRgArgsCore 纯映射测试：默认值、路径拆分、scope 判定、type/glob 与内置排除。
 */

import {
  GREP_RG_INTERNAL_TOTAL_CAP,
  GREP_RG_MAX_FILE_BYTES,
  buildGrepRgSearchParams,
  collectExplicitFileTargets,
  resolveGrepPathForRoot,
  splitGrepPathList,
} from '../grepRgArgsCore';
import { GREP_RG_PER_FILE_MULTI, GREP_RG_PER_FILE_SINGLE } from '../grepRgSelectCore';
import { DEFAULT_SEARCH_SETTINGS } from '../../../../../../../shared/ide/searchSettings';

describe('collectExplicitFileTargets', () => {
  it('仅返回显式文件目标（剥离选择器/排除目录与 glob）', () => {
    expect(collectExplicitFileTargets('src/a.ts;lib/;b.md:1-5;*.ts')).toEqual(['src/a.ts', 'b.md']);
  });

  it('识别绝对文件目标（用于超大文件提示）', () => {
    expect(collectExplicitFileTargets('/w/big.bin')).toEqual(['/w/big.bin']);
    expect(collectExplicitFileTargets('src/a.ts;/other/b.ts')).toEqual(['src/a.ts', '/other/b.ts']);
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

describe('resolveGrepPathForRoot', () => {
  it('缺省 path 返回根目录 `.`', () => {
    expect(resolveGrepPathForRoot(undefined, '/w')).toBe('.');
  });

  it('相对条目原样保留（相对该根）', () => {
    expect(resolveGrepPathForRoot('src; lib/', '/w')).toBe('src;lib');
  });

  it('根内绝对条目转为根相对路径（反斜杠归一正斜杠）', () => {
    expect(resolveGrepPathForRoot('/w/src/a.ts', '/w')).toBe('src/a.ts');
    expect(resolveGrepPathForRoot('/w/src/views/system/menu', '/w')).toBe('src/views/system/menu');
  });

  it('根外绝对条目被丢弃；该根无适用条目时返回 null', () => {
    expect(resolveGrepPathForRoot('/other/src/a.ts', '/w')).toBeNull();
  });

  it('混合条目：仅保留该根适用项（相对条目对所有根生效）', () => {
    expect(resolveGrepPathForRoot('/w/a.ts;/other/b.ts', '/w')).toBe('a.ts');
    expect(resolveGrepPathForRoot('/w/a.ts;/other/b.ts', '/other')).toBe('b.ts');
    expect(resolveGrepPathForRoot('src;/other/b.ts', '/w')).toBe('src');
    expect(resolveGrepPathForRoot('src;/other/b.ts', '/other')).toBe('src;b.ts');
  });

  it('保留行范围选择器后缀', () => {
    expect(resolveGrepPathForRoot('/w/src/a.ts:50-100', '/w')).toBe('src/a.ts:50-100');
  });

  it('绝对条目等于根时归一为根目录 `.`', () => {
    expect(resolveGrepPathForRoot('/w', '/w')).toBe('.');
  });

  // info Windows 盘符冒号与行范围选择器冒号并存：仅限 win32 断言（CI 跨平台安全）
  const itWin = process.platform === 'win32' ? it : it.skip;
  itWin('Windows 盘符绝对路径解析正确（区分盘符冒号与选择器冒号）', () => {
    expect(resolveGrepPathForRoot('D:/w/src/a.ts', 'D:/w')).toBe('src/a.ts');
    expect(resolveGrepPathForRoot('D:\\w\\src\\a.ts', 'D:/w')).toBe('src/a.ts');
    expect(resolveGrepPathForRoot('D:/w/src/a.ts:50-100', 'D:/w')).toBe('src/a.ts:50-100');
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

  it('未传上下文时默认不附带上下文行（前 0 后 0）', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x' });
    expect(rg.contextBefore).toBeUndefined();
    expect(rg.contextAfter).toBeUndefined();
  });

  it('显式 context=0 关闭默认上下文', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', context: 0 });
    expect(rg.contextBefore).toBeUndefined();
    expect(rg.contextAfter).toBeUndefined();
  });

  it('context 同时作用于前后上下文', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', context: 2 });
    expect(rg.contextBefore).toBe(2);
    expect(rg.contextAfter).toBe(2);
  });

  it('before/after 覆盖 context，0 不产生上下文参数', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', context: 3, before: 1, after: 0 });
    expect(rg.contextBefore).toBe(1);
    expect(rg.contextAfter).toBeUndefined();
  });

  it('上下文行数超过上限时截断到 20', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', context: 99 });
    expect(rg.contextBefore).toBe(20);
    expect(rg.contextAfter).toBe(20);
  });

  it('内置排除含依赖目录与版本库元数据', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x' });
    expect(rg.exclude).toEqual(expect.arrayContaining(['**/node_modules', '**/.git']));
  });

  it('多文件与单文件分别下发每文件命中预算（上限 +1 用于探测截断）', () => {
    const multi = buildGrepRgSearchParams({ root: '/w', pattern: 'x' }).rg;
    expect(multi.maxCountPerFile).toBe(GREP_RG_PER_FILE_MULTI + 1);
    const single = buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'src/a.ts' }).rg;
    expect(single.maxCountPerFile).toBe(GREP_RG_PER_FILE_SINGLE + 1);
  });

  it('行范围选择器存在时放大每文件预算，覆盖范围外的命中', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'src/a.ts:50-100' });
    expect(rg.maxCountPerFile).toBeGreaterThanOrEqual(100);
  });
});

describe('buildGrepRgSearchParams scope 判定', () => {
  it('目录目标以 `<dir>/**` 收窄到 pathGlobs 且为多文件 scope', () => {
    const { rg, isMultiScope } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'src' });
    expect(rg.pathGlobs).toContain('src/**');
    expect(rg.include).toBeUndefined();
    expect(isMultiScope).toBe(true);
  });

  it('单文件目标为单文件 scope，pathGlobs 含该文件', () => {
    const { rg, isMultiScope } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'src/a.ts' });
    expect(rg.pathGlobs).toContain('src/a.ts');
    expect(isMultiScope).toBe(false);
  });

  it('多路径条目为多文件 scope', () => {
    const { isMultiScope } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'a.ts;b.ts' });
    expect(isMultiScope).toBe(true);
  });

  it('含 glob 的 path 条目仍入 include（保留搜索框展开语义）', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'src/**/*.ts' });
    expect(rg.include).toContain('src/**/*.ts');
    expect(rg.pathGlobs).toBeUndefined();
  });

  it('literalPaths 命中时不解析 `:N-M`（字面优先）', () => {
    const { rg, selectors } = buildGrepRgSearchParams({
      root: '/w',
      pattern: 'x',
      path: 'src/a.ts:1-2',
      literalPaths: ['src/a.ts:1-2'],
    });
    expect(selectors).toEqual([]);
    expect(rg.pathGlobs).toContain('src/a.ts:1-2');
  });
});

describe('buildGrepRgSearchParams 行范围选择器', () => {
  it('剥离 `path:N-M` 选择器，路径入 pathGlobs，范围入 selectors', () => {
    const { rg, selectors, isMultiScope } = buildGrepRgSearchParams({
      root: '/w',
      pattern: 'x',
      path: 'src/a.ts:50-100',
    });
    expect(rg.pathGlobs).toContain('src/a.ts');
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

describe('buildGrepRgSearchParams !glob 排除', () => {
  it('path 条目的 !glob 进入排除集且不进入 include', () => {
    const { rg, isMultiScope } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: '!*.test.ts' });
    expect(rg.include).toBeUndefined();
    expect(rg.exclude).toEqual(expect.arrayContaining(['*.test.ts']));
    // info 仅排除项时搜索范围回落整根，按多文件口径处理
    expect(isMultiScope).toBe(true);
  });

  it('目录目标 + 排除条目同时生效', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'src;!vendor' });
    expect(rg.pathGlobs).toEqual(['src/**']);
    expect(rg.include).toBeUndefined();
    expect(rg.exclude).toEqual(expect.arrayContaining(['vendor']));
  });

  it('glob 参数中的 !token 进入排除集', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', glob: '**/*.ts !**/*.spec.ts' });
    expect(rg.include).toEqual(['**/*.ts']);
    expect(rg.exclude).toEqual(expect.arrayContaining(['**/*.spec.ts']));
  });

  it('字面存在的 !name 文件按字面路径检索而非排除', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: '!note.txt', literalPaths: ['!note.txt'] });
    expect(rg.pathGlobs).toEqual(['!note.txt']);
    expect(rg.exclude).not.toEqual(expect.arrayContaining(['!note.txt']));
    expect(rg.include).toBeUndefined();
  });
});

describe('resolveGrepPathForRoot 与 buildGrepRgSearchParams 组合（多根寻址回归护栏）', () => {
  it('参考项目绝对路径解析后不再产生绝对 glob（原假阴性根因）', () => {
    const refRel = resolveGrepPathForRoot('/ref/src/views/system/menu', '/ref');
    expect(refRel).toBe('src/views/system/menu');
    const { rg } = buildGrepRgSearchParams({ root: '/ref', pattern: 'login', path: refRel ?? '' });
    expect(rg.pathGlobs).toEqual(expect.arrayContaining(['src/views/system/menu/**']));
    // info 关键护栏：pathGlobs/include 不得残留绝对路径条目（否则展开为永不命中的 glob）
    const allGlobs = [...(rg.pathGlobs ?? []), ...(rg.include ?? [])];
    expect(allGlobs.some((g) => /^[A-Za-z]:\//.test(g) || g.startsWith('//'))).toBe(false);
  });

  it('工作区绝对文件+选择器解析为根相对 pathGlobs 与选择器', () => {
    const rel = resolveGrepPathForRoot('/w/src/a.ts:50-100', '/w');
    const { rg, selectors } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: rel ?? '' });
    expect(rg.pathGlobs).toEqual(['src/a.ts']);
    expect(selectors).toEqual([{ path: 'src/a.ts', ranges: [{ startLine: 50, endLine: 100 }] }]);
  });
});

describe('buildGrepRgSearchParams 用户搜索设置', () => {
  it('过滤/忽略/符号链接/编码/文件大小上限取用户设置', () => {
    const { rg } = buildGrepRgSearchParams({
      root: '/w',
      pattern: 'x',
      gitignore: true,
      searchSettings: {
        ...DEFAULT_SEARCH_SETTINGS,
        searchExclude: ['**/dist'],
        filesExclude: ['**/out'],
        useIgnoreFiles: false,
        respectGitIgnore: true,
        useGlobalIgnoreFiles: true,
        useParentIgnoreFiles: true,
        followSymlinks: true,
        encoding: 'gbk',
        maxFileSizeMb: 1,
        smartCase: false,
        aiUseIdeSearchSettings: true,
      },
    });
    expect(rg.exclude).toEqual(expect.arrayContaining(['**/dist', '**/out', '**/node_modules']));
    expect(rg.respectGitIgnore).toBe(false);
    expect(rg.respectGlobalIgnore).toBe(true);
    expect(rg.respectParentIgnore).toBe(true);
    expect(rg.followSymlinks).toBe(true);
    expect(rg.encoding).toBe('gbk');
    expect(rg.maxFileSize).toBe(1024 * 1024);
    expect(rg.smartCase).toBe(false);
  });

  it('关闭使用排除设置时仅保留兜底排除', () => {
    const { rg } = buildGrepRgSearchParams({
      root: '/w',
      pattern: 'x',
      searchSettings: {
        ...DEFAULT_SEARCH_SETTINGS,
        respectExcludeSettings: false,
        searchExclude: ['**/dist'],
        filesExclude: ['**/out'],
        aiUseIdeSearchSettings: true,
      },
    });
    expect(rg.exclude).not.toContain('**/dist');
    expect(rg.exclude).not.toContain('**/out');
    expect(rg.exclude).toEqual(expect.arrayContaining(['**/node_modules', '**/.git']));
  });

  it('关闭继承开关时使用 oh-my-pi 宽口径默认范围', () => {
    const { rg } = buildGrepRgSearchParams({
      root: '/w',
      pattern: 'x',
      gitignore: false,
      searchSettings: {
        ...DEFAULT_SEARCH_SETTINGS,
        aiUseIdeSearchSettings: false,
        searchExclude: ['**/dist'],
        filesExclude: ['**/out'],
        useIgnoreFiles: false,
        respectGitIgnore: false,
        useGlobalIgnoreFiles: false,
        useParentIgnoreFiles: false,
        followSymlinks: true,
      },
    });
    expect(rg.exclude).toEqual(['**/.git', '**/node_modules']);
    expect(rg.respectGitIgnore).toBe(true);
    expect(rg.respectGlobalIgnore).toBe(true);
    expect(rg.respectParentIgnore).toBe(true);
    expect(rg.followSymlinks).toBe(false);
    expect(rg.smartCase).toBe(false);
  });
});
describe('buildGrepRgSearchParams 隐藏文件开关', () => {
  it('继承设置时 includeHidden 随 scope（IDE 继承开启 → false）', () => {
    const { rg } = buildGrepRgSearchParams({
      root: '/w',
      pattern: 'x',
      searchSettings: {
        ...DEFAULT_SEARCH_SETTINGS,
        aiUseIdeSearchSettings: true,
      },
    });
    expect(rg.includeHidden).toBe(false);
  });

  it('无搜索设置时保持默认包含隐藏文件（includeHidden=true）', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x' });
    expect(rg.includeHidden).toBe(true);
  });
});

describe('buildGrepRgSearchParams 二进制语义', () => {
  it('显式命名文件按文本搜索（textMode=true）', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'assets/logo.png' });
    expect(rg.textMode).toBe(true);
  });

  it('多个显式文件同样按文本搜索', () => {
    const { rg } = buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'a.bin;b.dat' });
    expect(rg.textMode).toBe(true);
  });

  it('目录或 glob 范围保持跳过二进制（textMode 缺省）', () => {
    expect(buildGrepRgSearchParams({ root: '/w', pattern: 'x' }).rg.textMode).toBeUndefined();
    expect(buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'src' }).rg.textMode).toBeUndefined();
    expect(buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'src/a.ts;lib' }).rg.textMode).toBeUndefined();
    expect(buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: '*.bin' }).rg.textMode).toBeUndefined();
  });

  it('显式文件叠加类型/glob 过滤时不放宽为文本模式', () => {
    expect(
      buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'a.bin', type: 'ts' }).rg.textMode,
    ).toBeUndefined();
    expect(
      buildGrepRgSearchParams({ root: '/w', pattern: 'x', path: 'a.bin', glob: '*.md' }).rg.textMode,
    ).toBeUndefined();
  });

  it('无扩展名的显式文件（执行层确认存在）按文本搜索', () => {
    const { rg, isMultiScope } = buildGrepRgSearchParams({
      root: '/w',
      pattern: 'x',
      path: 'bin/rustc',
      explicitFilePaths: ['bin/rustc'],
    });
    expect(rg.textMode).toBe(true);
    expect(rg.pathGlobs).toEqual(['bin/rustc']);
    expect(isMultiScope).toBe(false);
  });

  it('多个无扩展名显式文件同样按文本搜索', () => {
    const { rg } = buildGrepRgSearchParams({
      root: '/w',
      pattern: 'x',
      path: 'bin/rustc;bin/cargo',
      explicitFilePaths: ['bin/rustc', 'bin/cargo'],
    });
    expect(rg.textMode).toBe(true);
    expect(rg.pathGlobs).toEqual(['bin/rustc', 'bin/cargo']);
  });

  it('未确认存在的无扩展名目录保持目录语义（不启用文本模式）', () => {
    const { rg } = buildGrepRgSearchParams({
      root: '/w',
      pattern: 'x',
      path: 'tools/rustc',
      explicitFilePaths: [],
    });
    expect(rg.textMode).toBeUndefined();
    expect(rg.pathGlobs).toEqual(['tools/rustc/**']);
  });

  it('无扩展名显式文件叠加类型/glob 过滤时不放宽为文本模式', () => {
    expect(
      buildGrepRgSearchParams({
        root: '/w',
        pattern: 'x',
        path: 'bin/rustc',
        explicitFilePaths: ['bin/rustc'],
        type: 'ts',
      }).rg.textMode,
    ).toBeUndefined();
    expect(
      buildGrepRgSearchParams({
        root: '/w',
        pattern: 'x',
        path: 'bin/rustc',
        explicitFilePaths: ['bin/rustc'],
        glob: '*.md',
      }).rg.textMode,
    ).toBeUndefined();
  });
});
