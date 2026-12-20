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
  collectDshModuleStylesheets,
  evictDshModulesByOwners,
  installDshModuleLoader,
  evaluateDshModuleGraph,
  getDshPluginModule,
  listDshPluginModuleIds,
  listPendingDshModuleIds,
  onDshModuleGraphChanged,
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

  it('零消费模块保留空占位，UI slots 暴露真实 SlotCore', () => {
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
    for (const key of ['settings', 'settingsPlugins', 'locale', 'connection']) {
      expect(exports[key]).toEqual({});
    }
    expect(typeof (exports.slots as { SlotCore?: unknown }).SlotCore).toBe('function');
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

  it('CUA 客户端 12 个 inject 包名与 app-cast 6 个包名均可解析', () => {
    // info 与官方 package.json 的 dsh.client.inject 声明一致（包名依赖边）
    const cuaInject = [
      '@deepseek-ai/dsh-api-remotes',
      '@deepseek-ai/dsh-client-locale',
      '@deepseek-ai/dsh-client-resources',
      '@deepseek-ai/dsh-client-shortcuts',
      '@deepseek-ai/dsh-client-ui-plugin-manager',
      '@deepseek-ai/dsh-client-ui-layout',
      '@deepseek-ai/dsh-client-ui-settings',
      '@deepseek-ai/dsh-client-ui-user-questions',
      '@deepseek-ai/dsh-client-ui-approval',
      '@deepseek-ai/dsh-client-ui-conversation',
      '@deepseek-ai/dsh-client-ui-tool',
      '@deepseek-ai/dsh-client-ui-session-panel',
    ];
    const appCastInject = [
      '@deepseek-ai/dsh-api-remotes',
      '@deepseek-ai/dsh-client-connection',
      '@deepseek-ai/dsh-client-locale',
      '@deepseek-ai/dsh-client-ui-layout',
      '@deepseek-ai/dsh-client-ui-sidebar-right',
      '@deepseek-ai/dsh-client-ui-plugin-manager',
    ];
    const frameForwardingInject = ['@deepseek-ai/dsh-api-remotes', '@deepseek-ai/dsh-shared-texture'];
    registerDshPlaceholderModules([...cuaInject, ...appCastInject, ...frameForwardingInject]);
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'cua-inject-consumer',
      factory: (require) => ({
        names: [...cuaInject, ...appCastInject, ...frameForwardingInject].map((name) => require(name)),
      }),
    });
    const failures = evaluateDshModuleGraph();
    expect(failures.filter((item) => item.id === 'cua-inject-consumer')).toEqual([]);
    const exports = getDshPluginModule('cua-inject-consumer') as { names?: unknown[] };
    expect(exports.names).toHaveLength(cuaInject.length + appCastInject.length + frameForwardingInject.length);
    expect(exports.names?.every((item) => item !== undefined)).toBe(true);
  });
});

// ── 第五轮 U6 全套：chunk 注册 / 包内 chunk require / meta stylesheets / require.asset ──

describe('chunk 注册与包内 require（U6 全套）', () => {
  it('chunk 注册键为 <ownerId>/<fileName>，包内 ./client.<name>.js 可解析（官方 requireChunk）', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'big-pkg',
      chunk: 'client.lang-c.js',
      factory: () => ({ lang: 'c' }),
    });
    window.__ModuleLoader__!.load({
      id: 'big-pkg',
      factory: (require) => ({ c: require('./client.lang-c.js') }),
    });
    evaluateDshModuleGraph();
    const entry = getDshPluginModule('big-pkg') as { c?: { lang?: string } };
    expect(entry.c?.lang).toBe('c');
  });

  it('chunk 在入口物化前可被先求值模块按需解析（注册即达）', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'pkg-chunky',
      chunk: 'client.part.js',
      factory: () => ({ part: 7 }),
    });
    window.__ModuleLoader__!.load({
      id: 'other',
      factory: (require) => ({ borrowed: require('pkg-chunky/client.part.js') }),
    });
    evaluateDshModuleGraph();
    const other = getDshPluginModule('other') as { borrowed?: { part?: number } };
    expect(other.borrowed?.part).toBe(7);
  });

  it('未注册的 chunk 请求抛错（官方 "required chunk before it was registered"）', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'pkg-x',
      factory: (require) => ({ missing: require('./client.absent.js') }),
    });
    const failures = evaluateDshModuleGraph();
    expect(failures).toHaveLength(1);
    expect(failures[0].reason).toContain('required chunk client.absent.js before it was registered');
  });

  it('非法 chunk 文件名注册抛错（官方 CLIENT_CHUNK_FILE 门禁）', () => {
    installDshModuleLoader();
    expect(() =>
      window.__ModuleLoader__!.load({
        id: 'pkg-y',
        chunk: 'evil.js',
        factory: () => ({}),
      }),
    ).toThrow('invalid package-local chunk');
    expect(() =>
      window.__ModuleLoader__!.load({
        id: 'pkg-y',
        chunk: 'client..js',
        factory: () => ({}),
      }),
    ).toThrow('invalid package-local chunk');
  });

  it('非法 deps 描述注册抛错（官方 chunkFilesOf 门禁）', () => {
    installDshModuleLoader();
    expect(() =>
      window.__ModuleLoader__!.load({
        id: 'pkg-z',
        chunk: 'client.a.js',
        deps: ['./not-a-chunk.js'],
        factory: () => ({}),
      }),
    ).toThrow('invalid chunk dependency');
  });

  it('require.asset 恒等返回引用（宿主无资产路由的官方契约等价）', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'asset-user',
      factory: (require) => {
        const typedRequire = require as { asset?: (reference: string) => string };
        return { ref: typedRequire.asset?.('./logo.png') };
      },
    });
    evaluateDshModuleGraph();
    const exports = getDshPluginModule('asset-user') as { ref?: string };
    expect(exports.ref).toBe('./logo.png');
  });
});

