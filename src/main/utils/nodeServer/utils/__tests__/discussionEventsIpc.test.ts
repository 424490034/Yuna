/**
 * @jest-environment node
 */
/**
 * discussionEventsIpc 用例：语音讨论事件流 IPC 桥语义（替代渲染层常驻 SSE）。
 *
 * 覆盖：attach 校验、首帧快照（带/不带 sessionId、会话不存在回 null）、
 * 逐事件推送、归属过滤（同 SSE 端点口径）、detach 退订、窗口销毁退订、
 * 同 id 重复 attach 替换旧订阅，以及注册幂等。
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

/** 可控的事件总线监听器集合（镜像 discussionEventBus 内部状态供断言） */
const busListeners = new Set<(evt: unknown) => void>();

jest.mock('../../server/ai/discussion/discussionEventBus', () => ({
  discussionEventBus: {
    subscribe: (listener: (evt: unknown) => void) => {
      busListeners.add(listener);
      return () => {
        busListeners.delete(listener);
      };
    },
    publish: (evt: unknown) => {
      for (const listener of [...busListeners]) {
        listener(evt);
      }
    },
  },
}));

/** 可控的会话核心快照桩 */
const getSnapshotMock = jest.fn();

jest.mock('../../server/ai/discussion/discussionSessionCore', () => ({
  discussionSessionCore: { getSnapshot: (...args: unknown[]) => getSnapshotMock(...args) },
}));

import { IpcMainKey } from '../../../../consts';
import { registerDiscussionEventsIpc } from '../discussionEventsIpc';
import { discussionEventBus } from '../../server/ai/discussion/discussionEventBus';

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
  return getHandler(IpcMainKey.DiscussionEventsAttach)(event, request);
}

/**
 * 触发 detach
 *
 * @param streamId 订阅 id
 * @param sender 发起窗口替身
 * @returns detach 结果
 */
async function detach(streamId: unknown, sender: FakeSender): Promise<unknown> {
  return getHandler(IpcMainKey.DiscussionEventsDetach)(
    { sender: sender as unknown as WebContents } as IpcMainInvokeEvent,
    streamId,
  );
}

/** 提取窗口收到的 event 帧（跳过元数据包装） */
function receivedEvents(sender: FakeSender): Array<Record<string, unknown>> {
  return sender.frames.map((frame) => (frame as { event?: Record<string, unknown> }).event ?? {});
}

beforeAll(() => {
  registerDiscussionEventsIpc();
  registerDiscussionEventsIpc();
});

beforeEach(() => {
  busListeners.clear();
  getSnapshotMock.mockReset();
});

describe('discussionEventsIpc 语义', () => {
  it('注册幂等：重复注册不覆盖处理器', () => {
    expect(handlers.has(IpcMainKey.DiscussionEventsAttach)).toBe(true);
    expect(handlers.has(IpcMainKey.DiscussionEventsDetach)).toBe(true);
  });

  it('attach 校验：缺 streamId 或窗口销毁拒绝', async () => {
    const sender = makeSender();
    await expect(attach(sender, {})).resolves.toBe(false);
    await expect(attach(sender, { streamId: '' })).resolves.toBe(false);
    sender.destroyed = true;
    await expect(attach(sender, { streamId: 's1' })).resolves.toBe(false);
  });

  it('无 sessionId 首帧推 snapshot state null（不查会话核心）', async () => {
    const sender = makeSender();
    await expect(attach(sender, { streamId: 's-null' })).resolves.toBe(true);

    const events = receivedEvents(sender);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'snapshot', state: null, sessionId: '' });
    expect(getSnapshotMock).not.toHaveBeenCalled();
    // info detach 清理后总线无残留监听器
    await detach('s-null', sender);
    expect(busListeners.size).toBe(0);
  });

  it('带 sessionId 回该会话真实快照；会话不存在回 state null（不抛错）', async () => {
    const snapshot = { sessionId: 'disc-42' };
    getSnapshotMock.mockReturnValue(snapshot);
    const sender = makeSender();
    await attach(sender, { streamId: 's-hit', sessionId: 'disc-42' });
    expect(getSnapshotMock).toHaveBeenCalledWith('disc-42');
    expect(receivedEvents(sender)[0]).toMatchObject({ type: 'snapshot', state: snapshot, sessionId: 'disc-42' });

    getSnapshotMock.mockImplementation(() => {
      throw new Error('会话不存在: disc-gone');
    });
    const sender2 = makeSender();
    await attach(sender2, { streamId: 's-gone', sessionId: 'disc-gone' });
    expect(receivedEvents(sender2)[0]).toMatchObject({ type: 'snapshot', state: null, sessionId: 'disc-gone' });
    await detach('s-gone', sender2);
  });

  it('publish 后逐事件推送；归属过滤与 SSE 端点同口径', async () => {
    const sender = makeSender();
    await attach(sender, { streamId: 's-a', sessionId: 'disc-a' });

    // info 本会话事件推送、外会话事件丢弃、无归属事件放行
    discussionEventBus.publish({ type: 'state', phase: 'listening', elapsedSec: 1, sessionId: 'disc-a' });
    discussionEventBus.publish({ type: 'state', phase: 'listening', elapsedSec: 2, sessionId: 'disc-b' });
    discussionEventBus.publish({ type: 'state', phase: 'listening', elapsedSec: 3 });

    const events = receivedEvents(sender).slice(1);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ type: 'state', elapsedSec: 1 });
    expect(events[1]).toMatchObject({ type: 'state', elapsedSec: 3 });
  });

  it('detach 后再 publish 不推送（退订生效）', async () => {
    const sender = makeSender();
    await attach(sender, { streamId: 's-d', sessionId: 'disc-d' });
    await detach('s-d', sender);
    const before = sender.frames.length;

    discussionEventBus.publish({ type: 'state', phase: 'listening', elapsedSec: 9, sessionId: 'disc-d' });
    expect(sender.frames.length).toBe(before);
  });

  it('窗口销毁即退订（再 publish 不推送且总线无残留监听）', async () => {
    const sender = makeSender();
    await attach(sender, { streamId: 's-x', sessionId: 'disc-x' });
    expect(busListeners.size).toBe(1);

    sender.destroy();
    expect(busListeners.size).toBe(0);
    const before = sender.frames.length;
    discussionEventBus.publish({ type: 'state', phase: 'listening', elapsedSec: 1, sessionId: 'disc-x' });
    expect(sender.frames.length).toBe(before);
  });

  it('同 id 重复 attach：旧订阅被替换（旧订阅不再收帧，新订阅收帧）', async () => {
    const sender = makeSender();
    await attach(sender, { streamId: 's-r', sessionId: 'disc-r' });
    // info 同窗口同 id 再次 attach（会话切换语义）
    await attach(sender, { streamId: 's-r', sessionId: 'disc-r2' });
    expect(busListeners.size).toBe(1);

    discussionEventBus.publish({ type: 'state', phase: 'listening', elapsedSec: 5, sessionId: 'disc-r' });
    discussionEventBus.publish({ type: 'state', phase: 'listening', elapsedSec: 6, sessionId: 'disc-r2' });

    const events = receivedEvents(sender).slice(2);
    // info 旧会话事件已被归属过滤，仅新会话事件到达
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ elapsedSec: 6 });
    await detach('s-r', sender);
  });

  it('detach 校验：未知 id / 缺参返回 false', async () => {
    const sender = makeSender();
    await expect(detach('nope', sender)).resolves.toBe(false);
    await expect(detach('', sender)).resolves.toBe(false);
    await expect(detach(undefined, sender)).resolves.toBe(false);
  });
});
