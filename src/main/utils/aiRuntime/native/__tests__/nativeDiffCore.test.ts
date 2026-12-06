/** 原生 diff 适配层测试：入参校验、能力转发与行数组往返 */
import {
  diffLineRunsOfLines,
  diffLineRunsWithin,
  diffLines,
  diffWords,
  structuredPatchHunks,
} from '../nativeDiffCore';
import { IdeNativesError } from '../nativeTypes';
import { resetNativeAddonForTests, setNativeAddonForTests } from '../nativeAddonLoader';
import { makeLoadedNative, makeNativeApi } from './helpers/nativeTestApi';

/** 每个用例后清理注入 */
afterEach(() => {
  resetNativeAddonForTests();
});

describe('nativeDiffCore', () => {
  it('diffLines/diffWords 原样返回原生结果', () => {
    const lines = [{ value: 'a\n', count: 1, added: false, removed: false }];
    const words = [{ value: 'b', count: 1, added: true, removed: false }];
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          diffLines: () => lines,
          diffWords: () => words,
        }),
      ),
    );
    expect(diffLines('a', 'a')).toEqual(lines);
    expect(diffWords('a', 'b')).toEqual(words);
  });

  it('diffLineRunsOfLines 用换行拼装后调用原生', () => {
    const seen: Array<[string, string]> = [];
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          diffLineRuns: (oldText, newText) => {
            seen.push([oldText, newText]);
            return [{ count: 1, added: true, removed: false }];
          },
        }),
      ),
    );
    expect(diffLineRunsOfLines(['a', 'b'], ['a', 'c'])).toEqual([
      { count: 1, added: true, removed: false },
    ]);
    expect(seen).toEqual([['a\nb', 'a\nc']]);
  });

  it('结构化补丁透传 context 参数', () => {
    let captured = -1;
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          structuredPatchHunks: (_oldText, _newText, context) => {
            captured = context ?? -1;
            return [];
          },
        }),
      ),
    );
    structuredPatchHunks('a', 'b', 3);
    expect(captured).toBe(3);
  });

  it('非字符串入参抛 BadRequest', () => {
    setNativeAddonForTests(makeLoadedNative(makeNativeApi({ diffLines: () => [] })));
    expect(() => diffLines(1 as unknown as string, 'b')).toThrow(IdeNativesError);
    try {
      diffLines('a', 2 as unknown as string);
    } catch (error) {
      expect((error as IdeNativesError).code).toBe('BadRequest');
    }
  });

  it('diffLineRunsWithin 拒绝非法 maxEdits 并透传合法值', () => {
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          diffLineRunsWithin: (_oldText, _newText, maxEdits) => [
            { count: maxEdits, added: false, removed: false },
          ],
        }),
      ),
    );
    expect(() => diffLineRunsWithin('a', 'b', -1)).toThrow(IdeNativesError);
    expect(diffLineRunsWithin('a', 'b', 2)).toEqual([{ count: 2, added: false, removed: false }]);
  });
});
