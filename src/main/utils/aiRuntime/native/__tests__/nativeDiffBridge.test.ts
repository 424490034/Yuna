/** 行 run 对拍桥测试：原生不可用时与 jsdiff 完全一致 */
import { diffArrays } from 'diff';
import { computeLineRuns } from '../nativeDiffBridge';
import { resetNativeAddonForTests, setNativeAddonForTests } from '../nativeAddonLoader';
import { makeLoadedNative, makeNativeApi } from './helpers/nativeTestApi';

/** 原始环境变量快照 */
const originalFlag = process.env.YUNA_NATIVE_DIFF;

/** 每个用例后恢复开关与注入 */
afterEach(() => {
  resetNativeAddonForTests();
  if (originalFlag === undefined) {
    delete process.env.YUNA_NATIVE_DIFF;
  } else {
    process.env.YUNA_NATIVE_DIFF = originalFlag;
  }
});

describe('nativeDiffBridge', () => {
  it('开关关闭时回退 diffArrays 且 run 形状一致', () => {
    process.env.YUNA_NATIVE_DIFF = '0';
    const oldLines = ['a', 'b', 'c'];
    const newLines = ['a', 'x', 'c'];
    const expected = diffArrays(oldLines, newLines).map((run) => ({
      count: run.value.length,
      added: run.added === true,
      removed: run.removed === true,
    }));
    expect(computeLineRuns(oldLines, newLines)).toEqual(expected);
  });

  it('开关开启且原生可用时使用原生 run', () => {
    process.env.YUNA_NATIVE_DIFF = '1';
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          diffLineRuns: () => [{ count: 3, added: false, removed: false }],
        }),
      ),
    );
    expect(computeLineRuns(['a'], ['a'])).toEqual([
      { count: 3, added: false, removed: false },
    ]);
  });

  it('原生调用抛错时回退 jsdiff', () => {
    process.env.YUNA_NATIVE_DIFF = '1';
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          diffLineRuns: () => {
            throw new Error('native-failed');
          },
        }),
      ),
    );
    expect(computeLineRuns(['a'], ['b'])).toEqual([
      { count: 1, added: false, removed: true },
      { count: 1, added: true, removed: false },
    ]);
  });
});
