/**
 * @jest-environment jsdom
 */
/**
 * dshRemote 用例：remote.$mount 命名空间注册、pluginEvents/follow 基线流、
 * remote.$stream 单代帧包裹与取消。
 */
import { createDshPluginContext } from '../dshContextShim';
import { IpcMainKey } from '../../../../../../../agent-chat/src/vendor/main/consts';
import {
  evaluateDshModuleGraph,
  installDshModuleLoader,
  recordDshModuleOwnerMeta,
  resetDshModulesForTest,
} from '../dshModuleRegistry';
import { buildDshModuleGraph } from '../dshPluginEvents';

/** ctx 窄化（测试取用面） */
interface TestCtx {
  get: (name: string) => unknown;
  remote: {
    $mount: (contribution: unknown) => Promise<() => Promise<void>>;
    $stream: <Item>(
      options: {
        name: string;
        open: (signal: AbortSignal) => AsyncIterable<Item>;
        ended: (accepted: boolean) => Error;
      },
    ) => {
      signal: AbortSignal;
      dispose: () => Promise<void>;
      [Symbol.asyncIterator](): AsyncIterator<{
        generation: number;
        value: Item;
        signal: AbortSignal;
        accept: () => void;
      }>;
    };
  };
}

/** 官方 client-hmr 的 $mount 消费形态（generated remote stub 等价） */
const PLUGIN_EVENTS_STUB = {
  package: 'test-plugin',
  methods: {
    'pluginEvents/follow': { service: 'pluginEvents', mode: 'stream' },
  },
};

beforeEach(() => {
  installDshModuleLoader();
});

afterEach(() => {
  resetDshModulesForTest();
});

describe('remote.$mount 命名空间', () => {
  it('生成 remote stub methods 表注册后 ctx.get(remote.<ns>) 可回查', async () => {
    const bundle = createDshPluginContext('user:p1');
    const ctx = bundle.ctx as unknown as TestCtx;
    const unmount = await ctx.remote.$mount(PLUGIN_EVENTS_STUB);
    const namespace = ctx.get('remote.pluginEvents') as { follow: unknown };
    expect(typeof namespace?.follow).toBe('function');
    await unmount();
    expect(ctx.get('remote.pluginEvents')).toBeUndefined();
  });

  it('descriptors 数组形态同样注册且流方法指向宿主 pluginEvents', async () => {
    const bundle = createDshPluginContext('user:p1');
    const ctx = bundle.ctx as unknown as TestCtx;
    await ctx.remote.$mount({
      package: 'test-plugin',
      descriptors: [{ namespace: 'pluginEvents', method: 'follow', mode: 'stream' }],
    });
    const namespace = ctx.get('remote.pluginEvents') as {
      follow: (...args: unknown[]) => AsyncIterable<unknown>;
    };
    const signal = new AbortController().signal;
    const iterator = namespace.follow(signal)[Symbol.asyncIterator]();
    const first = await iterator.next();
    expect((first.value as { type: string }).type).toBe('baseline');
    await iterator.return?.();
  });

  it('直接方法缺宿主实现时返回 gateway/not-found 失败结果', async () => {
    const bundle = createDshPluginContext('user:p1');
    const ctx = bundle.ctx as unknown as TestCtx;
    await ctx.remote.$mount({
      package: 'test-plugin',
      methods: { 'session/list': { service: 'session', mode: 'direct' } },
    });
    const namespace = ctx.get('remote.session') as {
      list: () => Promise<{ ok: boolean; error: { code: string } }>;
    };
    const result = await namespace.list();
    expect(result.ok).toBe(false);
    expect(result.error.code).toBe('gateway/not-found');
  });
});

