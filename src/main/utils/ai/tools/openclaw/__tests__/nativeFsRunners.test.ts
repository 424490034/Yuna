/** grep/glob 原生适配层测试：结果整形与原生错误传播 */
import path from 'node:path';
import { tryNativeGrep } from '../grep/nativeRunner';
import { tryNativeGlob } from '../glob/nativeRunner';
import type { GrepToolParams } from '../grep/tool';
import type { GlobToolParams } from '../glob/tool';
import type { NativeGlobOptions, NativeGlobResult } from '../../../../aiRuntime/native/nativeTypes';
import {
  resetNativeAddonForTests,
  setNativeAddonForTests,
} from '../../../../aiRuntime/native/nativeAddonLoader';
import { makeLoadedNative, makeNativeApi } from '../../../../aiRuntime/native/__tests__/helpers/nativeTestApi';

/** 测试工作目录 */
const workingDir = path.resolve('/workspace');

/** 每个用例后清理原生注入 */
afterEach(() => {
  resetNativeAddonForTests();
});

/** 构造 grep 参数 */
function grepParams(overrides: Partial<GrepToolParams> = {}): GrepToolParams {
  return {
    pattern: 'TODO',
    path: workingDir,
    outputMode: 'content',
    headLimit: 100,
    ...overrides,
  } as GrepToolParams;
}

/** 构造 glob 参数 */
function globParams(overrides: Partial<GlobToolParams> = {}): GlobToolParams {
  return {
    pattern: '**/*.ts',
    cwd: workingDir,
    limit: 100,
    ...overrides,
  } as GlobToolParams;
}

describe('tryNativeGrep', () => {
  it('content 模式输出结构化字段', async () => {
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          grep: async () => ({
            matches: [
              {
                path: 'src/a.ts',
                lineNumber: 3,
                line: 'TODO fix',
                contextBefore: [{ lineNumber: 2, line: 'before' }],
                contextAfter: [{ lineNumber: 4, line: 'after' }],
              },
            ],
            totalMatches: 1,
            filesWithMatches: 1,
            filesSearched: 1,
          }),
        }),
      ),
    );
    const shaped = (await tryNativeGrep(grepParams(), workingDir)) as unknown as {
      success: boolean;
      outputMode: string;
      results?: Array<{
        relativePath: string;
        line: number;
        content: string;
        context?: Array<{ line: number; content: string }>;
      }>;
    };
    expect(shaped.success).toBe(true);
    expect(shaped.outputMode).toBe('content');
    expect(shaped.results?.[0]?.relativePath).toBe(path.join('src', 'a.ts'));
    expect(shaped.results?.[0]?.line).toBe(3);
    expect(shaped.results?.[0]?.context).toEqual([
      { line: 2, content: 'before' },
      { line: 4, content: 'after' },
    ]);
  });

  it('原生 grep 失败时向上抛出', async () => {
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          grep: async () => {
            throw new Error('native-grep-failed');
          },
        }),
      ),
    );
    await expect(tryNativeGrep(grepParams(), workingDir)).rejects.toThrow('native-grep-failed');
  });
});

describe('tryNativeGlob', () => {
  it('gitignore 命中结果由 ignore/maxDepth 后置过滤', async () => {
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          glob: async () => ({
            matches: [
              { path: 'a.ts', fileType: 1, mtime: 1, size: 10 },
              { path: 'skip/b.ts', fileType: 1, mtime: 2, size: 20 },
              { path: 'deep/x/c.ts', fileType: 1, mtime: 3, size: 30 },
            ],
            totalMatches: 3,
          }),
        }),
      ),
    );
    const shaped = (await tryNativeGlob(
      globParams({ ignore: ['skip/**'], maxDepth: 1 }),
      workingDir,
    )) as unknown as {
      success: boolean;
      total?: number;
      results?: Array<{ relativePath: string }>;
    };
    expect(shaped.success).toBe(true);
    expect(shaped.total).toBe(1);
    expect(shaped.results?.[0]?.relativePath).toBe('a.ts');
  });

  it('recursive 按 ** 决定是否递归目录', async () => {
    const glob = jest.fn(
      async (_options: NativeGlobOptions): Promise<NativeGlobResult> => ({ matches: [], totalMatches: 0 }),
    );
    setNativeAddonForTests(makeLoadedNative(makeNativeApi({ glob })));

    await tryNativeGlob(globParams({ pattern: '*.ts' }), workingDir);
    await tryNativeGlob(globParams({ pattern: '**/*.ts' }), workingDir);

    expect(glob.mock.calls[0]?.[0]).toMatchObject({ recursive: false });
    expect(glob.mock.calls[1]?.[0]).toMatchObject({ recursive: true });
  });

  it('原生 glob 失败时向上抛出', async () => {
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          glob: async () => {
            throw new Error('native-glob-failed');
          },
        }),
      ),
    );
    await expect(tryNativeGlob(globParams(), workingDir)).rejects.toThrow('native-glob-failed');
  });
});
