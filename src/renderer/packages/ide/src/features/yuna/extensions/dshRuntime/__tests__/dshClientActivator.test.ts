/**
 * @jest-environment jsdom
 */
/**
 * dshClientActivator 用例：bundle 差集定位、apply 调用、缓存命中重复激活、失败路径。
 */
import {
  activateDshClientModule,
  forgetDshClientActivation,
  resetDshClientActivationsForTest,
} from '../dshClientActivator';
import {
  clearPluginClientCache,
  configurePluginClientModuleEvaluator,
  configurePluginClientSourceFetcher,
} from '../../pluginClientLoader';
import { pluginSlotRegistry } from '../../pluginSlotsCore';
import { listDshPluginModuleIds, resetDshModulesForTest } from '../dshModuleRegistry';

/** 受控 bundle 源码：经 __ModuleLoader__ 自注册并向 settings.section 挂卡片 */
function bundleSource(id: string): string {
  return `window.__ModuleLoader__.load({
  id: ${JSON.stringify(id)},
  factory: function (require) {
    var module = { exports: {} };
    module.exports.apply = function (ctx) {
      ctx.slots.register({ name: 'settings.section', label: 'Demo' }, function () { return null; });
      ctx.effect(function () { return function () {}; });
    };
    module.exports.inject = ['slots'];
    module.exports.name = ${JSON.stringify(id)};
    return module.exports;
  }
});`;
}

/** 受控求值器：直接执行源码（jsdom 下 window 全局可用） */
async function evalSource(source: string): Promise<Record<string, unknown>> {
  new Function(source)();
  return {};
}

beforeEach(() => {
  resetDshClientActivationsForTest();
  resetDshModulesForTest();
  clearPluginClientCache();
  configurePluginClientSourceFetcher(async (url) => bundleSource(`client-${new URL(url).port}`));
  configurePluginClientModuleEvaluator(evalSource);
});

afterEach(() => {
  pluginSlotRegistry.dispose('user:dsh');
  configurePluginClientSourceFetcher(null);
  configurePluginClientModuleEvaluator(null);
  clearPluginClientCache();
  resetDshModulesForTest();
  resetDshClientActivationsForTest();
});

describe('activateDshClientModule', () => {
  it('求值 bundle 并调用 apply，槽位贡献落入宿主注册表', async () => {
    const result = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7001/client.js');
    expect(result.ok).toBe(true);
    expect(result.registeredSlots).toEqual(['settings.plugins.detail']);
    expect(pluginSlotRegistry.list('settings.plugins.detail')).toHaveLength(1);
    // info effect 资源并入注销清单
    expect(result.disposers.length).toBeGreaterThan(0);
  });

  it('缓存命中重复激活回落首次模块 id，可幂等重建', async () => {
    const first = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7002/client.js');
    expect(first.ok).toBe(true);
    // info 模拟重复激活：先回收旧贡献再重激活（pluginSlotActivator 的幂等口径）
    pluginSlotRegistry.dispose('user:dsh');
    const second = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7002/client.js');
    expect(second.ok).toBe(true);
    expect(pluginSlotRegistry.list('settings.plugins.detail')).toHaveLength(1);
  });

  it('apply 抛错时激活失败且贡献已回收', async () => {
    configurePluginClientSourceFetcher(async () =>
      bundleSource('throwing').replace(
        "ctx.slots.register({ name: 'settings.section', label: 'Demo' }, function () { return null; });",
        'throw new Error("boom");',
      ),
    );
    const result = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7003/client.js');
    expect(result.ok).toBe(false);
    expect(result.error).toContain('dsh-apply-threw');
    expect(pluginSlotRegistry.list('settings.plugins.detail')).toHaveLength(0);
  });

  it('模块无 apply 导出时返回 dsh-apply-missing', async () => {
    configurePluginClientSourceFetcher(async () =>
      'window.__ModuleLoader__.load({ id: "no-apply", factory: function () { return { name: "x" }; } });',
    );
    const result = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7004/client.js');
    expect(result.ok).toBe(false);
    expect(result.error).toBe('dsh-apply-missing');
  });

  it('bundle 求值未注册模块壳时返回 dsh-module-not-registered', async () => {
    configurePluginClientSourceFetcher(async () => 'void 0;');
    const result = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7005/client.js');
    expect(result.ok).toBe(false);
    expect(result.error).toBe('dsh-module-not-registered');
  });

  it('forgetDshClientActivation 回收归属模块并释放加载器模块缓存（源码保留免重取）', async () => {
    const fetcher = jest.fn(async () => bundleSource('client-reclaim'));
    configurePluginClientSourceFetcher(fetcher);
    const url = 'http://127.0.0.1:7006/client.js';
    const first = await activateDshClientModule('user:dsh', url);
    expect(first.ok).toBe(true);
    expect(listDshPluginModuleIds()).toContain('client-reclaim');
    expect(fetcher).toHaveBeenCalledTimes(1);
    forgetDshClientActivation('user:dsh');
    expect(listDshPluginModuleIds()).not.toContain('client-reclaim');
    const second = await activateDshClientModule('user:dsh', url);
    expect(second.ok).toBe(true);
    expect(listDshPluginModuleIds()).toContain('client-reclaim');
    // info 模块已重新求值（缓存被回收），但源码缓存仍命中，不重复取网
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
