import * as path from 'node:path';

import { globCandidateCap, openclawGlobTool } from '../tool';
import type { NativeGlobOptions, NativeGlobResult } from '../../../../../aiRuntime/native/nativeTypes';
import {
  resetNativeAddonForTests,
  setNativeAddonForTests,
} from '../../../../../aiRuntime/native/nativeAddonLoader';
import { makeLoadedNative, makeNativeApi } from '../../../../../aiRuntime/native/__tests__/helpers/nativeTestApi';

/** 测试工作目录 */
const workingDir = path.resolve('/workspace');

/** 每个用例后清理原生注入 */
afterEach(() => {
  resetNativeAddonForTests();
});

describe('openclawGlob 结果限制与候选上限', () => {
  it('候选硬上限至少 2000，随 limit 放大', () => {
    expect(globCandidateCap(10)).toBe(2000);
    expect(globCandidateCap(500)).toBe(5000);
    expect(globCandidateCap(1000)).toBe(10000);
  });

  it('limit 截断结果并保留 total/truncated', async () => {
    const matches = Array.from({ length: 5 }, (_, index) => ({
      path: `file-${index}.txt`,
      fileType: 1 as const,
      mtime: index,
      size: 10,
    }));
    const glob = jest.fn(
      async (_options: NativeGlobOptions): Promise<NativeGlobResult> => ({ matches, totalMatches: matches.length }),
    );
    setNativeAddonForTests(makeLoadedNative(makeNativeApi({ glob })));

    const result = await openclawGlobTool.execute({
      pattern: '**/*.txt',
      cwd: workingDir,
      limit: 2,
    });

    const shaped = result as {
      success: boolean;
      total?: number;
      returned?: number;
      truncated?: boolean;
      results?: unknown[];
    };
    expect(shaped.success).toBe(true);
    expect(shaped.total).toBe(5);
    expect(shaped.returned).toBe(2);
    expect(shaped.truncated).toBe(true);
    expect(shaped.results).toHaveLength(2);

    expect(glob).toHaveBeenCalledWith(
      expect.objectContaining({
        gitignore: true,
        fileType: 1,
        maxResults: 2000,
      }),
    );
  });
});
