/** 原生模块测试桩：提供完整 API 形状并按能力覆盖 */
import type { LoadedNativeAddon } from '../../nativeAddonLoader';
import type { NativeApi } from '../../nativeTypes';

/** 未实现方法占位：调用即抛错，仅用于满足类型形状 */
const notImplemented = (): never => {
  throw new Error('not-implemented');
};

/** 构造完整原生 API，可用 overrides 覆盖单个能力 */
export function makeNativeApi(overrides: Partial<NativeApi> = {}): NativeApi {
  const base: NativeApi = {
    diffLines: notImplemented,
    diffWords: notImplemented,
    diffLineRuns: notImplemented,
    diffLineRunsWithin: notImplemented,
    structuredPatchHunks: notImplemented,
    countTokens: notImplemented,
    Encoding: {},
    grep: notImplemented,
    glob: notImplemented,
    search: notImplemented,
    hasMatch: notImplemented,
  };
  return { ...base, ...overrides };
}

/** 构造注入用已加载模块 */
export function makeLoadedNative(api: NativeApi, version: string | null = 'test'): LoadedNativeAddon {
  return {
    api,
    info: {
      root: null,
      addonPath: null,
      version,
      source: 'injected',
      versionSkew: false,
    },
  };
}
