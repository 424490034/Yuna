/**
 * @jest-environment node
 */
/**
 * dshRemoteStreamIpc 用例：Host 服务流式 remote 端点的 IPC 桥语义。
 *
 * 覆盖 attach 校验、逐帧推送、终局帧、错误帧、取消/窗口销毁中止，以及 detach 幂等。
 */
import type { IpcMainInvokeEvent, WebContents } from 'electron';

/** 捕获的 ipcMain.handle 处理器表 */
const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();

jest.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => {
      handlers.set(channel, handler);
    },
  },
}));

/** 可控的 root ctx 桩 */
const mockRootCtx: { current: { get: (name: string) => unknown } | undefined } = { current: undefined };

jest.mock('../cordisRuntime', () => ({
  getRootCtx: () => mockRootCtx.current,
}));

import { IpcMainKey } from '../../../../../../consts';
import { registerDshRemoteStreamIpc } from '../dshRemoteStreamIpc';

/** 测试窗口替身 */
interface FakeSender {
  /** 窗口 id（WebContents.id 语义） */
  id: number;
  /** 是否已销毁 */
  destroyed: boolean;
  /** 发出的帧 */
  frames: unknown[];
  /** 销毁监听器 */
  destroyedListeners: Array<() => void>;
  /** 发送帧 */
  send: jest.Mock;
  /** 是否已销毁 */
  isDestroyed: () => boolean;
  /** 监听销毁 */
  once: jest.Mock;
  /** 触发销毁 */
  destroy: () => void;
}

/** 窗口 id 发号器（保证用例内多窗口替身互不撞号） */
let nextSenderId = 1;

/**
 * 构造窗口替身
 *
 * @param id 窗口 id（缺省递增分配）
 * @returns 窗口替身
 */
function makeSender(id = (nextSenderId += 1)): FakeSender {
  const sender: FakeSender = {
    id,
    destroyed: false,
    frames: [],
    destroyedListeners: [],
    send: jest.fn((_channel: string, payload: unknown) => {
      sender.frames.push(payload);
    }),
    isDestroyed: () => sender.destroyed,
    once: jest.fn((_event: string, listener: () => void) => {
      sender.destroyedListeners.push(listener);
    }),
    destroy: () => {
      sender.destroyed = true;
      for (const listener of sender.destroyedListeners) {
        listener();
      }
    },
  };
  return sender;
}

/**
 * 取指定通道处理器
 *
 * @param channel 通道名
 * @returns 处理器
 */
function getHandler(channel: string): (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown {
  const handler = handlers.get(channel);
  if (!handler) {
    throw new Error(`missing handler: ${channel}`);
  }
  return handler;
}

/**
 * 以渲染层请求形状触发 attach
 *
 * @param sender 窗口替身
 * @param request attach 请求
 * @returns attach 结果
 */
async function attach(sender: FakeSender | undefined, request: Record<string, unknown>): Promise<unknown> {
  const event = { sender: sender as unknown as WebContents } as IpcMainInvokeEvent;
  return getHandler(IpcMainKey.DshRemoteStreamAttach)(event, request);
}

/**
 * 触发 detach
 *
 * @param streamId 流 id
 * @param sender 发起窗口替身
 * @returns detach 结果
 */
async function detach(streamId: unknown, sender: FakeSender): Promise<unknown> {
  return getHandler(IpcMainKey.DshRemoteStreamDetach)(
    { sender: sender as unknown as WebContents } as IpcMainInvokeEvent,
    streamId,
  );
}

/**
 * 等待异步生成器推进完成
 *
 * @param times 微任务轮数
 */
async function flush(times = 6): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await Promise.resolve();
  }
}

beforeAll(() => {
  registerDshRemoteStreamIpc();
  registerDshRemoteStreamIpc();
});

beforeEach(() => {
  mockRootCtx.current = undefined;
});

