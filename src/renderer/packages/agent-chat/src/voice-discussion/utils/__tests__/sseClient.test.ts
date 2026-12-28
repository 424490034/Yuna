/**
 * 语音讨论事件订阅客户端（IPC 传输）用例。
 *
 * 覆盖：connect 幂等、attach 帧监听注册、首帧快照/增量事件分发、
 * 会话切换退订重建、终局帧退避重连、disconnect 清理、非 Electron 环境静默。
 */
import { createDiscussionSseClient } from '../sseClient';
import { IpcMainKey } from '../../../vendor/main/consts';

/** ipc.on 注册的帧监听器（按通道） */
let frameListeners: Array<(...args: unknown[]) => void> = [];

/** ipcRenderer 替身 */
const ipcMock = {
  /** 注册推送监听 */
  on: jest.fn((_channel: string, listener: (...args: unknown[]) => void) => {
    frameListeners.push(listener);
    return () => undefined;
  }),
  /** 调用主进程处理器（通道 + 参数数组；jest.fn 保留调用记录供断言） */
  invokeMessage: jest.fn((_channel: string, _args?: unknown[]) => Promise.resolve(true)),
  /** 取消推送监听 */
  off: jest.fn(),
};

/**
 * 从 invokeMessage 调用记录提取指定通道的载荷（未定型 mock.calls 的宽松读取）
 *
 * @param channel 目标通道
 * @returns 该通道首次调用的载荷对象；无调用时 null
 */
function firstInvokePayload(channel: string): Record<string, unknown> | null {
  const call = ipcMock.invokeMessage.mock.calls.find(
    (entry) => entry[0] === channel,
  );
  const args = (call?.[1] ?? null) as Array<Record<string, unknown>> | null;
  return args?.[0] ?? null;
}

/** 将 IPC 替身注入 window（jsdom 环境） */
function installIpc(): void {
  (window as unknown as { electron?: unknown }).electron = { ipcRenderer: ipcMock };
}

/** 移除 window 注入 */
function uninstallIpc(): void {
  delete (window as unknown as { electron?: unknown }).electron;
}

/** 触发主进程推送一帧 */
function pushFrame(frame: unknown): void {
  for (const listener of frameListeners) {
    listener(frame);
  }
}

/** 等待微任务轮转 */
async function flush(times = 4): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await Promise.resolve();
  }
}

beforeEach(() => {
  frameListeners = [];
  ipcMock.on.mockClear();
  ipcMock.invokeMessage.mockClear();
  ipcMock.invokeMessage.mockResolvedValue(true);
  ipcMock.off.mockClear();
  jest.useFakeTimers();
});

afterEach(() => {
  uninstallIpc();
  jest.useRealTimers();
});

