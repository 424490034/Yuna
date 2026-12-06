/** 原生加载器测试：注入、能力断言、版本探测与失败缓存 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getNativeAddonInfo,
  getNativeApi,
  isNativeAvailable,
  resetNativeAddonForTests,
  resolveNativeAddonPath,
  resolveNativeAddonRoots,
  setNativeAddonForTests,
} from '../nativeAddonLoader';
import { IdeNativesError, type NativeApi } from '../nativeTypes';
import { makeLoadedNative, makeNativeApi } from './helpers/nativeTestApi';

/** 当前平台标签 */
const platformTag = `${process.platform}-${process.arch}`;

/** 已创建的临时目录，用例后统一清理 */
const tempRoots: string[] = [];

/** 创建临时根目录 */
function tempRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-native-'));
  tempRoots.push(root);
  return root;
}

/** 在指定目录写入空 addon 文件 */
function writeAddon(addonPath: string): void {
  fs.mkdirSync(path.dirname(addonPath), { recursive: true });
  fs.writeFileSync(addonPath, '');
}

/** 每个用例后清理注入、缓存与临时目录 */
afterEach(() => {
  resetNativeAddonForTests();
  for (const root of tempRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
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

describe('nativeAddonLoader 候选路径', () => {
  it('优先解析 @yuna-platform/ide-natives/native 布局的 addon', () => {
    const root = tempRoot();
    const addon = path.join(root, '@yuna-platform', 'ide-natives', 'native', `yuna_natives.${platformTag}.node`);
    writeAddon(addon);
    expect(resolveNativeAddonPath({ envRoot: root, cwd: root })).toEqual({ root, addonPath: addon });
  });

  it('解析 @yuna-platform/ide-natives-<tag> 平台 leaf 布局的 addon', () => {
    const root = tempRoot();
    const addon = path.join(root, '@yuna-platform', `ide-natives-${platformTag}`, `yuna_natives.${platformTag}.node`);
    writeAddon(addon);
    expect(resolveNativeAddonPath({ envRoot: root, cwd: root })).toEqual({ root, addonPath: addon });
  });

  it('旧 @oh-my-pi/pi-natives 布局仅作诊断，不作为加载来源', () => {
    const root = tempRoot();
    writeAddon(path.join(root, '@oh-my-pi', `pi-natives-${platformTag}`, `pi_natives.${platformTag}.node`));
    expect(resolveNativeAddonPath({ envRoot: root, cwd: root })).toBeNull();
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
    expect(() => getNativeApi('diff')).toThrow(IdeNativesError);
    try {
      getNativeApi('diff');
    } catch (error) {
      expect((error as IdeNativesError).code).toBe('Unavailable');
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

  it('版本探测优先使用 __yunaNativesBuildVersion', () => {
    const api = makeNativeApi({ __yunaNativesBuildVersion: () => '19.4.1' });
    setNativeAddonForTests(makeLoadedNative(api, '19.0.0'));
    expect(getNativeAddonInfo()?.version).toBe('19.4.1');
  });

  it('缺失 yuna 探测时回退到旧 __piNativesBuildVersion', () => {
    const api = makeNativeApi({ __piNativesBuildVersion: () => '19.2.1' });
    setNativeAddonForTests(makeLoadedNative(api, '19.0.0'));
    expect(getNativeAddonInfo()?.version).toBe('19.2.1');
  });

  it('yuna 探测优先于旧探测', () => {
    const api = makeNativeApi({
      __yunaNativesBuildVersion: () => '19.4.1',
      __piNativesBuildVersion: () => '19.2.1',
    });
    setNativeAddonForTests(makeLoadedNative(api, '19.0.0'));
    expect(getNativeAddonInfo()?.version).toBe('19.4.1');
  });

  it('注入 null 模拟不可用并缓存失败', () => {
    setNativeAddonForTests(null);
    expect(() => getNativeApi('diff')).toThrow(IdeNativesError);
    expect(() => getNativeApi('fs')).toThrow(IdeNativesError);
  });
});
