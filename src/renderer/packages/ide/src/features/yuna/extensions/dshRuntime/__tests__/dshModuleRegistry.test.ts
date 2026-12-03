/**
 * @jest-environment jsdom
 */
/**
 * dshModuleRegistry 用例：模块壳安装幂等、factory 求值与注册、require 表解析。
 */
import { installDshModuleLoader, getDshPluginModule, listDshPluginModuleIds, resetDshModulesForTest } from '../dshModuleRegistry';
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

  it('load 执行 factory 并登记模块导出', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'demo-client',
      factory: (require) => ({ name: 'demo', react: require('react') }),
    });
    const exports = getDshPluginModule('demo-client') as { name?: string; react?: unknown };
    expect(exports.name).toBe('demo');
    // info 共享同一份宿主 React 实例
    expect(exports.react).toBeTruthy();
    expect(listDshPluginModuleIds()).toEqual(['demo-client']);
  });

  it('非法 load 调用抛错且不登记', () => {
    installDshModuleLoader();
    expect(() => window.__ModuleLoader__!.load({ id: '', factory: () => ({}) })).toThrow(
      'dsh-module-load-invalid',
    );
    expect(() =>
      window.__ModuleLoader__!.load({ id: 'bad', factory: undefined as unknown as () => unknown }),
    ).toThrow('dsh-module-load-invalid');
    expect(listDshPluginModuleIds()).toEqual([]);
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
    const exports = getDshPluginModule('probe2') as Record<string, unknown>;
    for (const key of ['settings', 'slots', 'settingsPlugins', 'locale', 'connection']) {
      expect(exports[key]).toEqual({});
    }
  });

  it('未知名 require 抛错（插件侧 try/catch 降级）', () => {
    installDshModuleLoader();
    expect(() =>
      window.__ModuleLoader__!.load({
        id: 'bad-require',
        factory: (require) => require('no/such/module'),
      }),
    ).toThrow('dsh-module-not-found: no/such/module');
  });
});
