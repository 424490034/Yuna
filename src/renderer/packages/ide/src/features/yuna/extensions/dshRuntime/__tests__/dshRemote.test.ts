/**
 * @jest-environment jsdom
 */
/**
 * dshRemote 用例：remote.$mount 命名空间注册、pluginEvents/follow 基线流、
 * remote.$stream 单代帧包裹与取消。
 */
import { createDshPluginContext } from '../dshContextShim';
import {
  evaluateDshModuleGraph,
  installDshModuleLoader,
  resetDshModulesForTest,
} from '../dshModuleRegistry';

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
