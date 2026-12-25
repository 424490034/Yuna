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
import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { listDshPluginModuleIds, resetDshModulesForTest } from '../dshModuleRegistry';
import {
  peekSyncedConfigEntry,
  resetSyncedConfigsForTest,
} from '../syncedConfig';

/** 受控 bundle 源码：经 __ModuleLoader__ 自注册并向 settings.section 挂卡片 */
function bundleSource(id: string, label = 'Demo'): string {
  return `window.__ModuleLoader__.load({
  id: ${JSON.stringify(id)},
  factory: function (require) {
    var module = { exports: {} };
    module.exports.apply = function (ctx) {
      ctx.slots.register({ name: 'settings.section', label: ${JSON.stringify(label)} }, function () { return null; });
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
  resetSyncedConfigsForTest();
  clearPluginClientCache();
  configurePluginClientSourceFetcher(async (url) => bundleSource(`client-${new URL(url).port}`));
  configurePluginClientModuleEvaluator(evalSource);
});

afterEach(() => {
  pluginSlotRegistry.dispose('user:dsh');
  pluginSlotRegistry.dispose('bundle:ui-cua');
  pluginSlotRegistry.dispose('user:ambiguous');
  configurePluginClientSourceFetcher(null);
  configurePluginClientModuleEvaluator(null);
  clearPluginClientCache();
  resetDshModulesForTest();
  resetSyncedConfigsForTest();
  resetDshClientActivationsForTest();
});

describe('activateDshClientModule', () => {
  it('求值 bundle 并调用 apply，槽位贡献落入宿主注册表', async () => {
    const result = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7001/client.js');
    expect(result.ok).toBe(true);
    expect(result.registeredSlots).toEqual(['settings.section']);
    expect(pluginSlotRegistry.list('settings.section')).toHaveLength(1);
    // info effect 资源并入注销清单
    expect(result.disposers.length).toBeGreaterThan(0);
  });

  it('必需 inject 服务缺失时不进入 apply 并返回 dsh-inject-missing', async () => {
    configurePluginClientSourceFetcher(async () => `window.__ModuleLoader__.load({
  id: 'needs-missing',
  factory: function () {
    return {
      inject: ['slots', 'serviceThatDoesNotExist'],
      apply: function (ctx) {
        ctx.slots.register({ name: 'settings.section', label: 'ShouldNot' }, function () { return null; });
      }
    };
  }
});`);
    const result = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7009/client.js');
    expect(result.ok).toBe(false);
    expect(result.error).toBe('dsh-inject-missing: serviceThatDoesNotExist');
    expect(pluginSlotRegistry.list('settings.section')).toHaveLength(0);
  });

  it('对象形态 inject.required 缺失同样按硬门禁处理', async () => {
    configurePluginClientSourceFetcher(async () => `window.__ModuleLoader__.load({
  id: 'needs-missing-object',
  factory: function () {
    return {
      inject: { required: ['slots', 'missingObjectService'] },
      apply: function (ctx) {
        ctx.slots.register({ name: 'settings.section', label: 'ShouldNot' }, function () { return null; });
      }
    };
  }
});`);
    const result = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7010/client.js');
    expect(result.ok).toBe(false);
    expect(result.error).toBe('dsh-inject-missing: missingObjectService');
    expect(pluginSlotRegistry.list('settings.section')).toHaveLength(0);
  });

  it('缓存命中重复激活回落首次模块 id，可幂等重建', async () => {
    const first = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7002/client.js');
    expect(first.ok).toBe(true);
    // info 模拟重复激活：先回收旧贡献再重激活（pluginSlotActivator 的幂等口径）
    pluginSlotRegistry.dispose('user:dsh');
    const second = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7002/client.js');
    expect(second.ok).toBe(true);
    expect(pluginSlotRegistry.list('settings.section')).toHaveLength(1);
  });

  it('apply 抛错时激活失败且贡献已回收', async () => {
    configurePluginClientSourceFetcher(async () =>
      bundleSource('throwing').replace(
        'ctx.slots.register({ name: \'settings.section\', label: "Demo" }, function () { return null; });',
        'throw new Error("boom");',
      ),
    );
    const result = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7003/client.js');
    expect(result.ok).toBe(false);
    expect(result.error).toContain('dsh-apply-threw');
    expect(pluginSlotRegistry.list('settings.section')).toHaveLength(0);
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

  it('按入口 installDir 与包名绑定 require.asset 上下文，不落成渲染进程相对路径', async () => {
    configurePluginClientSourceFetcher(async () => `
      window.__ModuleLoader__.load({
        id: '@deepseek-ai/dsh-cua',
        factory: function (require) {
          const preview = require.asset('plugins/@deepseek-ai/dsh-cua/assets/preview.svg');
          return {
            apply: function (ctx) {
              ctx.slots.register({ name: 'settings.section', label: preview }, function () { return null; });
            },
            inject: ['slots']
          };
        }
      });
    `);
    const installDir = 'D:\\cache\\@deepseek-ai\\dsh-cua';
    const result = await activateDshClientModule(
      'bundle:ui-cua',
      `http://127.0.0.1:7007/api/ide/plugin/file?installDir=${encodeURIComponent(installDir)}&path=lib%2Fclient.js`,
      undefined,
      { packageName: '@deepseek-ai/dsh-cua' },
    );
    expect(result.ok).toBe(true);
    const entry = pluginSlotRegistry.list('settings.section')[0];
    expect(entry?.options?.label).toBe(
      `http://127.0.0.1:7007/api/ide/plugin/asset?installDir=${encodeURIComponent(installDir)}&path=assets%2Fpreview.svg`,
    );
  });

  it('并发注册多个模块时按 installDir 包目录名定位本插件模块，不误绑先注册模块', async () => {
    configurePluginClientSourceFetcher(async () =>
      bundleSource('dsh-theme-plugin', 'DECOY') + bundleSource('@deepseek-ai/dsh-cua', 'CUA'),
    );
    const installDir = encodeURIComponent('D:\\cache\\@deepseek-ai\\dsh-cua');
    const result = await activateDshClientModule(
      'bundle:ui-cua',
      `http://127.0.0.1:7006/client.js?installDir=${installDir}&path=lib%2Fclient.js`,
    );
    expect(result.ok).toBe(true);
    expect(result.registeredSlots).toEqual(['settings.section']);
    const entries = pluginSlotRegistry.list('settings.section');
    expect(entries).toHaveLength(1);
    expect(entries[0]?.pluginId).toBe('bundle:ui-cua');
    expect(entries[0]?.meta?.title).toBe('CUA');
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

  it('包目录名精确匹配优先于插件名短横线模糊匹配', async () => {
    configurePluginClientSourceFetcher(async () =>
      bundleSource('foo-ui-cua', 'WRONG') + bundleSource('@deepseek-ai/dsh-cua', 'CUA'),
    );
    const installDir = encodeURIComponent('D:\\cache\\@deepseek-ai\\dsh-cua');
    const result = await activateDshClientModule(
      'bundle:ui-cua',
      `http://127.0.0.1:7008/client.js?installDir=${installDir}&path=lib%2Fclient.js`,
    );
    expect(result.ok).toBe(true);
    const entries = pluginSlotRegistry.list('settings.section');
    expect(entries).toHaveLength(1);
    expect(entries[0]?.meta?.title).toBe('CUA');
  });

  it('多个未归属新模块并存且无名称命中时失败，不把首个模块误绑到当前插件', async () => {
    configurePluginClientSourceFetcher(async () =>
      bundleSource('client-one-7011') + bundleSource('client-two-7012'),
    );
    const result = await activateDshClientModule('user:ambiguous', 'http://127.0.0.1:7011/client.js');
    expect(result.ok).toBe(false);
    expect(result.error).toBe('dsh-module-not-registered');
    expect(pluginSlotRegistry.list('settings.section')).toHaveLength(0);
  });
});

