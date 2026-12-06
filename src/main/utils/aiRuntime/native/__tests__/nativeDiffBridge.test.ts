/** 行 run 桥接测试：直接使用原生 diff 结果并传播原生错误 */
import { computeLineRuns } from '../nativeDiffBridge';
import { resetNativeAddonForTests, setNativeAddonForTests } from '../nativeAddonLoader';
import { makeLoadedNative, makeNativeApi } from './helpers/nativeTestApi';

/** 每个用例后清理原生注入 */
afterEach(() => {
  resetNativeAddonForTests();
});

describe('nativeDiffBridge', () => {
  it('直接返回原生 diffLineRuns 结果', () => {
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

  it('原生失败时向调用方传播错误', () => {
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          diffLineRuns: () => {
            throw new Error('native-failed');
          },
        }),
      ),
    );
    expect(() => computeLineRuns(['a'], ['b'])).toThrow('native-failed');
  });
});
