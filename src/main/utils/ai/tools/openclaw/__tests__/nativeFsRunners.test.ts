/** grep/glob 原生运行器测试：结果形状、忽略与深度后置过滤 */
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

/** 测试用工作目录 */
const workingDir = path.resolve('/workspace');

/** 原始原生开关快照 */
const originalFlag = process.env.YUNA_NATIVE_FS;

/** 每个用例前开启原生能力 */
beforeEach(() => {
  process.env.YUNA_NATIVE_FS = '1';
});

/** 每个用例后清理注入并恢复开关 */
afterEach(() => {
  resetNativeAddonForTests();
  if (originalFlag === undefined) {
    delete process.env.YUNA_NATIVE_FS;
  } else {
    process.env.YUNA_NATIVE_FS = originalFlag;
  }
});

/** 构造 grep 参数 */
function grepParams(overrides: Partial<GrepToolParams> = {}): GrepToolParams {
  return {
    pattern: 'TODO',
    path: workingDir,
    outputMode: 'content',
    headLimit: 100,
    maxFileSize: 10 * 1024 * 1024,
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
  it('content 模式输出与旧结构兼容的字段', async () => {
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
    } | null;
    expect(shaped?.success).toBe(true);
    expect(shaped?.outputMode).toBe('content');
    expect(shaped?.results?.[0]?.relativePath).toBe(path.join('src', 'a.ts'));
    expect(shaped?.results?.[0]?.line).toBe(3);
    expect(shaped?.results?.[0]?.context).toEqual([
      { line: 2, content: 'before' },
      { line: 4, content: 'after' },
    ]);
  });

  it('invertMatch 时不走原生', async () => {
    expect(await tryNativeGrep(grepParams({ invertMatch: true }), workingDir)).toBeNull();
  });
});

describe('tryNativeGlob', () => {
  it('gitignore 语义由原生负责，ignore/maxDepth 在 JS 后置过滤', async () => {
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
    } | null;
    expect(shaped?.success).toBe(true);
    expect(shaped?.total).toBe(1);
    expect(shaped?.results?.[0]?.relativePath).toBe('a.ts');
  });

  it('extglob 方言回退旧实现', async () => {
    expect(await tryNativeGlob(globParams({ pattern: '**/*.@(ts|js)' }), workingDir)).toBeNull();
  });

  it('recursive 仅由 ** 决定，根目录 glob 不递归', async () => {
    const glob = jest.fn(
      async (_options: NativeGlobOptions): Promise<NativeGlobResult> => ({ matches: [], totalMatches: 0 }),
    );
    setNativeAddonForTests(makeLoadedNative(makeNativeApi({ glob })));

    await tryNativeGlob(globParams({ pattern: '*.ts' }), workingDir);
    await tryNativeGlob(globParams({ pattern: '**/*.ts' }), workingDir);

    expect(glob.mock.calls[0]?.[0]).toMatchObject({ recursive: false });
    expect(glob.mock.calls[1]?.[0]).toMatchObject({ recursive: true });
  });
});
