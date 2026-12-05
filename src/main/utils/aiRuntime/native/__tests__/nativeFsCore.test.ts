/** 原生文件系统适配层测试：默认参数、路径归一与结果映射 */
import path from 'node:path';
import { glob, grep, normalizeGlobPaths, normalizeGrepPaths } from '../nativeFsCore';
import type { NativeGlobOptions, NativeGlobResult, NativeGrepOptions, NativeGrepResult } from '../nativeTypes';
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
