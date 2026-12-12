/**
 * @jest-environment jsdom
 */
/**
 * dshModuleRegistry 用例：模块图语义（load 仅注册、显式图求值、require 跨模块懒解析）。
 *
 * 保持一致官方 __DSH_BOOT__ 语义（块2）：宿主先收全模块图（factory 注册），再统一求值；
 * require 解析顺序 = 宿主共享依赖 → 图内已求值模块 → 图内待求值模块（按需递归求值）。
 */
import {
  installDshModuleLoader,
  evaluateDshModuleGraph,
  getDshPluginModule,
  listDshPluginModuleIds,
  listPendingDshModuleIds,
  registerDshPlaceholderModules,
  resetDshModulesForTest,
} from '../dshModuleRegistry';
import { dshPrimitivesModule } from '../dshPrimitives';

afterEach(() => {
  resetDshModulesForTest();
});

describe('installDshModuleLoader', () => {
  it('安装幂等：重复安装不覆盖既有壳', () => {
    installDshModuleLoader();
    const first = window.__ModuleLoader__;
    installDshModuleLoader();
    expect(window.__ModuleLoader__).toBe(first);
  });

  it('load 仅注册 factory，不立即求值（官方图语义）', () => {
    let evaluated = false;
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'demo-client',
      factory: () => {
        evaluated = true;
        return { name: 'demo' };
      },
    });
    expect(evaluated).toBe(false);
    expect(listDshPluginModuleIds()).toEqual([]);
    expect(listPendingDshModuleIds()).toEqual(['demo-client']);
  });

  it('非法 load 调用抛错且不登记', () => {
    installDshModuleLoader();
    expect(() => window.__ModuleLoader__!.load({ id: '', factory: () => ({}) })).toThrow(
      'dsh-module-load-invalid',
    );
    expect(() =>
      window.__ModuleLoader__!.load({ id: 'bad', factory: undefined as unknown as () => unknown }),
    ).toThrow('dsh-module-load-invalid');
    expect(listPendingDshModuleIds()).toEqual([]);
  });
});

describe('evaluateDshModuleGraph', () => {
  it('统一求值：factory 执行、导出登记、pending 清空', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'demo-client',
      factory: (require) => ({ name: 'demo', react: require('react') }),
    });
    evaluateDshModuleGraph();
    const exports = getDshPluginModule('demo-client') as { name?: string; react?: unknown };
    expect(exports.name).toBe('demo');
    // info 共享同一份宿主 React 实例
    expect(exports.react).toBeTruthy();
    expect(listDshPluginModuleIds()).toEqual(['demo-client']);
    expect(listPendingDshModuleIds()).toEqual([]);
  });

  it('图内跨模块 require：后注册模块可被先求值模块按需解析（懒求值）', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'consumer',
      factory: (require) => ({ dep: require('provider-module') }),
    });
    window.__ModuleLoader__!.load({
      id: 'provider-module',
      factory: () => ({ value: 42 }),
    });
    evaluateDshModuleGraph();
    const consumer = getDshPluginModule('consumer') as { dep?: { value?: number } };
    expect(consumer.dep?.value).toBe(42);
    expect(listDshPluginModuleIds()).toEqual(['consumer', 'provider-module']);
  });

  it('重复求值幂等（已求值模块不重跑 factory）', () => {
    installDshModuleLoader();
    let runs = 0;
    window.__ModuleLoader__!.load({ id: 'once', factory: () => { runs += 1; return {}; } });
    evaluateDshModuleGraph();
    evaluateDshModuleGraph();
    expect(runs).toBe(1);
  });

  it('循环依赖不死循环：返回未完成的导出引用（CJS 语义）', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'a',
      factory: (require) => ({ b: require('b'), name: 'a' }),
    });
    window.__ModuleLoader__!.load({
      id: 'b',
      factory: (require) => ({ a: require('a'), name: 'b' }),
    });
    evaluateDshModuleGraph();
    const modA = getDshPluginModule('a') as { name?: string };
    const modB = getDshPluginModule('b') as { name?: string };
    expect(modA.name).toBe('a');
    expect(modB.name).toBe('b');
  });
});

