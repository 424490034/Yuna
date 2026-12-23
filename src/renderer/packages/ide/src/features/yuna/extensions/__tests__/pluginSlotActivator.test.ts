/**
 * pluginSlotActivator 用例：模块槽位注册、声明过滤、幂等与回收。
 * 通过替换源码获取器注入受控模块源码，避免真实网络。
 */
import {
  activatePluginClientSlots,
  deactivatePluginClientSlots,
  deactivatePluginClientSlotsExcept,
  openPluginActivationEpoch,
  resetPluginClientSlotActivationsForTest,
} from '../pluginSlotActivator';
import {
  clearPluginClientCache,
  configurePluginClientModuleEvaluator,
  configurePluginClientSourceFetcher,
  type PluginClientModule,
} from '../pluginClientLoader';
import { pluginSlotRegistry } from '../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import {
  configureDshRealmScriptInjector,
  disposeAllDshScriptRealmsForTest,
} from '../dshRuntime/dshScriptRealm';
import { resetDshModulesForTest } from '../dshRuntime/dshModuleRegistry';

/** 构造返回指定槽位组件的模块源码 */
function moduleSource(slotIds: string[]): string {
  const slots = slotIds
    .map((slotId) => `  ${JSON.stringify(slotId)}: (ctx) => ({ slot: ${JSON.stringify(slotId)}, ctx })`)
    .join(',\n');
  return `export const slots = {\n${slots}\n};`;
}

/**
 * 测试求值器：把源码里的 `slots` 映射解析为真实对象
 *
 * 沙箱无 Blob URL / 动态 import 能力，用受控求值器替代，
 * 生产路径仍走 Blob + import（见 pluginClientLoader 缺省实现）。
 */
async function stubEvaluator(source: string): Promise<PluginClientModule> {
  const names = [...source.matchAll(/"([a-z][\w.-]*)":\s*\(ctx\)/g)].map((match) => match[1]);
  if (source.includes('export const slots') && names.length > 0) {
    const slots: Record<string, (ctx: unknown) => unknown> = {};
    for (const name of names) {
      slots[name] = (ctx) => ({ slot: name, ctx });
    }
    return { slots };
  }
  return { other: 1 };
}

beforeEach(() => {
  resetPluginClientSlotActivationsForTest();
  clearPluginClientCache();
  configurePluginClientModuleEvaluator(stubEvaluator);
});

afterEach(() => {
  configurePluginClientSourceFetcher(null);
  configurePluginClientModuleEvaluator(null);
  clearPluginClientCache();
});

