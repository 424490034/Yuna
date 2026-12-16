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

/**
 * 构造窗口替身
 *
 * @returns 窗口替身
 */
function makeSender(): FakeSender {
  const sender: FakeSender = {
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
 * @returns detach 结果
 */
async function detach(streamId: unknown): Promise<unknown> {
  return getHandler(IpcMainKey.DshRemoteStreamDetach)({} as IpcMainInvokeEvent, streamId);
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
    expect(await detach('cua-abort')).toBe(true);
    release?.();
    await flush();
    expect(await detach('cua-abort')).toBe(false);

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
    expect(await detach('')).toBe(false);
    expect(await detach(undefined)).toBe(false);
  });
});
