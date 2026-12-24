/**
 * @jest-environment jsdom
 */
/**
 * dshHostRemoteStream 用例：渲染层消费 Host 服务远端流的 IPC 客户端语义。
 *
 * 覆盖 attach/detach 生命周期、逐帧消费、错误帧重建、不可用端点与无 IPC 环境、取消中止。
 */
import { IpcMainKey } from '../../../../../../../agent-chat/src/vendor/main/consts';
import { DshRemoteError } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshRemoteError';
import { openDshHostRemoteStream } from '../dshHostRemoteStream';

/** 测试用 IPC 客户端替身 */
interface FakeIpc {
  /** 监听器表（通道 → 监听函数） */
  listeners: Map<string, Set<(...args: unknown[]) => void>>;
  /** invoke 记录 */
  invokes: Array<{ channel: string; args?: unknown[] }>;
  /** 注册监听 */
  on: (channel: string, listener: (...args: unknown[]) => void) => () => void;
  /** 调用主进程处理器（行为可由用例替换） */
  invokeMessage: jest.Mock;
  /** 向监听器推送一帧 */
  emitFrame: (frame: unknown) => void;
  /** 推送给指定流的一帧 */
  emitTo: (streamId: string, frame: Record<string, unknown>) => void;
}

/** 当前 attach 请求记录 */
let attachRequests: Array<{ streamId: string; namespace: string; method: string; args: unknown[] }> = [];

/**
 * 构造 fake IPC 客户端（attach 成功后返回 true 并记录请求）
 *
 * @param modes attach 行为（默认返回 true）
 * @returns IPC 替身
 */
function installFakeIpc(modes: { attachResult?: boolean } = {}): FakeIpc {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const ipc: FakeIpc = {
    listeners,
    invokes: [],
    on: (channel, listener) => {
      const set = listeners.get(channel) ?? new Set();
      set.add(listener);
      listeners.set(channel, set);
      return () => {
        set.delete(listener);
      };
    },
    invokeMessage: jest.fn(async (channel: string, args?: unknown[]) => {
      ipc.invokes.push({ channel, args });
      if (channel === IpcMainKey.DshRemoteStreamAttach) {
        const request = (args?.[0] ?? {}) as { streamId: string; namespace: string; method: string; args: unknown[] };
        attachRequests.push(request);
        return modes.attachResult ?? true;
      }
      if (channel === IpcMainKey.DshRemoteStreamDetach) {
        return true;
      }
      return undefined;
    }),
    emitFrame: (frame) => {
      for (const listener of listeners.get(IpcMainKey.DshRemoteStreamFrame) ?? []) {
        listener(frame);
      }
    },
    emitTo: (streamId, frame) => {
      ipc.emitFrame({ streamId, ...frame });
    },
  };
  window.electron = { ipcRenderer: ipc } as unknown as typeof window.electron;
  return ipc;
}

/**
 * 等待若干微任务
 *
 * @param times 轮数
 */
async function flush(times = 6): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await Promise.resolve();
  }
}

beforeEach(() => {
  attachRequests = [];
  window.electron = undefined;
});

afterEach(() => {
  window.electron = undefined;
});