describe('pluginEvents/follow 基线流', () => {
  it('baseline 携带当前模块图，后续注册产出 graph 增量帧', async () => {
    const bundle = createDshPluginContext('user:p1');
    const ctx = bundle.ctx as unknown as TestCtx;
    await ctx.remote.$mount(PLUGIN_EVENTS_STUB);
    const namespace = ctx.get('remote.pluginEvents') as {
      follow: (signal: AbortSignal) => AsyncIterable<unknown>;
    };
    const controller = new AbortController();
    const iterator = namespace.follow(controller.signal)[Symbol.asyncIterator]();
    const baseline = (await iterator.next()).value as {
      type: string;
      graph: { rev: string; entries: Array<{ id: string; url: string; rev: string }> };
    };
    expect(baseline.type).toBe('baseline');
    expect(Array.isArray(baseline.graph.entries)).toBe(true);

    // info 官方语义：图变化（新 factory 注册）产出 graph 增量帧
    (window.__ModuleLoader__ as { load: (spec: unknown) => void }).load({
      id: 'test-event-module',
      factory: () => ({ apply: () => undefined }),
    });
    const graph = (await iterator.next()).value as {
      type: string;
      graph: { entries: Array<{ id: string }> };
    };
    expect(graph.type).toBe('graph');
    expect(graph.graph.entries.map((entry) => entry.id)).toContain('test-event-module');
    controller.abort();
    await iterator.return?.();
  });

  it('求值完成也产出 graph 帧，baseline 行字段为占位口径', async () => {
    const bundle = createDshPluginContext('user:p1');
    const ctx = bundle.ctx as unknown as TestCtx;
    await ctx.remote.$mount(PLUGIN_EVENTS_STUB);
    const namespace = ctx.get('remote.pluginEvents') as {
      follow: (signal: AbortSignal) => AsyncIterable<unknown>;
    };
    const controller = new AbortController();
    const iterator = namespace.follow(controller.signal)[Symbol.asyncIterator]();
    const baseline = (await iterator.next()).value as {
      graph: { batches: unknown[] };
    };
    expect(baseline.graph.batches).toEqual([]);

    (window.__ModuleLoader__ as { load: (spec: unknown) => void }).load({
      id: 'test-eval-module',
      factory: () => ({}),
    });
    evaluateDshModuleGraph();
    const graph = (await iterator.next()).value as {
      type: string;
      graph: { entries: Array<{ id: string }> };
    };
    expect(graph.type).toBe('graph');
    expect(graph.graph.entries.map((entry) => entry.id)).toContain('test-eval-module');
    controller.abort();
    await iterator.return?.();
  });

  it('图行携带真实声明元信息，批次按 immediately 划分 bootstrap/application 两阶段', () => {
    recordDshModuleOwnerMeta('boot-pkg', {
      pluginId: 'user:/plugins/boot',
      packageName: '@scope/boot-pkg',
      inject: ['@scope/shared'],
      external: ['@scope/shared/client'],
      immediately: true,
      entryUrl:
        'http://127.0.0.1:15000/api/ide/plugin/file?installDir=%2Fplugins%2Fboot&path=lib%2Fclient.js&rev=111111111111',
      installDir: '/plugins/boot',
      baseUrl: 'http://127.0.0.1:15000/api',
    });
    recordDshModuleOwnerMeta('app-pkg', {
      pluginId: 'user:/plugins/app',
      packageName: 'app-pkg',
      inject: [],
      external: [],
      immediately: false,
      entryUrl:
        'http://127.0.0.1:15000/api/ide/plugin/file?installDir=%2Fplugins%2Fapp&path=lib%2Fclient.js&rev=222222222222',
      installDir: '/plugins/app',
      baseUrl: 'http://127.0.0.1:15000/api',
    });
    recordDshModuleOwnerMeta('isolated-pkg', {
      pluginId: 'user:/plugins/iso',
      packageName: 'isolated-pkg',
      inject: [],
      external: [],
      immediately: false,
      isolation: 'script',
      entryUrl:
        'http://127.0.0.1:15000/api/ide/plugin/file?installDir=%2Fplugins%2Fiso&path=lib%2Fclient.js&rev=333333333333',
      installDir: '/plugins/iso',
      baseUrl: 'http://127.0.0.1:15000/api',
    });
    (window.__ModuleLoader__ as { load: (spec: unknown) => void }).load({
      id: 'boot-pkg',
      factory: () => ({}),
    });
    (window.__ModuleLoader__ as { load: (spec: unknown) => void }).load({
      id: 'app-pkg',
      factory: () => ({}),
    });
    (window.__ModuleLoader__ as { load: (spec: unknown) => void }).load({
      id: 'isolated-pkg',
      factory: () => ({}),
    });
    const graph = buildDshModuleGraph();
    const boot = graph.entries.find((entry) => entry.id === 'boot-pkg');
    expect(boot).toMatchObject({
      id: 'boot-pkg',
      rev: '111111111111',
      inject: ['@scope/shared'],
      external: ['@scope/shared/client'],
      immediately: true,
    });
    expect(graph.entries.find((entry) => entry.id === 'boot-pkg')?.immediately).toBe(true);
    expect(graph.entries.find((entry) => entry.id === 'app-pkg')?.immediately).toBeUndefined();
    expect(graph.entries.find((entry) => entry.id === 'isolated-pkg')?.isolation).toBe('script');
    const bootstrap = graph.batches.filter((batch) => batch.phase === 'bootstrap');
    const application = graph.batches.filter((batch) => batch.phase === 'application');
    expect(bootstrap).toHaveLength(1);
    expect(bootstrap[0]?.entries).toEqual(['boot-pkg']);
    expect(bootstrap[0]?.url).toContain('/ide/plugin/combo?items=');
    expect(bootstrap[0]?.rev).toMatch(/^[0-9a-f]{12}$/);
    // info 脚本隔离行不进入批次；application 仅含常规行
    expect(application.flatMap((batch) => batch.entries)).toEqual(['app-pkg']);
  });
});