describe('activateDshClientModule 类导出与同步配置', () => {
  it('类导出经 default 解包并用 new 构造，apply(ctx, config) 拿到同步配置字段引用', async () => {
    configurePluginClientSourceFetcher(async () =>
      `window.__ModuleLoader__.load({
  id: "class-plugin",
  factory: function (require) {
    var module = { exports: {} };
    module.exports = class ClassPlugin {
      constructor(ctx, config) {
        ctx.slots.register({ name: 'settings.section', label: 'Class' }, function () { return null; });
        // info 记录构造期读到的配置值
        globalThis.__classPluginSeen = config.mode.get();
        this.stop = config.mode.subscribe(function () {
          globalThis.__classPluginModeChanges = (globalThis.__classPluginModeChanges || 0) + 1;
        });
      }
    };
    return module.exports;
  }
});`,
    );
    delete (globalThis as Record<string, unknown>).__classPluginSeen;
    delete (globalThis as Record<string, unknown>).__classPluginModeChanges;
    const result = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7010/client.js', undefined, {
      packageName: 'class-plugin-pkg',
      config: { mode: 'fast' },
    });
    expect(result.ok).toBe(true);
    expect((globalThis as Record<string, unknown>).__classPluginSeen).toBe('fast');
    // info 激活后配置更新写入已激活 Config 对象
    const entry = peekSyncedConfigEntry('class-plugin-pkg');
    expect(entry).toBeDefined();
    entry!.update({ mode: 'slow' });
    expect((globalThis as Record<string, unknown>).__classPluginModeChanges).toBe(1);
    delete (globalThis as Record<string, unknown>).__classPluginSeen;
    delete (globalThis as Record<string, unknown>).__classPluginModeChanges;
  });

  it('单参 apply(ctx) 兼容：配置对象作为第二参传入但不强制读取', async () => {
    configurePluginClientSourceFetcher(async () =>
      `window.__ModuleLoader__.load({
  id: "single-arg",
  factory: function () {
    return { apply: function (ctx) { ctx.slots.register({ name: 'settings.section', label: 'Single' }, function () { return null; }); } };
  }
});`,
    );
    const result = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7011/client.js', undefined, {
      packageName: 'single-arg-pkg',
      config: { mode: 'fast' },
    });
    expect(result.ok).toBe(true);
    expect(result.registeredSlots).toEqual(['settings.section']);
  });

  it('Client 导出 Config schema 且同步值非空时返回冲突错误（不自带配置激活）', async () => {
    configurePluginClientSourceFetcher(async () =>
      `window.__ModuleLoader__.load({
  id: "own-schema",
  factory: function () {
    return {
      Config: function (input) { return input || {}; },
      apply: function () {}
    };
  }
});`,
    );
    const result = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7012/client.js', undefined, {
      packageName: 'own-schema-pkg',
      config: { mode: 'fast' },
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain(
      'client-modules: the Client face of own-schema-pkg exports a Config schema; synced configuration requires the Host schema alone',
    );
  });

  it('Client 导出 Config schema 且无同步值时按自有 schema 解析并传入 apply', async () => {
    configurePluginClientSourceFetcher(async () =>
      `window.__ModuleLoader__.load({
  id: "own-schema-empty",
  factory: function () {
    return {
      Config: function (input) { return { fromSchema: true, raw: input || {} }; },
      apply: function (ctx, config) {
        globalThis.__ownSchemaConfig = config;
      }
    };
  }
});`,
    );
    const result = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7013/client.js');
    expect(result.ok).toBe(true);
    expect((globalThis as Record<string, unknown>).__ownSchemaConfig).toEqual({
      fromSchema: true,
      raw: {},
    });
    delete (globalThis as Record<string, unknown>).__ownSchemaConfig;
  });

  it('forgetDshClientActivation 释放同步配置激活，后续 update 不影响旧实例', async () => {
    const seen: string[] = [];
    configurePluginClientSourceFetcher(async () =>
      `window.__ModuleLoader__.load({
  id: "release-plugin",
  factory: function () {
    return {
      apply: function (ctx, config) {
        config.mode.subscribe(function () { seenPush(config.mode.get()); });
      }
    };
  }
});`,
    );
    (globalThis as Record<string, unknown>).seenPush = (value: string) => seen.push(value);
    const result = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7014/client.js', undefined, {
      packageName: 'release-probe',
      config: { mode: 'a' },
    });
    expect(result.ok).toBe(true);
    const entry = peekSyncedConfigEntry('release-probe');
    expect(entry?.config).toBeDefined();
    entry!.update({ mode: 'b' });
    expect(seen).toEqual(['b']);
    forgetDshClientActivation('user:dsh');
    expect(entry?.config).toBeUndefined();
    entry!.update({ mode: 'c' });
    expect(seen).toEqual(['b']);
    delete (globalThis as Record<string, unknown>).seenPush;
  });

  it('apply 抛错时同步配置激活一并释放', async () => {
    configurePluginClientSourceFetcher(async () =>
      `window.__ModuleLoader__.load({
  id: "throw-release",
  factory: function () {
    return { apply: function () { throw new Error("boom"); } };
  }
});`,
    );
    const result = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7015/client.js', undefined, {
      packageName: 'throw-release-pkg',
      config: { mode: 'a' },
    });
    expect(result.ok).toBe(false);
    const entry = peekSyncedConfigEntry('throw-release-pkg');
    expect(entry).toBeDefined();
    expect(entry!.config).toBeUndefined();
    // info 值保留在条目中，下次激活仍可用
    entry!.update({ mode: 'b' });
    const again = await activateDshClientModule('user:dsh', 'http://127.0.0.1:7016/client.js', undefined, {
      packageName: 'throw-release-pkg',
    });
    expect(again.ok).toBe(false);
  });
});