describe('meta stylesheets 收集（U-isolation 输入面）', () => {
  it('collectDshModuleStylesheets 产出 text() 延迟求值的样式', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'styled-pkg',
      factory: () => ({}),
      meta: () => ({
        stylesheets: {
          'src/client/app.css': { text: () => '.a { color: red; }' },
        },
      }),
    });
    evaluateDshModuleGraph();
    const sheets = collectDshModuleStylesheets();
    const mine = sheets.filter((sheet) => sheet.ownerId === 'styled-pkg');
    expect(mine).toHaveLength(1);
    expect(mine[0].path).toBe('src/client/app.css');
    expect(mine[0].css).toBe('.a { color: red; }');
  });

  it('meta 本体求值失败只跳过该模块样式，不抛错', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'bad-meta',
      factory: () => ({}),
      meta: () => {
        throw new Error('meta blew up');
      },
    });
    evaluateDshModuleGraph();
    expect(collectDshModuleStylesheets().filter((sheet) => sheet.ownerId === 'bad-meta')).toEqual([]);
  });

  it('无 meta 的模块不产出样式条目', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({ id: 'plain', factory: () => ({}) });
    evaluateDshModuleGraph();
    expect(collectDshModuleStylesheets().filter((sheet) => sheet.ownerId === 'plain')).toEqual([]);
  });
});