describe('remote.$stream 单代流', () => {
  it('逐帧包裹 RemoteStreamItem，accept 后 dispose 干净收束', async () => {
    const bundle = createDshPluginContext('user:p1');
    const ctx = bundle.ctx as unknown as TestCtx;
    await ctx.remote.$mount(PLUGIN_EVENTS_STUB);
    const namespace = ctx.get('remote.pluginEvents') as {
      follow: (signal: AbortSignal) => AsyncIterable<unknown>;
    };
    const stream = ctx.remote.$stream<unknown>({
      name: 'plugin events',
      open: (signal) => namespace.follow(signal),
      ended: () => new Error('plugin events stream ended'),
    });
    const iterator = stream[Symbol.asyncIterator]();
    const first = await iterator.next();
    expect(first.value.generation).toBe(1);
    const frame = first.value.value as { type: string };
    expect(frame.type).toBe('baseline');
    first.value.accept();
    await stream.dispose();
    const done = await iterator.next();
    expect(done.done).toBe(true);
  });

  it('open 正常结束（非取消）时按 ended 分类终局', async () => {
    const stream = (createDshPluginContext('user:p1').ctx as unknown as TestCtx).remote.$stream<number>({
      name: 'finite stream',
      open: async function * (signal) {
        yield 1;
        void signal;
      },
      ended: () => new Error('finite stream ended'),
    });
    const iterator = stream[Symbol.asyncIterator]();
    const first = await iterator.next();
    expect(first.value.value).toBe(1);
    await expect(iterator.next()).rejects.toThrow('finite stream ended');
  });
});

describe('remote.$mount 流端点宿主 IPC 回落', () => {
  it('未登记本地实现的 stream 端点回落 openDshHostRemoteStream，逐帧消费并可取消', async () => {
    const bundle = createDshPluginContext('user:p-stream');
    const ctx = bundle.ctx as unknown as TestCtx;
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const invokes: Array<{ channel: string; args?: unknown[] }> = [];
    const ipc = {
      on: (channel: string, listener: (...args: unknown[]) => void) => {
        const set = listeners.get(channel) ?? new Set<(...args: unknown[]) => void>();
        set.add(listener);
        listeners.set(channel, set);
        return () => {
          set.delete(listener);
        };
      },
      invokeMessage: jest.fn(async (channel: string, args?: unknown[]) => {
        invokes.push({ channel, args });
        return true;
      }),
    };
    window.electron = { ipcRenderer: ipc } as unknown as typeof window.electron;
    const unmount = await ctx.remote.$mount({
      package: 'test-session',
      methods: { 'session/control': { service: 'sessionController', mode: 'stream' } },
    });
    try {
      const namespace = ctx.get('remote.session') as {
        control: (signal: AbortSignal) => AsyncIterable<unknown>;
      };
      const controller = new AbortController();
      const iterator = namespace.control(controller.signal)[Symbol.asyncIterator]();
      const pending = iterator.next();
      for (let index = 0; index < 6; index += 1) {
        await Promise.resolve();
      }
      const attachCall = invokes.find((call) => call.channel === IpcMainKey.DshRemoteStreamAttach);
      const request = attachCall?.args?.[0] as {
        streamId: string;
        namespace: string;
        method: string;
        args: unknown[];
      };
      expect(request).toMatchObject({ namespace: 'session', method: 'control', args: [] });
      for (const listener of listeners.get(IpcMainKey.DshRemoteStreamFrame) ?? []) {
        listener({
          streamId: request.streamId,
          seq: 0,
          value: { type: 'baseline', value: { projections: {} } },
        });
      }
      await expect(pending).resolves.toEqual({
        done: false,
        value: { type: 'baseline', value: { projections: {} } },
      });
      await iterator.return?.(undefined);
      expect(invokes.some((call) => call.channel === IpcMainKey.DshRemoteStreamDetach)).toBe(true);
      controller.abort();
    } finally {
      await unmount();
      window.electron = undefined;
    }
  });
});
