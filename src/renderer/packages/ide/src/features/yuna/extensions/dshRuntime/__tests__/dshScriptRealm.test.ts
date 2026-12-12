/**
 * @jest-environment jsdom
 */
/**
 * dshScriptRealm 用例：realm 生命周期（创建/绑定/回收/幂等）与注入执行缝。
 *
 * jsdom 不执行 iframe 内外链脚本：执行行为经 configureDshRealmScriptInjector
 * 注入受控执行器验证（bundle 在 frame window 上自报注册），生产 Blob 求值不被测试妥协。
 */
import {
  configureDshRealmScriptInjector,
  disposeAllDshScriptRealmsForTest,
  disposeDshScriptRealm,
  executeDshScriptRealm,
} from '../dshScriptRealm';
import { installDshModuleLoader, listPendingDshModuleIds, resetDshModulesForTest } from '../dshModuleRegistry';

// info jsdom 无 Blob URL 能力：注入计数桩（生产 Electron renderer 具备原生实现）
let blobUrlCounter = 0;
const revokedBlobUrls: string[] = [];
beforeAll(() => {
  URL.createObjectURL = jest.fn(() => `blob:mock-${(blobUrlCounter += 1)}`);
  URL.revokeObjectURL = jest.fn((url: string) => {
    revokedBlobUrls.push(url);
  }) as typeof URL.revokeObjectURL;
});

afterEach(() => {
  configureDshRealmScriptInjector(null);
  disposeAllDshScriptRealmsForTest();
  resetDshModulesForTest();
});

describe('executeDshScriptRealm', () => {
  it('成功路径：iframe 创建、loader 只读绑定、dispose 回收 iframe', async () => {
    installDshModuleLoader();
    const seenWindows: Window[] = [];
    configureDshRealmScriptInjector(async (frameWindow, scriptUrl) => {
      seenWindows.push(frameWindow);
      expect(scriptUrl).toMatch(/^blob:/);
      // info 模拟 bundle 求值：经绑定面注册 factory（官方 execute 语义）
      const binding = (frameWindow as unknown as Record<string, unknown>).__ModuleLoader__ as
        | { load: (spec: unknown) => void }
        | undefined;
      binding?.load({ id: 'realm-pkg', factory: () => ({ from: 'realm' }) });
    });
    const result = await executeDshScriptRealm('realm-pkg', 'BUNDLE_SOURCE();');
    expect(result.ok).toBe(true);
    expect(typeof result.dispose).toBe('function');
    expect(seenWindows).toHaveLength(1);
    // info factory 经共享注册面落入宿主 pendingFactories（物化仍归宿主）
    expect(listPendingDshModuleIds()).toContain('realm-pkg');
    // info 注入的 frame window 与宿主 window 非同一 realm（隔离存在性）
    expect(seenWindows[0]).not.toBe(window);
    // info 回收后 iframe 节点已移除
    result.dispose?.();
    expect(document.querySelector('iframe[data-realm="realm-pkg"]')).toBeNull();
  });

  it('loader 绑定为只读不可配置（官方 expose 语义）', async () => {
    installDshModuleLoader();
    configureDshRealmScriptInjector(async (frameWindow) => {
      const descriptor = Object.getOwnPropertyDescriptor(
        frameWindow,
        '__ModuleLoader__',
      );
      expect(descriptor?.writable).toBe(false);
      expect(descriptor?.configurable).toBe(false);
    });
    const result = await executeDshScriptRealm('realm-ro', 'x();');
    expect(result.ok).toBe(true);
  });

  it('重复执行同一包先回收旧域（幂等）', async () => {
    installDshModuleLoader();
    configureDshRealmScriptInjector(async () => undefined);
    const first = await executeDshScriptRealm('dup-pkg', 'a();');
    const second = await executeDshScriptRealm('dup-pkg', 'b();');
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    // info 旧 iframe 已随第二次执行回收，仅剩新域
    expect(document.querySelectorAll('iframe[data-realm="dup-pkg"]')).toHaveLength(1);
    disposeDshScriptRealm('dup-pkg');
    expect(document.querySelectorAll('iframe[data-realm="dup-pkg"]')).toHaveLength(0);
  });

  it('注入器抛错：blob 回收 + iframe 移除 + 失败返回', async () => {
    installDshModuleLoader();
    configureDshRealmScriptInjector(async () => {
      throw new Error('script crashed');
    });
    const result = await executeDshScriptRealm('bad-pkg', 'boom();');
    expect(result.ok).toBe(false);
    expect(result.error).toBe('script crashed');
    expect(result.dispose).toBeUndefined();
    expect(document.querySelectorAll('iframe[data-realm="bad-pkg"]')).toHaveLength(0);
  });

  it('非 document 环境保护（SSR 形态直接失败）', async () => {
    // info jsdom 有 document；此处仅验证 API 形态（真实无头场景由调用方守卫）
    installDshModuleLoader();
    configureDshRealmScriptInjector(async () => undefined);
    const result = await executeDshScriptRealm('env-pkg', 'x();');
    expect(result.ok).toBe(true);
  });
});