describe('evictDshModulesByOwners（按归属包回收模块图）', () => {
  it('回收归属包的全部已求值模块与 chunk，其他包保留并通知图变化', () => {
    installDshModuleLoader();
    let graphChanges = 0;
    const unsubscribe = onDshModuleGraphChanged(() => {
      graphChanges += 1;
    });
    window.__ModuleLoader__!.load({
      id: 'owner-a',
      chunk: 'client.part.js',
      factory: () => ({ part: 1 }),
    });
    window.__ModuleLoader__!.load({ id: 'owner-a', factory: () => ({ name: 'a' }) });
    window.__ModuleLoader__!.load({ id: 'owner-b', factory: () => ({ name: 'b' }) });
    evaluateDshModuleGraph();
    expect(getDshPluginModule('owner-a')).toBeTruthy();
    expect(getDshPluginModule('owner-a/client.part.js')).toBeTruthy();
    expect(getDshPluginModule('owner-b')).toBeTruthy();
    graphChanges = 0;
    expect(evictDshModulesByOwners('owner-a')).toBe(2);
    expect(getDshPluginModule('owner-a')).toBeUndefined();
    expect(getDshPluginModule('owner-a/client.part.js')).toBeUndefined();
    expect(getDshPluginModule('owner-b')).toBeTruthy();
    expect(graphChanges).toBeGreaterThan(0);
    unsubscribe();
  });

  it('回收待求值 factory：pending 清除后图求值不再执行旧工厂', () => {
    installDshModuleLoader();
    let evaluated = false;
    window.__ModuleLoader__!.load({
      id: 'pending-owner',
      factory: () => {
        evaluated = true;
        return { ok: true };
      },
    });
    expect(evictDshModulesByOwners(['pending-owner'])).toBe(0);
    expect(listPendingDshModuleIds()).not.toContain('pending-owner');
    evaluateDshModuleGraph();
    expect(evaluated).toBe(false);
  });

  it('归属占位共享模块：仍有其他声明插件时保留，最后一个归属回收后移除', () => {
    registerDshPlaceholderModules(['@deepseek-ai/dsh-client-ui-shared'], 'owner-a');
    registerDshPlaceholderModules(['@deepseek-ai/dsh-client-ui-shared/client'], 'owner-b');
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'probe-shared',
      factory: (require) => ({ shared: require('@deepseek-ai/dsh-client-ui-shared') }),
    });
    evaluateDshModuleGraph();
    expect(getDshPluginModule('probe-shared')).toBeTruthy();
    evictDshModulesByOwners('probe-shared');
    expect(evictDshModulesByOwners('owner-a')).toBe(0);
    // info 仍有 owner-b 声明：占位保留，require 仍可解析
    evaluateDshModuleGraph();
    window.__ModuleLoader__!.load({
      id: 'probe-after-a',
      factory: (require) => ({ shared: require('@deepseek-ai/dsh-client-ui-shared') }),
    });
    expect(evaluateDshModuleGraph()).toEqual([]);
    evictDshModulesByOwners('probe-after-a');
    expect(evictDshModulesByOwners('owner-b')).toBe(0);
    window.__ModuleLoader__!.load({
      id: 'probe-after-b',
      factory: (require) => ({ shared: require('@deepseek-ai/dsh-client-ui-shared') }),
    });
    const failures = evaluateDshModuleGraph();
    expect(failures.some((item) => item.reason.includes('dsh-module-not-found'))).toBe(true);
  });

  it('匿名占位共享模块不被具名归属回收误删', () => {
    registerDshPlaceholderModules(['@deepseek-ai/dsh-client-ui-anon']);
    registerDshPlaceholderModules(['@deepseek-ai/dsh-client-ui-named'], 'owner-a');
    evictDshModulesByOwners('owner-a');
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'probe-anon',
      factory: (require) => ({ anon: require('@deepseek-ai/dsh-client-ui-anon') }),
    });
    window.__ModuleLoader__!.load({
      id: 'probe-named',
      factory: (require) => ({ named: require('@deepseek-ai/dsh-client-ui-named') }),
    });
    const failures = evaluateDshModuleGraph();
    expect(failures.map((item) => item.id)).toEqual(['probe-named']);
    const exports = getDshPluginModule('probe-anon') as { anon?: unknown };
    expect(exports.anon).toEqual({});
    expect(getDshPluginModule('probe-named')).toBeUndefined();
  });

  it('@deepseek-ai/cordis 提供最小 Service/Context：Service 构造经 ctx.reflect.provide 登记服务', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'probe-cordis',
      factory: (require) => ({ cordis: require('@deepseek-ai/cordis') }),
    });
    expect(evaluateDshModuleGraph()).toEqual([]);
    const exports = getDshPluginModule('probe-cordis') as {
      cordis?: {
        Service: new (ctx: unknown, name?: string) => { ctx?: unknown };
        Context: {
          new (): {
            provide: (name: string, value: unknown) => void;
            extend: (props: Record<string, unknown>) => Record<string, unknown>;
          };
          isContext: (v: unknown) => boolean;
        };
      };
    };
    const cordis = exports.cordis!;
    expect(typeof cordis.Service).toBe('function');
    expect(typeof cordis.Context).toBe('function');

    const provided: Array<{ name: unknown; value: unknown }> = [];
    const ctx = {
      reflect: {
        provide: (name: unknown, value: unknown) => provided.push({ name, value }),
      },
    };
    /** 测试服务子类 */
    class DemoService extends cordis.Service {
      /** 服务名 */
      static provide = 'demo-service';
    }
    const instance = new DemoService(ctx);
    expect(provided).toHaveLength(1);
    expect(provided[0]?.name).toBe('demo-service');
    expect(provided[0]?.value).toBe(instance);
    expect(instance.ctx).toBe(ctx);
    // info tracker 符号写入实例
    expect((instance as unknown as Record<symbol, unknown>)[Symbol.for('cordis.tracker')]).toEqual({
      associate: 'demo-service',
      property: 'ctx',
    });

    // info Context：原型带 cordis.is 标记、isContext 判定、provide/extend 最小面
    const context = new cordis.Context() as {
      provide: (name: string, value: unknown) => void;
      extend: (props: Record<string, unknown>) => Record<string, unknown>;
      demo?: unknown;
      extra?: unknown;
    };
    expect(cordis.Context.isContext(context)).toBe(true);
    expect(cordis.Context.isContext({})).toBe(false);
    context.provide('demo', 1);
    expect(context.demo).toBe(1);
    const extended = context.extend({ extra: 2 });
    expect(extended.demo).toBe(1);
    expect(extended.extra).toBe(2);
  });

  it('resetDshModulesForTest 后 @deepseek-ai/cordis 共享占位仍可用', () => {
    resetDshModulesForTest();
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'probe-cordis-reset',
      factory: (require) => ({ cordis: require('@deepseek-ai/cordis') }),
    });
    expect(evaluateDshModuleGraph()).toEqual([]);
    const exports = getDshPluginModule('probe-cordis-reset') as {
      cordis?: { Service?: unknown; Context?: unknown };
    };
    expect(typeof exports.cordis?.Service).toBe('function');
    expect(typeof exports.cordis?.Context).toBe('function');
  });
});

