/** 原生加载器测试：注入、能力断言、版本探测与失败缓存 */
import path from 'node:path';
import {
  getNativeAddonInfo,
  getNativeApi,
  isNativeAvailable,
  resetNativeAddonForTests,
  resolveNativeAddonRoots,
  setNativeAddonForTests,
} from '../nativeAddonLoader';
import { PiNativesError, type NativeApi } from '../nativeTypes';
import { makeLoadedNative, makeNativeApi } from './helpers/nativeTestApi';

/** 每个用例后清理注入与缓存 */
afterEach(() => {
  resetNativeAddonForTests();
});

describe('nativeAddonLoader 根目录解析', () => {
  it('按环境变量、resources、构建目录顺序给出候选根', () => {
    const roots = resolveNativeAddonRoots({
      cwd: '/repo',
      envRoot: '/env-native',
      resourcesPath: '/resources',
    });
    expect(roots[0]).toBe('/env-native');
    expect(roots[1]).toBe(path.join('/resources', 'ide', 'node_modules'));
    expect(roots).toContain(path.join('/repo', 'build', 'ide', 'vendor'));
  });
});

describe('nativeAddonLoader 注入与能力断言', () => {
  it('注入后按能力返回同一原生 API', () => {
    const api = makeNativeApi();
    setNativeAddonForTests(makeLoadedNative(api));
    expect(getNativeApi('diff')).toBe(api);
    expect(getNativeApi('token')).toBe(api);
    expect(getNativeApi('fs')).toBe(api);
  });

  it('缺失必需导出时 fail-loud 并携带 Unavailable 码', () => {
    const partial = makeNativeApi();
    const broken = { ...partial } as unknown as Record<string, unknown>;
    delete broken.diffLines;
    setNativeAddonForTests(makeLoadedNative(broken as unknown as NativeApi));
    expect(() => getNativeApi('diff')).toThrow(PiNativesError);
    try {
      getNativeApi('diff');
    } catch (error) {
      expect((error as PiNativesError).code).toBe('Unavailable');
    }
  });

  it('isNativeAvailable 按能力返回可用性', () => {
    const basic = makeNativeApi({ diffLines: () => [] });
    setNativeAddonForTests(makeLoadedNative(basic));
    expect(isNativeAvailable('token')).toBe(true);
    const onlyVcs = makeNativeApi({ diffLines: undefined as unknown as NativeApi['diffLines'] });
    setNativeAddonForTests(makeLoadedNative(onlyVcs));
    expect(isNativeAvailable('diff')).toBe(false);
  });

  it('版本探测优先使用 __piNativesBuildVersion', () => {
    const api = makeNativeApi({ __piNativesBuildVersion: () => '19.2.1' });
    setNativeAddonForTests(makeLoadedNative(api, '19.0.0'));
    expect(getNativeAddonInfo()?.version).toBe('19.2.1');
  });

  it('注入 null 模拟不可用并缓存失败', () => {
    setNativeAddonForTests(null);
    expect(() => getNativeApi('diff')).toThrow(PiNativesError);
    expect(() => getNativeApi('fs')).toThrow(PiNativesError);
  });
});