describe('dshRemoteStreamIpc', () => {
  it('重复注册只挂一次处理器', () => {
    expect(handlers.size).toBe(2);
  });

  it('请求非法或运行时未启动时拒绝 attach', async () => {
    const sender = makeSender();
    expect(await attach(sender, { streamId: '', namespace: 'cuaAccess', method: 'sessionApps' })).toBe(false);
    expect(await attach(sender, { streamId: 's1', namespace: '', method: 'sessionApps' })).toBe(false);
    expect(await attach(sender, { streamId: 's1', namespace: 'cuaAccess', method: '' })).toBe(false);
    mockRootCtx.current = { get: () => undefined };
    expect(await attach(sender, { streamId: 's1', namespace: 'cuaAccess', method: 'sessionApps' })).toBe(false);
    expect(await attach(undefined, { streamId: 's1', namespace: 'cuaAccess', method: 'sessionApps' })).toBe(false);
    expect(await attach(sender, { streamId: 's1', namespace: 'missing', method: 'run' })).toBe(false);
    expect(sender.frames).toEqual([]);
  });

  it('逐帧推送生成器值并以 done 帧收尾，参数与取消信号透传', async () => {
    const sender = makeSender();
    const receivedArgs: unknown[] = [];
    let observedSignal: AbortSignal | undefined;
    const service = {
      async *sessionApps(...args: unknown[]): AsyncGenerator<unknown> {
        receivedArgs.push(...args.slice(0, -1));
        observedSignal = args[args.length - 1] as AbortSignal;
        yield { sequence: 0, apps: ['a'] };
        yield { sequence: 1, apps: ['a', 'b'] };
      },
    };
    mockRootCtx.current = { get: (name) => (name === 'cuaAccess' ? service : undefined) };

    const attached = await attach(sender, {
      streamId: 'cua-1',
      namespace: 'cuaAccess',
      method: 'sessionApps',
      args: ['session-1'],
    });
    expect(attached).toBe(true);
    await flush();

    expect(receivedArgs).toEqual(['session-1']);
    expect(observedSignal).toBeInstanceOf(AbortSignal);
    expect(sender.frames).toEqual([
      { streamId: 'cua-1', seq: 0, value: { sequence: 0, apps: ['a'] } },
      { streamId: 'cua-1', seq: 1, value: { sequence: 1, apps: ['a', 'b'] } },
      { streamId: 'cua-1', done: true },
    ]);
  });

  it('服务抛错时推送带错误码的终局帧', async () => {
    const sender = makeSender();
    const service = {
      async *sessionApps(): AsyncGenerator<unknown> {
        yield await Promise.reject<unknown>(
          Object.assign(new Error('app list failed'), { code: 'cua/list-failed' }),
        );
      },
    };
    mockRootCtx.current = { get: () => service };

    expect(await attach(sender, { streamId: 'cua-err', namespace: 'cuaAccess', method: 'sessionApps' })).toBe(true);
    await flush();

    expect(sender.frames).toEqual([
      {
        streamId: 'cua-err',
        done: true,
        error: { code: 'cua/list-failed', message: 'app list failed' },
      },
    ]);
  });

  it('官方 Typert 描述符按 service 解析异构命名空间并追加取消信号', async () => {
    const sender = makeSender();
    let observedSignal: AbortSignal | undefined;
    const sessionController = {
      async *control(signal: AbortSignal): AsyncGenerator<unknown> {
        observedSignal = signal;
        yield { type: 'baseline', value: { projections: {} } };
      },
    };
    const descriptors = new Map<string, unknown>([
      [
        'session/control',
        {
          service: 'sessionController',
          method: 'control',
          mode: 'stream',
          cancellation: { parameter: 'signal' },
        },
      ],
    ]);
    mockRootCtx.current = {
      get: (name) =>
        name === 'typert'
          ? { local: { get: (endpoint: string) => descriptors.get(endpoint) } }
          : name === 'sessionController'
            ? sessionController
            : undefined,
    };

    const attached = await attach(sender, {
      streamId: 'session-control-1',
      namespace: 'session',
      method: 'control',
      args: [],
    });
    expect(attached).toBe(true);
    await flush();

    expect(observedSignal).toBeInstanceOf(AbortSignal);
    expect(sender.frames).toEqual([
      {
        streamId: 'session-control-1',
        seq: 0,
        value: { type: 'baseline', value: { projections: {} } },
      },
      { streamId: 'session-control-1', done: true },
    ]);
  });

  it('detach 中止生成器并停止推送，重复 detach 返回 false', async () => {
    const sender = makeSender();
    let aborted = false;
    let release: (() => void) | undefined;
    const service = {
      async *sessionApps(_sessionId: string, signal: AbortSignal): AsyncGenerator<unknown> {
        yield { sequence: 0 };
        await new Promise<void>((resolve) => {
          release = resolve;
          signal.addEventListener('abort', () => {
            aborted = true;
            resolve();
          });
        });
        yield { sequence: 1 };
      },
    };
    mockRootCtx.current = { get: () => service };

    expect(
      await attach(sender, {
        streamId: 'cua-abort',
        namespace: 'cuaAccess',
        method: 'sessionApps',
        args: ['s'],
      }),
    ).toBe(true);
    await flush(2);
    expect(await detach('cua-abort', sender)).toBe(true);
    release?.();
    await flush();
    expect(await detach('cua-abort', sender)).toBe(false);

    expect(aborted).toBe(true);
    expect(sender.frames).toEqual([{ streamId: 'cua-abort', seq: 0, value: { sequence: 0 } }]);
  });

  it('窗口销毁时中止流且不再发送帧，detach 参数非法返回 false', async () => {
    const sender = makeSender();
    let aborted = false;
    const service = {
      async *events(signal: AbortSignal): AsyncGenerator<unknown> {
        await new Promise<void>((resolve) => {
          if (signal.aborted) {
            resolve();
            return;
          }
          signal.addEventListener('abort', () => {
            aborted = true;
            resolve();
          });
        });
        yield 'late-frame';
      },
    };
    mockRootCtx.current = { get: () => service };

    expect(await attach(sender, { streamId: 'cua-destroy', namespace: 'appCast', method: 'events' })).toBe(true);
    sender.destroy();
    await flush();
    expect(aborted).toBe(true);
    expect(sender.frames).toEqual([]);
    expect(await detach('', sender)).toBe(false);
    expect(await detach(undefined, sender)).toBe(false);
  });

  it('不同窗口使用相同 streamId 时互不覆盖，detach 只中止本窗口的流', async () => {
    const senderA = makeSender();
    const senderB = makeSender();
    let abortedA = false;
    let abortedB = false;
    const service = {
      async *sessionApps(tag: string, signal: AbortSignal): AsyncGenerator<unknown> {
        yield { tag };
        await new Promise<void>((resolve) => {
          signal.addEventListener('abort', () => {
            if (tag === 'A') abortedA = true;
            else abortedB = true;
            resolve();
          }, { once: true });
        });
        yield { tag, late: true };
      },
    };
    mockRootCtx.current = { get: (name) => (name === 'cuaAccess' ? service : undefined) };

    expect(
      await attach(senderA, {
        streamId: 'same#1',
        namespace: 'cuaAccess',
        method: 'sessionApps',
        args: ['A'],
      }),
    ).toBe(true);
    expect(
      await attach(senderB, {
        streamId: 'same#1',
        namespace: 'cuaAccess',
        method: 'sessionApps',
        args: ['B'],
      }),
    ).toBe(true);
    await flush();
    expect(senderA.frames[0]).toEqual({ streamId: 'same#1', seq: 0, value: { tag: 'A' } });
    expect(senderB.frames[0]).toEqual({ streamId: 'same#1', seq: 0, value: { tag: 'B' } });

    expect(await detach('same#1', senderA)).toBe(true);
    await flush();
    expect(abortedA).toBe(true);
    expect(abortedB).toBe(false);
    expect(senderA.frames).toHaveLength(1);
    expect(senderB.frames).toHaveLength(1);

    expect(await detach('same#1', senderB)).toBe(true);
    await flush();
    expect(abortedB).toBe(true);
    expect(senderB.frames).toHaveLength(1);
  });

  it('帧转发事件流多窗口共享上游且后加入窗口收到当前快照', async () => {
    const senderA = makeSender();
    const senderB = makeSender();
    let upstreamCalls = 0;
    let upstreamAborted = false;
    type Subscription = {
      ended: boolean;
      queue: unknown[];
      wake?: () => void;
    };
    let active: Subscription | undefined;
    const service = {
      async *events(signal: AbortSignal): AsyncGenerator<unknown> {
        upstreamCalls += 1;
        if (active) {
          active.ended = true;
          active.wake?.();
        }
        const current: Subscription = {
          ended: false,
          queue: [{ kind: 'snapshot', channels: [] }],
        };
        active = current;
        const abort = (): void => {
          upstreamAborted = true;
          current.wake?.();
        };
        signal.addEventListener('abort', abort, { once: true });
        try {
          while (!signal.aborted && !current.ended) {
            const next = current.queue.shift();
            if (next !== undefined) {
              yield next;
              continue;
            }
            await new Promise<void>((resolve) => {
              current.wake = resolve;
            });
            current.wake = undefined;
          }
        } finally {
          signal.removeEventListener('abort', abort);
        }
      },
    };
    const pushEvent = (event: unknown): void => {
      active?.queue.push(event);
      active?.wake?.();
    };
    mockRootCtx.current = {
      get: (name) => (name === 'frameForwarding' ? service : undefined),
    };

    expect(
      await attach(senderA, {
        streamId: 'ff-a',
        namespace: 'frameForwarding',
        method: 'events',
        args: [],
      }),
    ).toBe(true);
    await flush(12);
    expect(upstreamCalls).toBe(1);
    expect(senderA.frames).toEqual([
      {
        streamId: 'ff-a',
        seq: 0,
        value: { kind: 'snapshot', channels: [] },
      },
    ]);

    const stateOne = {
      kind: 'state',
      rx: 'rx-1',
      sequence: 1,
      channel: { state: 'connected' },
    };
    pushEvent(stateOne);
    await flush(12);
    expect(senderA.frames).toHaveLength(2);

    expect(
      await attach(senderB, {
        streamId: 'ff-b',
        namespace: 'frameForwarding',
        method: 'events',
        args: [],
      }),
    ).toBe(true);
    await flush(12);
    // 后加入窗口先收到当前通道快照；先前窗口不应收到 done 或被替换结束。
    expect(upstreamCalls).toBe(1);
    expect(senderB.frames[0]).toEqual({
      streamId: 'ff-b',
      seq: 0,
      value: { kind: 'snapshot', channels: [stateOne.channel] },
    });
    expect(senderA.frames.some((frame) => (frame as { done?: unknown }).done === true)).toBe(false);

    const stateTwo = {
      kind: 'state',
      rx: 'rx-1',
      sequence: 2,
      channel: { state: 'connected', active: true },
    };
    pushEvent(stateTwo);
    await flush(12);
    expect(senderA.frames.at(-1)).toEqual({
      streamId: 'ff-a',
      seq: 2,
      value: stateTwo,
    });
    expect(senderB.frames.at(-1)).toEqual({
      streamId: 'ff-b',
      seq: 1,
      value: stateTwo,
    });

    expect(await detach('ff-a', senderA)).toBe(true);
    await flush();
    expect(upstreamAborted).toBe(false);
    pushEvent({ ...stateTwo, sequence: 3 });
    await flush(12);
    expect(senderA.frames).toHaveLength(3);
    expect(senderB.frames).toHaveLength(3);

    expect(await detach('ff-b', senderB)).toBe(true);
    await flush(12);
    expect(upstreamAborted).toBe(true);
  });
});