describe('provides 模块供给（官方 immediately 条目 provides 契约）', () => {
  it('条目注册可通过 provides 提供模块，require 按需求值并绑定提供方包', () => {
    installDshModuleLoader();
    let built = 0;
    window.__ModuleLoader__!.load({
      id: 'provider',
      factory: () => ({ name: 'provider' }),
      provides: {
        'lib-shared': (require) => ({ build: ++built, react: typeof require('react') }),
      },
    });
    window.__ModuleLoader__!.load({
      id: 'consumer',
      factory: (require) => ({ lib: require('lib-shared') }),
    });
    expect(built).toBe(0);
    expect(evaluateDshModuleGraph()).toEqual([]);
    const consumer = getDshPluginModule('consumer') as { lib: { build: number; react: string } };
    expect(consumer.lib.build).toBe(1);
    expect(consumer.lib.react).toBe('object');
    expect(getDshPluginModule('lib-shared')).toBe(consumer.lib);
  });

  it('chunk 注册不允许 provides，重复 id 与宿主共享 id 被拒绝', () => {
    installDshModuleLoader();
    expect(() =>
      window.__ModuleLoader__!.load({
        id: 'chunky',
        chunk: 'client.part.js',
        factory: () => ({}),
        provides: { 'lib-x': () => ({}) },
      }),
    ).toThrow('cannot provide module ids');
    window.__ModuleLoader__!.load({
      id: 'first-provider',
      factory: () => ({}),
      provides: { 'lib-y': () => ({}) },
    });
    expect(() =>
      window.__ModuleLoader__!.load({
        id: 'second-provider',
        factory: () => ({}),
        provides: { 'lib-y': () => ({}) },
      }),
    ).toThrow('already provides it');
    expect(() =>
      window.__ModuleLoader__!.load({
        id: 'host-conflict',
        factory: () => ({}),
        provides: { react: () => ({}) },
      }),
    ).toThrow('already names a registered module or a host module');
    window.__ModuleLoader__!.load({ id: 'pending-mod', factory: () => ({}) });
    expect(() =>
      window.__ModuleLoader__!.load({
        id: 'pending-conflict',
        factory: () => ({}),
        provides: { 'pending-mod': () => ({}) },
      }),
    ).toThrow('already names a registered module or a host module');
  });

  it('提供方被回收时其 provided 模块同步移除', () => {
    installDshModuleLoader();
    window.__ModuleLoader__!.load({
      id: 'provider-evict',
      factory: () => ({}),
      provides: { 'lib-evict': () => ({ ok: true }) },
    });
    window.__ModuleLoader__!.load({
      id: 'consumer-evict',
      factory: (require) => ({ lib: require('lib-evict') }),
    });
    expect(evaluateDshModuleGraph()).toEqual([]);
    expect(getDshPluginModule('lib-evict')).toBeDefined();
    evictDshModulesByOwners('provider-evict');
    expect(getDshPluginModule('lib-evict')).toBeUndefined();
  });
});

describe('gateway 客户端共享模块', () => {
  it('@deepseek-ai/dsh-api-gateway/client 解析到真实 gateway 符号，占位注册不覆盖', () => {
    installDshModuleLoader();
    registerDshPlaceholderModules(['@deepseek-ai/dsh-api-gateway'], 'bundle:gateway-probe');
    window.__ModuleLoader__!.load({
      id: 'gateway-probe',
      factory: (require) => {
        const mod = require('@deepseek-ai/dsh-api-gateway/client') as Record<string, unknown>;
        return { snapshotStream: mod.RemoteSnapshotStream, carrierError: mod.RemoteStreamCarrierError };
      },
    });
    expect(evaluateDshModuleGraph()).toEqual([]);
    const probe = getDshPluginModule('gateway-probe') as { snapshotStream: unknown; carrierError: unknown };
    expect(typeof probe.snapshotStream).toBe('function');
    expect(typeof probe.carrierError).toBe('function');
  });
});
