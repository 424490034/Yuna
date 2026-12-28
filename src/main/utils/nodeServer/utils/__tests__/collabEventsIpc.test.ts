/**
 * @jest-environment node
 */
/**
 * collabEventsIpc 用例：协作 guest 事件流 IPC 桥语义（替代渲染层 fetch 常驻 SSE 流）。
 *
 * 覆盖：attach 校验链（令牌/角色/房间匹配/房间成员）与 SSE 端点同口径、
 * 首帧补快照帧 + ack、订阅帧直推、detach 退订、窗口销毁退订、注册幂等。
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

/** 可控注册表桩（镜像 collabRegistry 消费面） */
const registryMock = {
  resolveConnection: jest.fn(),
  hasRoomMember: jest.fn(),
  pollGuest: jest.fn(),
  subscribeGuest: jest.fn(),
  ackGuest: jest.fn(),
};

jest.mock('../../../aiRuntime/ide/collab/collabRegistry', () => ({
  getCollabRegistry: () => registryMock,
}));

import { IpcMainKey } from '../../../../consts';
import { registerCollabEventsIpc } from '../collabEventsIpc';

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

/** 窗口 id 发号器 */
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
  return getHandler(IpcMainKey.CollabEventsAttach)(event, request);
}

/**
 * 触发 detach
 *
 * @param streamId 订阅 id
 * @param sender 发起窗口替身
 * @returns detach 结果
 */
async function detach(streamId: unknown, sender: FakeSender): Promise<unknown> {
  return getHandler(IpcMainKey.CollabEventsDetach)(
    { sender: sender as unknown as WebContents } as IpcMainInvokeEvent,
    streamId,
  );
}

/** guest 连接记录桩 */
function makeGuestConnection() {
  return { token: 'tok-1', roomId: 'room-1', role: 'guest', principalId: 'guest-1' };
}

/** 提取窗口收到的 payload 载荷（跳过元数据包装） */
function receivedPayloads(sender: FakeSender): Array<Record<string, unknown>> {
  return sender.frames.map((frame) => (frame as { payload?: Record<string, unknown> }).payload ?? {});
}

/**
 * 装配一次成功的 guest 订阅桩（快照一帧 + 可控订阅 sink）
 *
 * @returns 注册给 subscribeGuest 的 sink 捕获器
 */
function stubSuccessfulGuestSubscribe(): { sinks: Array<(frame: unknown) => void>; unsubs: Array<jest.Mock> } {
  const sinks: Array<(frame: unknown) => void> = [];
  const unsubs: Array<jest.Mock> = [];
  registryMock.resolveConnection.mockReturnValue({ ok: true, value: makeGuestConnection() });
  registryMock.hasRoomMember.mockReturnValue(true);
  registryMock.pollGuest.mockReturnValue({
    ok: true,
    value: { frames: [{ v: 1, t: 'state', seq: 1 }], nextCursor: 1 },
  });
  registryMock.subscribeGuest.mockImplementation((_roomId: string, _guestId: string, sink: (frame: unknown) => void) => {
    sinks.push(sink);
    const unsub = jest.fn();
    unsubs.push(unsub);
    return unsub;
  });
  return { sinks, unsubs };
}

beforeAll(() => {
  registerCollabEventsIpc();
  registerCollabEventsIpc();
});

beforeEach(() => {
  registryMock.resolveConnection.mockReset();
  registryMock.hasRoomMember.mockReset();
  registryMock.pollGuest.mockReset();
  registryMock.subscribeGuest.mockReset();
  registryMock.ackGuest.mockReset();
});