describe('activatePluginClientSlots', () => {
  it('按模块导出注册槽位组件', async () => {
    configurePluginClientSourceFetcher(async () => moduleSource(['chat.composer.above']));
    const result = await activatePluginClientSlots({
      pluginId: 'user:demo',
      entryUrl: 'http://127.0.0.1:1/client.js',
    });
    expect(result.ok).toBe(true);
    expect(result.registeredSlots).toEqual(['chat.composer.above']);
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(1);
  });

  it('声明槽位集时只放行声明内的槽位', async () => {
    configurePluginClientSourceFetcher(async () => moduleSource(['chat.composer.above', 'sidebar.right.tab']));
    const result = await activatePluginClientSlots({
      pluginId: 'user:demo',
      entryUrl: 'http://127.0.0.1:2/client.js',
      declaredSlots: ['chat.composer.above'],
    });
    expect(result.registeredSlots).toEqual(['chat.composer.above']);
    expect(pluginSlotRegistry.list('sidebar.right.tab')).toHaveLength(0);
  });

  it('重复激活幂等：先回收旧贡献再注册', async () => {
    configurePluginClientSourceFetcher(async () => moduleSource(['chat.composer.above']));
    const descriptor = { pluginId: 'user:demo', entryUrl: 'http://127.0.0.1:3/client.js' };
    await activatePluginClientSlots(descriptor);
    await activatePluginClientSlots(descriptor);
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(1);
  });

  it('模块未导出 slots 且非 dsh 形态时失败且不注册', async () => {
    configurePluginClientSourceFetcher(async () => 'export const other = 1;');
    const result = await activatePluginClientSlots({
      pluginId: 'user:demo',
      entryUrl: 'http://127.0.0.1:4/client.js',
    });
    // info 无 slots 导出时走 dsh bundle 路径：bundle 未自注册模块壳则返回 dsh-module-not-registered
    expect(result).toMatchObject({ ok: false, error: 'dsh-module-not-registered' });
  });

  it('声明槽位与导出槽位不匹配时失败', async () => {
    configurePluginClientSourceFetcher(async () => moduleSource(['chat.composer.above']));
    const result = await activatePluginClientSlots({
      pluginId: 'user:demo',
      entryUrl: 'http://127.0.0.1:5/client.js',
      declaredSlots: ['sidebar.right.tab'],
    });
    expect(result).toMatchObject({ ok: false, error: 'plugin-client-slots-not-declared' });
  });

  it('非法入口地址返回加载失败', async () => {
    const result = await activatePluginClientSlots({
      pluginId: 'user:demo',
      entryUrl: 'file:///tmp/client.js',
    });
    expect(result.ok).toBe(false);
  });

  it('回收后槽位清空', async () => {
    configurePluginClientSourceFetcher(async () => moduleSource(['chat.composer.above']));
    await activatePluginClientSlots({
      pluginId: 'user:demo',
      entryUrl: 'http://127.0.0.1:6/client.js',
    });
    expect(deactivatePluginClientSlots('user:demo')).toBe(true);
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(0);
  });

  it('并发激活同一插件不叠加两份贡献（回收与注册串行化）', async () => {
    configurePluginClientSourceFetcher(async () => moduleSource(['chat.composer.above']));
    const descriptor = { pluginId: 'user:demo', entryUrl: 'http://127.0.0.1:10/client.js' };
    await Promise.all([
      activatePluginClientSlots(descriptor),
      activatePluginClientSlots(descriptor),
      activatePluginClientSlots(descriptor),
    ]);
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(1);
  });

  it('注销即完全消失：未入注销清单的残留贡献也按插件回收', () => {
    pluginSlotRegistry.register({
      slotId: 'chat.composer.above',
      pluginId: 'user:stray',
      renderer: () => null,
    });
    expect(deactivatePluginClientSlots('user:stray')).toBe(true);
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(0);
  });

  it('dsh 槽位名经映射落到宿主槽位', async () => {
    configurePluginClientSourceFetcher(
      async () => moduleSource(['settings.section', 'conversation.composer.dock']),
    );
    const result = await activatePluginClientSlots({
      pluginId: 'user:dsh',
      entryUrl: 'http://127.0.0.1:7/client.js',
    });
    expect(result.ok).toBe(true);
    expect(result.registeredSlots).toEqual(['settings.section', 'chat.composer.above']);
    expect(pluginSlotRegistry.list('settings.section')).toHaveLength(1);
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(1);
  });

  it('映射不到的 dsh 槽位被丢弃并记录（其余槽位仍注册）', async () => {
    // info conversation.model.label 为未保持一致的官方名（model.label 的宿主面已在映射表）
    configurePluginClientSourceFetcher(
      async () => moduleSource(['conversation.model.label', 'chat.composer.above']),
    );
    const result = await activatePluginClientSlots({
      pluginId: 'user:dsh',
      entryUrl: 'http://127.0.0.1:8/client.js',
    });
    expect(result.ok).toBe(true);
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(1);
    expect(result.unsupportedSlots).toEqual(['conversation.model.label']);
  });

  it('声明内未映射的槽位不参与白名单放行', async () => {
    configurePluginClientSourceFetcher(
      async () => moduleSource(['settings.section', 'conversation.input.right']),
    );
    const result = await activatePluginClientSlots({
      pluginId: 'user:dsh',
      entryUrl: 'http://127.0.0.1:9/client.js',
      declaredSlots: ['settings.section'],
    });
    // info 声明白名单按映射后宿主槽位名判定：settings.section 放行，input.right 越界过滤
    expect(result.registeredSlots).toEqual(['settings.section']);
  });

  it('旧装配代次的激活让位：不覆盖新代次已注册的贡献', async () => {
    configurePluginClientSourceFetcher(async () => moduleSource(['chat.composer.above']));
    const newer = await activatePluginClientSlots({
      pluginId: 'user:demo',
      entryUrl: 'http://127.0.0.1:11/client.js',
      ownerEpoch: 2,
    });
    expect(newer.ok).toBe(true);
    const stale = await activatePluginClientSlots({
      pluginId: 'user:demo',
      entryUrl: 'http://127.0.0.1:11/client.js',
      ownerEpoch: 1,
    });
    // info 旧代次被代次围栏拦下，既不注册也不回收
    expect(stale).toMatchObject({ ok: false, error: 'activation-superseded' });
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(1);
  });

  it('旧装配代次的回收不误删新代次贡献', async () => {
    configurePluginClientSourceFetcher(async () => moduleSource(['chat.composer.above']));
    await activatePluginClientSlots({
      pluginId: 'user:demo',
      entryUrl: 'http://127.0.0.1:12/client.js',
      ownerEpoch: 2,
    });
    // info 代次 1 已让位：回收请求被忽略，新代次入口保留
    expect(deactivatePluginClientSlots('user:demo', 1)).toBe(false);
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(1);
    expect(deactivatePluginClientSlots('user:demo', 2)).toBe(true);
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(0);
  });

  it('装配代次由激活层单调发号', () => {
    const first = openPluginActivationEpoch();
    const second = openPluginActivationEpoch();
    expect(second).toBeGreaterThan(first);
  });

  it('清单收缩回收：不在当前清单内的插件贡献被清掉，清单内保留', async () => {    configurePluginClientSourceFetcher(async () => moduleSource(['chat.composer.above']));
    await activatePluginClientSlots({
      pluginId: 'user:a',
      entryUrl: 'http://127.0.0.1:13/client.js',
      ownerEpoch: 1,
    });
    await activatePluginClientSlots({
      pluginId: 'user:b',
      entryUrl: 'http://127.0.0.1:14/client.js',
      ownerEpoch: 1,
    });
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(2);
    expect(deactivatePluginClientSlotsExcept(new Set(['user:a']))).toBe(1);
    // info 清单内插件保留旧贡献（等待自身重新激活替换），清单外插件立即消失
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(1);
  });
});

