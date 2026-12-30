/**
 * @jest-environment jsdom
 */
/**
 * 宿主 ctx 服务面用例：CUA / app-cast 消费的 7 个服务与 ctx.inject / ctx.plugin 子作用域语义。
 */
import { createDshPluginContext, resetProvidedServicesForTest, resetSessionPanelActivitiesForTest, setDshOnScreenSession } from '../dshContextShim';
import { createSnapshotStore } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';
import { PLUGIN_SETTINGS_OPEN_EVENT } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { publishDshWorkspaceNavigationSnapshot } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshWorkspaceNavigationBridge';
import {
  sessionPanelActivityHub,
  type DshSessionPanelActivityItem,
} from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshSessionPanelActivityHub';

beforeEach(() => {
  resetProvidedServicesForTest();
  resetSessionPanelActivitiesForTest();
});

afterEach(() => {
  resetProvidedServicesForTest();
  resetSessionPanelActivitiesForTest();
});

describe('宿主 ctx 服务面', () => {
  it('shortcuts.runtime 恒为 desktop（ctx 属性与 get 同源）', () => {
    const bundle = createDshPluginContext('test:services');
    const get = bundle.ctx.get as (name: string) => unknown;
    expect((get('shortcuts') as { runtime: string }).runtime).toBe('desktop');
    expect((bundle.ctx as { shortcuts?: { runtime?: string } }).shortcuts?.runtime).toBe('desktop');
  });

  it('connection.generation 提供快照与订阅（重连代际变化可通知）', () => {
    const bundle = createDshPluginContext('test:services');
    const connection = bundle.ctx.connection as {
      interactions: string;
      generation: ReturnType<typeof createSnapshotStore<boolean>>;
    };
    expect(connection.interactions).toBe('answer');
    expect(connection.generation.getSnapshot()).toBe(true);
    const listener = jest.fn();
    const unsubscribe = connection.generation.subscribe(listener);
    connection.generation.set(false);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(connection.generation.getSnapshot()).toBe(false);
    unsubscribe();
    connection.generation.set(true);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('connection.state 提供官方连接状态快照与订阅（IDE 环回恒为 connected）', () => {
    const bundle = createDshPluginContext('test:services');
    const connection = bundle.ctx.connection as {
      state: ReturnType<typeof createSnapshotStore<'connected' | 'disconnected' | 'connecting'>>;
    };
    expect(connection.state.getSnapshot()).toBe('connected');
    const listener = jest.fn();
    const unsubscribe = connection.state.subscribe(listener);
    connection.state.set('disconnected');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(connection.state.getSnapshot()).toBe('disconnected');
    unsubscribe();
    connection.state.set('connected');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('sidebarRight.mounted 提供挂载会话快照与订阅', () => {
    const bundle = createDshPluginContext('test:services');
    const sidebarRight = bundle.ctx.sidebarRight as {
      openTab: (tab: unknown) => void;
      mounted: ReturnType<typeof createSnapshotStore<string | undefined>>;
    };
    expect(typeof sidebarRight.openTab).toBe('function');
    expect(sidebarRight.mounted.getSnapshot()).toBeUndefined();
    const listener = jest.fn();
    const unsubscribe = sidebarRight.mounted.subscribe(listener);
    publishDshWorkspaceNavigationSnapshot({ sessionId: 'thread-1' });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(sidebarRight.mounted.getSnapshot()).toBe('thread-1');
    unsubscribe();
    publishDshWorkspaceNavigationSnapshot({});
  });

  it('setDshOnScreenSession 写入 sidebarRight.mounted 并通知订阅（空串归一为 undefined）', () => {
    const bundle = createDshPluginContext('test:services');
    const sidebarRight = bundle.ctx.sidebarRight as {
      mounted: ReturnType<typeof createSnapshotStore<string | undefined>>;
    };
    setDshOnScreenSession(undefined);
    const listener = jest.fn();
    const unsubscribe = sidebarRight.mounted.subscribe(listener);
    setDshOnScreenSession('thread-9');
    expect(sidebarRight.mounted.getSnapshot()).toBe('thread-9');
    expect(listener).toHaveBeenCalledTimes(1);
    // info 值未变不重复通知
    setDshOnScreenSession('thread-9');
    expect(listener).toHaveBeenCalledTimes(1);
    setDshOnScreenSession('   ');
    expect(sidebarRight.mounted.getSnapshot()).toBeUndefined();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it('pluginNavigation.openItem 派发设置页打开事件', () => {
    const seen: Array<Record<string, unknown>> = [];
    const listener = (event: Event): void => {
      seen.push((event as CustomEvent<Record<string, unknown>>).detail);
    };
    window.addEventListener(PLUGIN_SETTINGS_OPEN_EVENT, listener);
    const bundle = createDshPluginContext('test:services');
    const navigation = bundle.ctx.pluginNavigation as { openItem: (id: string) => void };
    navigation.openItem('ui-cua');
    window.removeEventListener(PLUGIN_SETTINGS_OPEN_EVENT, listener);
    expect(seen).toEqual([{ sectionId: 'ui-cua' }]);
  });

  it('resources.register 注册提供者并按地址产出 live 快照，注销回落 none', async () => {
    const bundle = createDshPluginContext('test:services');
    const resources = bundle.ctx.resources as {
      register: (provider: {
        protocol: string;
        open: (address: string, context: { signal: AbortSignal }) => AsyncIterable<unknown>;
      }) => () => void;
      source: (address: string) => {
        getSnapshot: () => { status: string; value: unknown };
        subscribe: (listener: () => void) => () => void;
      };
    };
    const disposeProvider = resources.register({
      protocol: 'cua-app-icon',
      open: async function* () {
        yield { ok: true, value: { icon: 'data:image/png;base64,AA' } };
      },
    });
    const address = 'dsh-resource://cua-app-icon/app-1';
    const source = resources.source(address);
    const listener = jest.fn();
    const unsubscribe = source.subscribe(listener);
    for (let index = 0; index < 6; index += 1) {
      await Promise.resolve();
    }
    expect(source.getSnapshot().status).toBe('live');
    expect(source.getSnapshot().value).toEqual({ icon: 'data:image/png;base64,AA' });
    expect(listener).toHaveBeenCalled();
    unsubscribe();
    disposeProvider();
    for (let index = 0; index < 4; index += 1) {
      await Promise.resolve();
    }
    expect(source.getSnapshot().status).toBe('none');
  });

  it('scriptRealms 将 create 交给已注册 provider，释放后拒绝调用', async () => {
    const bundle = createDshPluginContext('test:services');
    const service = (bundle.ctx.get as (name: string) => unknown)('scriptRealms') as {
      register: (name: string, factory: { create: (options: unknown) => Promise<unknown> }) => () => void;
      create: (name: string, options: unknown) => Promise<unknown>;
    };
    const realm = { id: 'realm-1' };
    const create = jest.fn().mockResolvedValue(realm);
    const dispose = service.register('iframe', { create });
    const signal = new AbortController().signal;
    await expect(service.create('iframe', { id: 'realm-1', signal })).resolves.toBe(realm);
    expect(create).toHaveBeenCalledWith({ id: 'realm-1', signal });
    dispose();
    await expect(service.create('iframe', { id: 'realm-1', signal })).rejects.toThrow('is not registered');
  });

  it('sandboxPolicy 返回官方模式枚举、绝对工作区根和本会话写权限', () => {
    const bundle = createDshPluginContext('test:services');
    const service = (bundle.ctx.get as (name: string) => unknown)('sandboxPolicy') as {
      resolve: (request?: { session?: unknown; mode?: string }) => {
        mode: string;
        workspaceRoot: string;
        sessionId?: string;
        additionalWritableRoots?: readonly string[];
      };
      registerWritableRoot: (session: object, directory: string) => () => void;
    };
    const session = { id: 'session-1', header: { cwd: 'C:/workspace' } };
    expect(service.resolve()).toMatchObject({ mode: 'danger-full-access' });
    expect(service.resolve()).toMatchObject({ workspaceRoot: expect.stringMatching(/^(?:[A-Za-z]:[\\/]|\/)/) });
    const dispose = service.registerWritableRoot(session, 'C:/extra');
    expect(service.resolve({ session, mode: 'workspace-write' })).toMatchObject({
      mode: 'workspace-write', workspaceRoot: 'C:/workspace', sessionId: 'session-1',
      additionalWritableRoots: ['C:/extra'],
    });
    dispose();
    expect(service.resolve({ session }).additionalWritableRoots).toBeUndefined();
  });

  it('desktopFiles 复用 IDE 的原生 reveal/open 通道并返回官方 opened 形状', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true });
    const previous = (window as unknown as { yunaShell?: unknown }).yunaShell;
    (window as unknown as { yunaShell?: unknown }).yunaShell = { invoke };
    try {
      const bundle = createDshPluginContext('test:services');
      const service = (bundle.ctx.get as (name: string) => unknown)('desktopFiles') as {
        canOpen: () => boolean;
        hostDesktop: () => { available: boolean; fileManager: string | null; name: string };
        open: (request: object) => Promise<{ opened: true }>;
      };
      expect(service.canOpen()).toBe(true);
      expect(service.hostDesktop()).toMatchObject({ available: true });
      await expect(service.open({ path: 'C:/workspace/a.txt', action: 'reveal' })).resolves.toEqual({ opened: true });
      expect(invoke).toHaveBeenCalledWith('shell:revealAbsolutePath', 'C:/workspace/a.txt');
    } finally {
      (window as unknown as { yunaShell?: unknown }).yunaShell = previous;
    }
  });

  it('workspaceChanges.summary 首次调用触发宿主拉取并缓存结果', async () => {
    const invoke = jest.fn(async (channel: string, _payload?: unknown) => {
      if (channel === 'cordis:remoteCall') {
        return { ok: true, value: { turn: 2, cwd: 'C:/workspace', files: [], total: 0, added: 1, deleted: 0 } };
      }
      return null;
    });
    const previous = (window as unknown as { yunaShell?: unknown }).yunaShell;
    (window as unknown as { yunaShell?: unknown }).yunaShell = { invoke };
    try {
      const bundle = createDshPluginContext('test:services');
      const service = (bundle.ctx.get as (name: string) => unknown)('workspaceChanges') as {
        summary: (sessionId: string, seq: number) => unknown;
      };
      expect(service.summary('summary-session', 9)).toBeUndefined();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(service.summary('summary-session', 9)).toMatchObject({ turn: 2, added: 1 });
      expect(invoke).toHaveBeenCalledTimes(1);
      const payload = invoke.mock.calls[0]?.[1] as unknown as { namespace?: string; method?: string; args?: unknown[] };
      expect(payload.namespace).toBe('workspaceChanges');
      expect(payload.method).toBe('summary');
      expect(payload.args).toEqual(['summary-session', 9]);
    } finally {
      (window as unknown as { yunaShell?: unknown }).yunaShell = previous;
    }
  });

  it('workspace.follow 流首帧发布工作区 baseline', async () => {
    const bundle = createDshPluginContext('test:services');
    const remote = bundle.ctx.remote as unknown as {
      workspace: { follow: (signal: AbortSignal) => AsyncIterable<unknown> };
    };
    const controller = new AbortController();
    const iterator = remote.workspace.follow(controller.signal)[Symbol.asyncIterator]();
    const first = await iterator.next();
    expect(first.done).toBe(false);
    expect(first.value).toMatchObject({
      type: 'baseline',
      value: { items: [], archivedSessionIds: [], pinnedSessionIds: [] },
    });
    controller.abort();
  });

  it('commandUi.candidates 由 IDE 斜杠命令目录生成候选行并按 query 过滤', async () => {
    const bundle = createDshPluginContext('test:services');
    const commandUi = (bundle.ctx.get as (name: string) => unknown)('commandUi') as {
      candidates: (session: unknown, req: { query: string }) => Promise<Array<{ name: string; label?: string; description?: string }>>;
      decorate: (spec: Record<string, unknown>) => () => void;
    };
    const all = await commandUi.candidates(undefined, { query: '' });
    expect(all.length).toBeGreaterThan(0);
    expect(all.some((row) => row.name === 'create-skill')).toBe(true);
    const filtered = await commandUi.candidates(undefined, { query: 'create-skill' });
    expect(filtered.map((row) => row.name)).toContain('create-skill');
    const undo = commandUi.decorate({ name: 'create-skill', label: '自建技能' });
    const decorated = await commandUi.candidates(undefined, { query: 'create-skill' });
    expect(decorated.find((row) => row.name === 'create-skill')?.label).toBe('自建技能');
    undo();
  });

  it('fs.processPathFromHostPath 映射绝对路径、拒绝相对路径', () => {
    const bundle = createDshPluginContext('test:services');
    const fs = (bundle.ctx.get as (name: string) => unknown)('fs') as {
      processPathFromHostPath: (path: string) => string | undefined;
    };
    expect(fs.processPathFromHostPath('C:/workspace/a.txt')).toBe('C:/workspace/a.txt');
    expect(fs.processPathFromHostPath('/home/u/a.txt/')).toBe('/home/u/a.txt');
    expect(fs.processPathFromHostPath('/')).toBe('/');
    expect(fs.processPathFromHostPath('\\\\server\\share\\x')).toBe('\\\\server\\share\\x');
    expect(fs.processPathFromHostPath('relative/a.txt')).toBeUndefined();
    expect(fs.processPathFromHostPath('')).toBeUndefined();
  });

  it('loader 暴露 ClientModuleLoader 的 identity、entry options 与 dispose 面', async () => {
    const bundle = createDshPluginContext('test:services');
    const loader = (bundle.ctx.get as (name: string) => unknown)('loader') as {
      internal: { version: string; activeRecords: () => Iterable<unknown> };
      entries: () => Iterable<{ id: string; options: { name: string } }>;
      resolve: (id: string) => { id: string; options: { name: string } };
      ensureId: (options: { name: string }) => string;
    };
    expect(loader.internal.version).toBe('client');
    expect(loader.resolve('demo')).toMatchObject({ id: 'demo', options: { name: 'demo' } });
    expect(loader.ensureId({ name: 'demo' })).toBe('demo');
    expect([...loader.entries()].every(entry => entry.options.name === entry.id)).toBe(true);
    expect([...loader.internal.activeRecords()]).toBeInstanceOf(Array);
  });

  it('loader 暴露官方 ctx/logger/locate/unwrapExports 契约面', () => {
    const bundle = createDshPluginContext('test:services');
    const loader = (bundle.ctx.get as (name: string) => unknown)('loader') as {
      ctx: Record<string, unknown>;
      logger: Record<string, unknown>;
      builtins: Record<string, unknown>;
      locate: (fiber?: Record<string, unknown>) => string | undefined;
      unwrapExports: (value: unknown) => unknown;
    };
    expect(typeof loader.ctx.on).toBe('function');
    expect(typeof loader.ctx.effect).toBe('function');
    expect(typeof loader.logger.info).toBe('function');
    expect(typeof loader.logger.warn).toBe('function');
    expect(typeof loader.logger.error).toBe('function');
    expect(typeof loader.builtins).toBe('object');
    const fiber = { parent: { fiber: { parent: { fiber: { entry: { id: 'demo' } } } } } };
    expect(loader.locate(fiber)).toBe('demo');
    expect(loader.locate({ parent: { fiber: {} } })).toBeUndefined();
    expect(loader.locate()).toBeUndefined();
    expect(loader.unwrapExports({ default: { apply() {} } })).toMatchObject({ apply: expect.any(Function) });
    expect(loader.unwrapExports({ __esModule: true, default: 7 })).toBe(7);
    expect(loader.unwrapExports({ __esModule: true, other: true })).toMatchObject({ other: true });
    expect(loader.unwrapExports(null)).toBeNull();
  });

  it('sessionPanelActivities 提供 register/hold/entries/subscribe/registeredActivities/items', () => {
    const bundle = createDshPluginContext('test:services');
    type Snapshot<T> = { getSnapshot: () => T; subscribe: (listener: () => void) => () => void };
    const service = (bundle.ctx.get as (name: string) => unknown)('sessionPanelActivities') as {
      register: (activity: unknown) => () => void;
      hold: (sessionId: string) => () => void;
      entries: () => readonly { id: string }[];
      subscribe: (listener: () => void) => () => void;
      registeredActivities: Snapshot<readonly { id: string }[]>;
      items: Snapshot<ReadonlyMap<string, ReadonlyMap<string, readonly DshSessionPanelActivityItem[]>>>;
    };
    const store = createSnapshotStore<readonly DshSessionPanelActivityItem[]>([
      { id: 'app-1', status: 'running', text: '记事本', time: 1000 },
    ]);
    const listener = jest.fn();
    const unsubscribe = service.subscribe(listener);
    const releaseHold = service.hold('thread-1');
    const dispose = service.register({
      id: 'computer-use-apps',
      order: 400,
      title: () => '电脑操作',
      observe: () => store,
    });
    expect(service.entries().map((entry) => entry.id)).toEqual(['computer-use-apps']);
    expect(service.registeredActivities.getSnapshot().map((entry) => entry.id)).toEqual([
      'computer-use-apps',
    ]);
    const items = service.items.getSnapshot().get('thread-1')?.get('computer-use-apps');
    expect(items?.map((item) => item.id)).toEqual(['app-1']);
    expect(listener).toHaveBeenCalled();
    // info 登记注销函数随插件 disposers 回收
    expect(bundle.disposers.length).toBeGreaterThan(0);
    dispose();
    releaseHold();
    unsubscribe();
    expect(service.entries()).toHaveLength(0);
    expect(sessionPanelActivityHub.entries()).toHaveLength(0);
  });
});

describe('ctx.inject / ctx.plugin 子作用域', () => {
  it('ctx.inject 依赖就绪立即执行，回调内 effect 随插件卸载回收', () => {
    const bundle = createDshPluginContext('test:inject');
    const cleaned = jest.fn();
    let scopeSeen: unknown;
    (bundle.ctx.inject as (deps: string[], callback: (scope: unknown) => void) => void)(['shortcuts'], (scope) => {
      scopeSeen = scope;
      const scoped = scope as { effect: (fn: () => () => void) => unknown };
      scoped.effect(() => () => cleaned());
    });
    expect(scopeSeen).toBeDefined();
    expect((scopeSeen as { slots?: unknown }).slots).toBeDefined();
    for (const dispose of bundle.disposers) {
      dispose();
    }
    expect(cleaned).toHaveBeenCalledTimes(1);
  });

  it('ctx.inject 依赖缺失时延迟，ctx.provide 到位后唤醒执行', () => {
    const bundle = createDshPluginContext('test:inject');
    const callback = jest.fn();
    const handle = (bundle.ctx.inject as (deps: string[], cb: (scope: unknown) => void) => {
      dispose: () => Promise<void>;
    })(['customService'], callback);
    expect(callback).not.toHaveBeenCalled();
    (bundle.ctx.provide as (name: string, value: unknown) => void)('customService', { ready: true });
    expect(callback).toHaveBeenCalledTimes(1);
    const scope = callback.mock.calls[0]?.[0] as { get: (name: string) => unknown };
    expect(scope.get('customService')).toEqual({ ready: true });
    void handle.dispose();
  });

  it('ctx.inject 等待 remote.<ns> 时，remote.$mount 后唤醒执行', async () => {
    const bundle = createDshPluginContext('test:inject');
    const callback = jest.fn();
    (bundle.ctx.inject as (deps: string[], cb: (scope: unknown) => void) => void)(['remote.demo'], callback);
    expect(callback).not.toHaveBeenCalled();
    const remote = bundle.ctx.remote as { $mount: (contribution: unknown) => Promise<() => Promise<void>> };
    const unmount = await remote.$mount({
      package: 'test-demo',
      descriptors: [{ namespace: 'demo', method: 'ping' }],
      methods: { 'demo/ping': { service: 'demo' } },
    });
    expect(callback).toHaveBeenCalledTimes(1);
    await unmount();
    // info 未挂载 remote 命名空间在无平台 shell 时为 undefined，等待回调不会被误唤醒
    const bundle2 = createDshPluginContext('test:inject-2');
    const never = jest.fn();
    (bundle2.ctx.inject as (deps: string[], cb: (scope: unknown) => void) => void)(['remote.missing'], never);
    expect(never).not.toHaveBeenCalled();
    for (const dispose of bundle2.disposers) {
      dispose();
    }
  });

  it('ctx.plugin 支持函数与 { apply } 形态，fiber.dispose 回收子作用域资源', async () => {
    const bundle = createDshPluginContext('test:plugin');
    const cleanedFn = jest.fn();
    const cleanedObj = jest.fn();
    const plugin = bundle.ctx.plugin as (input: unknown) => { dispose: () => Promise<void> };
    const fiber = plugin((scope: unknown) => {
      const scoped = scope as { effect: (fn: () => () => void) => unknown; get: (name: string) => unknown };
      scoped.effect(() => () => cleanedFn());
      expect(scoped.get('shortcuts')).toBeDefined();
    });
    const fiber2 = plugin({
      apply: (scope: unknown) => {
        const scoped = scope as { effect: (fn: () => () => void) => unknown };
        scoped.effect(() => () => cleanedObj());
      },
    });
    await fiber.dispose();
    expect(cleanedFn).toHaveBeenCalledTimes(1);
    expect(cleanedObj).not.toHaveBeenCalled();
    await fiber2.dispose();
    expect(cleanedObj).toHaveBeenCalledTimes(1);
  });

  it('ctx.plugin 支持 ES class 插件（Cordis Service 子类）并按名称提供服务', async () => {
    const bundle = createDshPluginContext('test:plugin-class');
    const plugin = bundle.ctx.plugin as (input: unknown) => { dispose: () => Promise<void> };
    class DemoService {
      readonly marker = 'class-plugin';
      constructor(ctx: { reflect: { provide: (name: string, value: unknown) => () => void } }) {
        ctx.reflect.provide('demoClassService', this);
      }
    }
    const fiber = plugin(DemoService);
    const ctx = bundle.ctx as unknown as { get: (name: string) => unknown };
    expect(ctx.get('demoClassService')).toBeInstanceOf(DemoService);
    expect((ctx.get('demoClassService') as { marker?: string }).marker).toBe('class-plugin');
    await fiber.dispose();
  });

  it('ctx.use 兼容 Cordis 4.3 新入口并透传配置到函数/对象插件和作用域子插件', async () => {
    const bundle = createDshPluginContext('test:use');
    const use = bundle.ctx.use as (input: unknown, config?: unknown) => { dispose: () => Promise<void> };
    const configs: unknown[] = [];
    const fiber = use((scope: { use: (input: unknown, config?: unknown) => unknown }, config?: unknown) => {
      configs.push(config);
      scope.use((childScope: unknown, childConfig?: unknown) => {
        configs.push(childConfig);
      }, { nested: true });
    }, { mode: 'functional' });
    const objectFiber = use({
      apply: (_scope: unknown, config?: unknown) => {
        configs.push(config);
      },
    }, { mode: 'object' });
    expect(configs).toEqual([{ mode: 'functional' }, { nested: true }, { mode: 'object' }]);
    await fiber.dispose();
    await objectFiber.dispose();
  });
});