describe('collabEventsIpc 语义', () => {
  it('注册幂等：重复注册不覆盖处理器', () => {
    expect(handlers.has(IpcMainKey.CollabEventsAttach)).toBe(true);
    expect(handlers.has(IpcMainKey.CollabEventsDetach)).toBe(true);
  });

  it('attach 校验：缺 streamId/token 或窗口销毁拒绝', async () => {
    const sender = makeSender();
    await expect(attach(sender, {})).resolves.toMatchObject({ ok: false });
    await expect(attach(sender, { streamId: 's1' })).resolves.toMatchObject({ ok: false, code: 'unauthorized' });
    sender.destroyed = true;
    await expect(attach(sender, { streamId: 's1', token: 'tok' })).resolves.toMatchObject({ ok: false });
  });

  it('校验链与 SSE 端点同口径：令牌失效/host 角色/房间不匹配/不在房间均拒绝', async () => {
    const sender = makeSender();
    registryMock.resolveConnection.mockReturnValue({ ok: false, code: 'forbidden', message: '令牌无效' });
    await expect(attach(sender, { streamId: 's1', token: 'bad' })).resolves.toMatchObject({
      ok: false,
      code: 'forbidden',
    });

    registryMock.resolveConnection.mockReturnValue({
      ok: true,
      value: { token: 't', roomId: 'r', role: 'host', principalId: 'h1' },
    });
    await expect(attach(sender, { streamId: 's2', token: 't' })).resolves.toMatchObject({
      ok: false,
      code: 'forbidden',
    });

    registryMock.resolveConnection.mockReturnValue({
      ok: true,
      value: { token: 't', roomId: 'room-1', role: 'guest', principalId: 'g1' },
    });
    await expect(attach(sender, { streamId: 's3', token: 't', roomId: 'room-2' })).resolves.toMatchObject({
      ok: false,
      code: 'forbidden',
    });

    registryMock.hasRoomMember.mockReturnValue(false);
    await expect(attach(sender, { streamId: 's4', token: 't' })).resolves.toMatchObject({
      ok: false,
      code: 'forbidden',
    });
    expect(registryMock.subscribeGuest).not.toHaveBeenCalled();
  });

  it('首帧补快照帧 + ack，订阅帧直推', async () => {
    const sender = makeSender();
    const { sinks } = stubSuccessfulGuestSubscribe();
    const result = (await attach(sender, { streamId: 's-ok', token: 'tok-1' })) as { ok?: boolean };
    expect(result.ok).toBe(true);

    // info 首帧：pollGuest(forceSnapshot) 的一帧 + ack(nextCursor)
    expect(registryMock.pollGuest).toHaveBeenCalledWith('room-1', 'guest-1', 0, { forceSnapshot: true });
    expect(registryMock.ackGuest).toHaveBeenCalledWith('room-1', 'guest-1', 1);
    const payloads = receivedPayloads(sender);
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toMatchObject({ type: 'frame' });

    // info 订阅直推
    sinks[0]?.({ v: 1, t: 'state', seq: 2 });
    expect(receivedPayloads(sender)).toHaveLength(2);
    await detach('s-ok', sender);
  });

  it('快照失败返回错误（不建立订阅）', async () => {
    const sender = makeSender();
    registryMock.resolveConnection.mockReturnValue({ ok: true, value: makeGuestConnection() });
    registryMock.hasRoomMember.mockReturnValue(true);
    registryMock.pollGuest.mockReturnValue({ ok: false, code: 'session-unavailable', message: '会话不可用' });
    await expect(attach(sender, { streamId: 's-err', token: 'tok-1' })).resolves.toMatchObject({
      ok: false,
      code: 'session-unavailable',
    });
    expect(registryMock.subscribeGuest).not.toHaveBeenCalled();
  });

  it('detach 后订阅退订函数被调用（再推帧不送达）', async () => {
    const sender = makeSender();
    const { sinks, unsubs } = stubSuccessfulGuestSubscribe();
    await attach(sender, { streamId: 's-d', token: 'tok-1' });

    await detach('s-d', sender);
    expect(unsubs[0]).toHaveBeenCalled();

    const before = sender.frames.length;
    sinks[0]?.({ v: 1, t: 'state', seq: 9 });
    expect(sender.frames.length).toBe(before);
  });

  it('窗口销毁即退订', async () => {
    const sender = makeSender();
    const { unsubs } = stubSuccessfulGuestSubscribe();
    await attach(sender, { streamId: 's-x', token: 'tok-1' });

    sender.destroy();
    expect(unsubs[0]).toHaveBeenCalled();
  });

  it('detach 校验：未知 id / 缺参返回 false', async () => {
    const sender = makeSender();
    await expect(detach('nope', sender)).resolves.toBe(false);
    await expect(detach('', sender)).resolves.toBe(false);
    await expect(detach(undefined, sender)).resolves.toBe(false);
  });
});
