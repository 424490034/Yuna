/**
 * @jest-environment jsdom
 */
/**
 * 宿主 ctx 服务面用例：CUA / app-cast 消费的 7 个服务与 ctx.inject / ctx.plugin 子作用域语义。
 */
import { createDshPluginContext, resetProvidedServicesForTest, resetSessionPanelActivitiesForTest, setDshOnScreenSession } from '../dshContextShim';
import { createSnapshotStore } from '../dshClientStoreBridge';
import { PLUGIN_SETTINGS_OPEN_EVENT } from '../../pluginSlotsCore';
import {
  sessionPanelActivityHub,
  type DshSessionPanelActivityItem,
} from '../dshSessionPanelActivityHub';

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
    sidebarRight.mounted.set('thread-1');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(sidebarRight.mounted.getSnapshot()).toBe('thread-1');
    unsubscribe();
    sidebarRight.mounted.set(undefined);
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
});