describe('createDiscussionSseClient IPC 传输', () => {
  it('connect 注册帧监听并 attach（带 sessionId）', async () => {
    installIpc();
    const client = createDiscussionSseClient({ onEvent: jest.fn() });
    client.connect('disc-1');
    await flush();

    expect(ipcMock.on).toHaveBeenCalledWith(IpcMainKey.DiscussionEventsFrame, expect.any(Function));
    expect(ipcMock.invokeMessage).toHaveBeenCalledWith(IpcMainKey.DiscussionEventsAttach, [
      { streamId: expect.any(String), sessionId: 'disc-1' },
    ]);
  });

  it('connect 幂等：同会话重复 connect 不重复 attach', async () => {
    installIpc();
    const client = createDiscussionSseClient({ onEvent: jest.fn() });
    client.connect('disc-1');
    await flush();
    client.connect('disc-1');
    await flush();

    expect(ipcMock.invokeMessage).toHaveBeenCalledTimes(1);
  });

  it('首帧快照与增量事件经 isDiscussionEvent 守卫分发', async () => {
    installIpc();
    const onEvent = jest.fn();
    const client = createDiscussionSseClient({ onEvent });
    client.connect('disc-1');
    await flush();

    const attachPayload = firstInvokePayload(IpcMainKey.DiscussionEventsAttach);
    const streamId = String(attachPayload?.streamId ?? '');
    pushFrame({ streamId, event: { type: 'snapshot', state: null, sessionId: '' } });
    pushFrame({ streamId, event: { type: 'state', phase: 'listening', elapsedSec: 3 } });
    // info 非法事件（未知 type）丢弃
    pushFrame({ streamId, event: { type: 'alien-event' } });
    // info 其他订阅的帧丢弃
    pushFrame({ streamId: 'other', event: { type: 'state', phase: 'listening', elapsedSec: 9 } });

    expect(onEvent).toHaveBeenCalledTimes(2);
    expect(onEvent).toHaveBeenNthCalledWith(1, { type: 'snapshot', state: null, sessionId: '' });
    expect(onEvent).toHaveBeenNthCalledWith(2, { type: 'state', phase: 'listening', elapsedSec: 3 });
  });

  it('连接成功后 onStatus(true)；会话切换退订旧订阅并重建', async () => {
    installIpc();
    const onStatus = jest.fn();
    const client = createDiscussionSseClient({ onEvent: jest.fn(), onStatus });
    client.connect('disc-1');
    await flush();
    expect(onStatus).toHaveBeenLastCalledWith(true);

    client.connect('disc-2');
    await flush();
    // info 旧订阅 detach + 新订阅 attach
    expect(ipcMock.invokeMessage).toHaveBeenCalledWith(IpcMainKey.DiscussionEventsDetach, [expect.any(String)]);
    expect(ipcMock.invokeMessage).toHaveBeenCalledWith(IpcMainKey.DiscussionEventsAttach, [
      { streamId: expect.any(String), sessionId: 'disc-2' },
    ]);
    client.disconnect();
  });

  it('attach 失败时按退避重连（1s 首延迟）', async () => {
    installIpc();
    ipcMock.invokeMessage.mockRejectedValueOnce(new Error('attach failed'));
    const client = createDiscussionSseClient({ onEvent: jest.fn() });
    client.connect('disc-1');
    await flush();

    /** 统计 attach 通道调用次数（detach 清理调用不计入） */
    const attachCalls = (): number =>
      ipcMock.invokeMessage.mock.calls.filter((entry) => entry[0] === IpcMainKey.DiscussionEventsAttach).length;

    // info 第一次失败即调度重连；快进 1s 触发重连（第二次成功）
    jest.advanceTimersByTime(1000);
    await flush();
    expect(attachCalls()).toBe(2);
    client.disconnect();
  });

  it('终局帧（done:true）触发重连调度', async () => {
    installIpc();
    const client = createDiscussionSseClient({ onEvent: jest.fn() });
    client.connect('disc-1');
    await flush();

    /** 统计 attach 通道调用次数（detach 清理调用不计入） */
    const attachCalls = (): number =>
      ipcMock.invokeMessage.mock.calls.filter((entry) => entry[0] === IpcMainKey.DiscussionEventsAttach).length;

    const streamId = String(firstInvokePayload(IpcMainKey.DiscussionEventsAttach)?.streamId ?? '');
    pushFrame({ streamId, done: true, error: { code: 'x', message: 'boom' } });
    await flush();
    jest.advanceTimersByTime(1000);
    await flush();

    expect(attachCalls()).toBe(2);
    client.disconnect();
  });

  it('disconnect 清理订阅并停止重连', async () => {
    installIpc();
    const client = createDiscussionSseClient({ onEvent: jest.fn() });
    client.connect('disc-1');
    await flush();

    client.disconnect();
    expect(ipcMock.invokeMessage).toHaveBeenCalledWith(IpcMainKey.DiscussionEventsDetach, [expect.any(String)]);
    expect(client.isConnected()).toBe(false);

    const callsBefore = ipcMock.invokeMessage.mock.calls.length;
    jest.advanceTimersByTime(20000);
    await flush();
    expect(ipcMock.invokeMessage.mock.calls.length).toBe(callsBefore);
  });

  it('非 Electron 环境：connect 静默（无 attach、不崩）', async () => {
    uninstallIpc();
    const client = createDiscussionSseClient({ onEvent: jest.fn() });
    expect(() => client.connect('disc-1')).not.toThrow();
    await flush();
    expect(ipcMock.on).not.toHaveBeenCalled();
    expect(client.isConnected()).toBe(false);
  });
});