describe('模块回收与隔离域单次求值', () => {
  it('回收后模块求值缓存释放：重激活重新求值且不重复取网', async () => {
    const fetcher = jest.fn(async () => moduleSource(['chat.composer.above']));
    configurePluginClientSourceFetcher(fetcher);
    const descriptor = { pluginId: 'user:demo', entryUrl: 'http://127.0.0.1:20/client.js' };
    await activatePluginClientSlots(descriptor);
    expect(deactivatePluginClientSlots('user:demo')).toBe(true);
    await activatePluginClientSlots(descriptor);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(pluginSlotRegistry.list('chat.composer.above')).toHaveLength(1);
  });

  it('script 隔离域注册 factory 后主页面不重复求值同源码，图求值物化隔离产物', async () => {
    const bundle =
      'window.__ModuleLoader__.load({ id: "user:iso", factory: function (require) { ' +
      'return { apply: function (ctx) { ctx.slots.register(' +
      '{ name: "settings.section", label: "Iso" }, function () { return null; }); } }; } });';
    const fetcher = jest.fn(async () => bundle);
    const evaluator = jest.fn(stubEvaluator);
    const urlRecord = URL as unknown as Record<string, unknown>;
    const originalCreate = urlRecord.createObjectURL;
    const originalRevoke = urlRecord.revokeObjectURL;
    urlRecord.createObjectURL = jest.fn(() => 'blob:mock-iso');
    urlRecord.revokeObjectURL = jest.fn(() => undefined);
    configurePluginClientSourceFetcher(fetcher);
    configurePluginClientModuleEvaluator(evaluator);
    configureDshRealmScriptInjector(async (frameWindow) => {
      const binding = (frameWindow as unknown as Record<string, unknown>).__ModuleLoader__ as
        | { load: (spec: unknown) => void }
        | undefined;
      binding?.load({
        id: 'user:iso',
        factory: () => ({
          apply: (ctx: { slots: { register: (target: unknown, render: () => null) => void } }) => {
            ctx.slots.register({ name: 'settings.section', label: 'Iso' }, () => null);
          },
        }),
      });
    });
    try {
      const result = await activatePluginClientSlots({
        pluginId: 'user:iso',
        entryUrl: 'http://127.0.0.1:21/client.js',
        isolation: 'script',
      });
      expect(result.ok).toBe(true);
      // info 单次取网、主页面零求值：隔离域已产出 factory，由模块图统一物化
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(evaluator).not.toHaveBeenCalled();
    } finally {
      disposeAllDshScriptRealmsForTest();
      urlRecord.createObjectURL = originalCreate;
      urlRecord.revokeObjectURL = originalRevoke;
      configureDshRealmScriptInjector(null);
      resetDshModulesForTest();
    }
  });
});
