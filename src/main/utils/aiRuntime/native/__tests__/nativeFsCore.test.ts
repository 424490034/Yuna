/** 原生文件系统适配层测试：默认参数、路径归一与结果映射 */
import path from 'node:path';
import { glob, grep, hasMatch, normalizeGlobPaths, normalizeGrepPaths, search } from '../nativeFsCore';
import type {
  NativeGlobOptions,
  NativeGlobResult,
  NativeGrepOptions,
  NativeGrepResult,
  NativeSearchOptions,
  NativeSearchResult,
} from '../nativeTypes';
import { resetNativeAddonForTests, setNativeAddonForTests } from '../nativeAddonLoader';
import { makeLoadedNative, makeNativeApi } from './helpers/nativeTestApi';

/** 每个用例后清理注入 */
afterEach(() => {
  resetNativeAddonForTests();
});

describe('nativeFsCore', () => {
  it('grep 默认开启 hidden/gitignore 并透传选项', async () => {
    const seen: NativeGrepOptions[] = [];
    const result: NativeGrepResult = {
      matches: [],
      totalMatches: 0,
      filesWithMatches: 0,
      filesSearched: 0,
    };
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          grep: async (options) => {
            seen.push(options);
            return result;
          },
        }),
      ),
    );
    await expect(grep({ pattern: 'TODO', path: '/w' })).resolves.toBe(result);
    expect(seen[0]?.hidden).toBe(true);
    expect(seen[0]?.gitignore).toBe(true);
  });

  it('glob 默认递归且关闭 hidden', async () => {
    const seen: NativeGlobOptions[] = [];
    const result: NativeGlobResult = { matches: [], totalMatches: 0 };
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          glob: async (options) => {
            seen.push(options);
            return result;
          },
        }),
      ),
    );
    await glob({ pattern: '*.ts', path: '/w' });
    expect(seen[0]?.recursive).toBe(true);
    expect(seen[0]?.hidden).toBe(false);
  });

  it('grep 显式传入的 hidden/gitignore 覆盖默认值', async () => {
    const seen: NativeGrepOptions[] = [];
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          grep: async (options) => {
            seen.push(options);
            return { matches: [], totalMatches: 0, filesWithMatches: 0, filesSearched: 0 };
          },
        }),
      ),
    );
    await grep({ pattern: 'x', path: '/w', hidden: false, gitignore: false });
    expect(seen[0]?.hidden).toBe(false);
    expect(seen[0]?.gitignore).toBe(false);
  });

  it('grep 结果原样透传大文件窗口与二进制标记', async () => {
    const result: NativeGrepResult = {
      matches: [],
      totalMatches: 0,
      filesWithMatches: 0,
      filesSearched: 3,
      limitReached: true,
      skippedOversized: 2,
      binaryMatches: ['bin/a.dat'],
    };
    setNativeAddonForTests(makeLoadedNative(makeNativeApi({ grep: async () => result })));
    await expect(grep({ pattern: 'x', path: '/w' })).resolves.toBe(result);
  });

  it('glob 显式传入的 recursive/hidden/gitignore 覆盖默认值', async () => {
    const seen: NativeGlobOptions[] = [];
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          glob: async (options) => {
            seen.push(options);
            return { matches: [], totalMatches: 0 };
          },
        }),
      ),
    );
    await glob({ pattern: '*.ts', path: '/w', recursive: false, hidden: true, gitignore: false });
    expect(seen[0]?.recursive).toBe(false);
    expect(seen[0]?.hidden).toBe(true);
    expect(seen[0]?.gitignore).toBe(false);
  });

  it('glob 结果保留文件类型、mtime 与大小', async () => {
    const result: NativeGlobResult = {
      matches: [{ path: 'src/a.ts', fileType: 1, mtime: 1700000000000, size: 42 }],
      totalMatches: 1,
    };
    setNativeAddonForTests(makeLoadedNative(makeNativeApi({ glob: async () => result })));
    const globbed = await glob({ pattern: '*.ts', path: '/w' });
    expect(globbed.matches[0]?.fileType).toBe(1);
    expect(globbed.matches[0]?.mtime).toBe(1700000000000);
    expect(globbed.matches[0]?.size).toBe(42);
  });

  it('search 与 hasMatch 转发到原生 fs 能力', () => {
    const searchResult: NativeSearchResult = { matches: [], matchCount: 0, limitReached: false };
    const seen: NativeSearchOptions[] = [];
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          search: (_content, options) => {
            seen.push(options);
            return searchResult;
          },
          hasMatch: () => true,
        }),
      ),
    );
    expect(search('body', { pattern: 'b' })).toBe(searchResult);
    expect(seen[0]?.pattern).toBe('b');
    expect(hasMatch('body', 'b')).toBe(true);
  });

  it('归一化把相对路径还原为工作目录绝对路径', () => {
    const workingDir = path.resolve('/workspace');
    const grepResult: NativeGrepResult = {
      matches: [{ path: 'src/a.ts', lineNumber: 1, line: 'TODO' }],
      totalMatches: 1,
      filesWithMatches: 1,
      filesSearched: 1,
    };
    expect(normalizeGrepPaths(grepResult, workingDir).matches[0]?.path).toBe(
      path.resolve(workingDir, 'src/a.ts'),
    );
    const globResult: NativeGlobResult = {
      matches: [{ path: 'src/a.ts', fileType: 1 }],
      totalMatches: 1,
    };
    expect(normalizeGlobPaths(globResult, workingDir).matches[0]?.path).toBe(
      path.resolve(workingDir, 'src/a.ts'),
    );
  });
});