describe('openDshHostRemoteStream', () => {
  it('attach 后逐帧产出值并以 done 帧结束，结束后发送 detach 并移除监听', async () => {
    const ipc = installFakeIpc();
    const controller = new AbortController();
    const stream = openDshHostRemoteStream('cuaAccess', 'sessionApps', ['session-1'], controller.signal);
    const received: unknown[] = [];
    const consumer = (async () => {
      for await (const value of stream) {
        received.push(value);
      }
    })();
    await flush();
    expect(attachRequests).toHaveLength(1);
    const streamId = attachRequests[0].streamId;
    expect(attachRequests[0]).toMatchObject({
      namespace: 'cuaAccess',
      method: 'sessionApps',
      args: ['session-1'],
    });
    ipc.emitTo('other-stream', { value: 'ignored' });
    ipc.emitTo(streamId, { value: { sequence: 0 } });
    ipc.emitTo(streamId, { value: { sequence: 1 } });
    ipc.emitTo(streamId, { done: true });
    await consumer;

    expect(received).toEqual([{ sequence: 0 }, { sequence: 1 }]);
    expect(ipc.listeners.get(IpcMainKey.DshRemoteStreamFrame)?.size ?? 0).toBe(0);
    await flush();
    const detachChannels = ipc.invokes.map((call) => call.channel);
    expect(detachChannels).toContain(IpcMainKey.DshRemoteStreamDetach);
    expect(ipc.invokes.find((call) => call.channel === IpcMainKey.DshRemoteStreamDetach)?.args).toEqual([streamId]);
  });

  it('错误终局帧重建为 DshRemoteError 抛出', async () => {
    const ipc = installFakeIpc();
    const controller = new AbortController();
    const iterator = openDshHostRemoteStream('cuaAccess', 'sessionApps', [], controller.signal)[Symbol.asyncIterator]();
    const pending = iterator.next();
    await flush();
    const streamId = attachRequests[0].streamId;
    ipc.emitTo(streamId, {
      done: true,
      error: { code: 'cua/unavailable', message: 'capture unavailable' },
    });
    const error = await pending.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(DshRemoteError);
    expect((error as DshRemoteError).code).toBe('cua/unavailable');
    expect((error as DshRemoteError).message).toBe('capture unavailable');
  });

  it('attach 被拒绝时抛出 gateway/not-found 且不发送 detach', async () => {
    const ipc = installFakeIpc({ attachResult: false });
    const controller = new AbortController();
    const iterator = openDshHostRemoteStream('missing', 'run', [], controller.signal)[Symbol.asyncIterator]();
    const error = await iterator.next().catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(DshRemoteError);
    expect((error as DshRemoteError).code).toBe('gateway/not-found');
    expect(ipc.invokes.map((call) => call.channel)).toEqual([IpcMainKey.DshRemoteStreamAttach]);
    expect(ipc.listeners.get(IpcMainKey.DshRemoteStreamFrame)?.size ?? 0).toBe(0);
  });

  it('无 Electron IPC 时抛出 gateway/unavailable', async () => {
    const controller = new AbortController();
    const iterator = openDshHostRemoteStream('cuaAccess', 'sessionApps', [], controller.signal)[Symbol.asyncIterator]();
    const error = await iterator.next().catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(DshRemoteError);
    expect((error as DshRemoteError).code).toBe('gateway/unavailable');
  });

  it('取消 signal 中止消费并发送 detach，后续帧被忽略', async () => {
    const ipc = installFakeIpc();
    const controller = new AbortController();
    const received: unknown[] = [];
    const consumer = (async () => {
      for await (const value of openDshHostRemoteStream('appCast', 'events', [], controller.signal)) {
        received.push(value);
      }
    })();
    await flush();
    const streamId = attachRequests[0].streamId;
    ipc.emitTo(streamId, { value: 'first' });
    await flush();
    controller.abort();
    await consumer;
    ipc.emitTo(streamId, { value: 'late' });
    await flush();

    expect(received).toEqual(['first']);
    expect(ipc.listeners.get(IpcMainKey.DshRemoteStreamFrame)?.size ?? 0).toBe(0);
    expect(ipc.invokes.some((call) => call.channel === IpcMainKey.DshRemoteStreamDetach)).toBe(true);
  });

  it('进入前已取消的 signal 直接结束且不 attach', async () => {
    const ipc = installFakeIpc();
    const controller = new AbortController();
    controller.abort();
    const received: unknown[] = [];
    for await (const value of openDshHostRemoteStream('cuaAccess', 'sessionApps', [], controller.signal)) {
      received.push(value);
    }
    expect(received).toEqual([]);
    expect(ipc.invokes).toEqual([]);
    expect(ipc.listeners.get(IpcMainKey.DshRemoteStreamFrame)?.size ?? 0).toBe(0);
  });
});