describe('dsh require 表', () => {
  it('react 系模块与 primitives 可解析', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'probe',
      factory: (require) => ({
        react: require('react'),
        jsxRuntime: require('react/jsx-runtime'),
        reactDom: require('react-dom'),
        reactDomClient: require('react-dom/client'),
        primitives: require('@deepseek-ai/dsh-client-ui-primitives'),
      }),
    });
    evaluateDshModuleGraph();
    const exports = getDshPluginModule('probe') as Record<string, Record<string, unknown>>;
    expect(exports.react).toBeTruthy();
    expect(typeof exports.jsxRuntime?.jsx).toBe('function');
    expect(exports.reactDom).toBeTruthy();
    expect(typeof (exports.reactDomClient as Record<string, unknown>)?.createRoot).toBe('function');
    expect(exports.primitives).toBe(dshPrimitivesModule);
    expect(typeof dshPrimitivesModule.Modal).toBe('function');
    expect(typeof dshPrimitivesModule.Button).toBe('function');
    expect(typeof dshPrimitivesModule.ImageLightbox).toBe('function');
  });

  it('声明但零消费的 dsh-client-* 模块以空对象占位', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'probe2',
      factory: (require) => ({
        settings: require('@deepseek-ai/dsh-client-ui-settings'),
        slots: require('@deepseek-ai/dsh-client-ui-slots'),
        settingsPlugins: require('@deepseek-ai/dsh-client-ui-settings-plugins'),
        locale: require('@deepseek-ai/dsh-client-locale'),
        connection: require('@deepseek-ai/dsh-client-connection'),
      }),
    });
    evaluateDshModuleGraph();
    const exports = getDshPluginModule('probe2') as Record<string, unknown>;
    for (const key of ['settings', 'slots', 'settingsPlugins', 'locale', 'connection']) {
      expect(exports[key]).toEqual({});
    }
  });

  it('未知名 require 记入求值失败清单（插件侧 try/catch 降级；不阻断其余模块）', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'bad-require',
      factory: (require) => require('no/such/module'),
    });
    const failures = evaluateDshModuleGraph();
    expect(failures).toEqual([{ id: 'bad-require', reason: 'dsh-module-not-found: no/such/module' }]);
    // info 失败模块不登记导出（激活层差集自然跳过）
    expect(getDshPluginModule('bad-require')).toBeUndefined();
  });

  // ── 第四轮 U7：dsh.client.inject/external 占位注册 ──

  it('registerDshPlaceholderModules：声明包名 require 不再 not-found（U7）', () => {
    registerDshPlaceholderModules([
      '@deepseek-ai/dsh-client-ui-action-cards',
      '@deepseek-ai/dsh-client-locale/client',
    ]);
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'inject-consumer',
      factory: (require) => ({
        cards: require('@deepseek-ai/dsh-client-ui-action-cards'),
        localeClient: require('@deepseek-ai/dsh-client-locale/client'),
      }),
    });
    const failures = evaluateDshModuleGraph();
    // info 图内可能累积其他用例的待求值模块：只断言本用例模块求值成功
    expect(failures.filter((item) => item.id === 'inject-consumer')).toEqual([]);
    const exports = getDshPluginModule('inject-consumer') as Record<string, unknown>;
    expect(exports.cards).toEqual({});
    // info <pkg>/client 子路径归一到裸名键后同样可解析
    expect(exports.localeClient).toEqual({});
  });

  it('registerDshPlaceholderModules：已有宿主等价实现的键不覆盖（primitives/store 保真）', () => {
    registerDshPlaceholderModules(['@deepseek-ai/dsh-client-ui-primitives']);
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'primitive-consumer',
      factory: (require) => ({ primitives: require('@deepseek-ai/dsh-client-ui-primitives') }),
    });
    evaluateDshModuleGraph();
    const exports = getDshPluginModule('primitive-consumer') as Record<string, unknown>;
    // info 宿主等价实现（Proxy 占位组件面）不被空对象覆盖
    expect(exports.primitives).toBe(dshPrimitivesModule);
  });
});
