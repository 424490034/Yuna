/**
 * discussionEvents SSE 端点测试（仿 mcpStatusEvents 测试的 mock express）
 *
 * 覆盖简报要求的四个关键面：
 * - 写 SSE 头三件套
 * - 首帧 snapshot（无 sessionId / 会话不存在回 state null）
 * - 带 sessionId query 回该会话真实快照
 * - publish 后收到对应 data 行
 * - close 后退订（再 publish 不写）
 */

import type { Request, Response } from 'express';
import type { DiscussionEvent, DiscussionPhase, DiscussionSnapshot } from '../../../../../../../shared/ide/discussionSettings';
import { discussionEventBus } from '../discussionEventBus';
import discussionEventsHandler from '../events';

// info mock 会话核心单例：仅暴露 getSnapshot 供首帧快照查询
const getSnapshotMock = jest.fn();
jest.mock('../discussionSessionCore', () => ({
  discussionSessionCore: { getSnapshot: (...args: unknown[]) => getSnapshotMock(...args) },
}));

type Props = Parameters<typeof discussionEventsHandler>[0];

/** 构造 SSE 伪响应（记录头与写出事件块，支持 writableEnded） */
function makeMockRes(): {
  res: Response;
  written: string[];
  headers: Record<string, string>;
} {
  const written: string[] = [];
  const headers: Record<string, string> = {};
  const res = {
    set: (key: string, value: string) => {
      headers[key] = value;
    },
    flushHeaders: () => undefined,
    write: (chunk: string) => {
      written.push(chunk);
      return true;
    },
    end: () => {
      (res as unknown as { writableEnded: boolean }).writableEnded = true;
    },
    writableEnded: false,
  } as unknown as Response;
  return { res, written, headers };
}

/** 构造伪请求（登记 close 监听器；query 可选携带 sessionId） */
function makeMockReq(query: Record<string, string> = {}): { req: Request; fireClose: () => void } {
  const closeListeners: Array<() => void> = [];
  const req = {
    query,
    on: (event: string, cb: () => void) => {
      if (event === 'close') {
        closeListeners.push(cb);
      }
      return req;
    },
  } as unknown as Request;
  return { req, fireClose: () => closeListeners.forEach((cb) => cb()) };
}

/** 解析 SSE 写出内容为事件对象列表 */
function parseSseEvents(written: string[]): Array<Record<string, unknown>> {
  const events: Array<Record<string, unknown>> = [];
  for (const block of written.join('').split('\n\n')) {
    const dataLine = block.split('\n').find((l) => l.startsWith('data:'));
    if (!dataLine) {
      continue;
    }
    events.push(JSON.parse(dataLine.slice(5).trim()) as Record<string, unknown>);
  }
  return events;
}

/** 构造状态事件 */
function makeStateEvent(phase: DiscussionPhase = 'listening'): DiscussionEvent {
  return { type: 'state', phase, elapsedSec: 5 };
}

/** 构造会话快照 */
function makeSnapshot(sessionId: string): DiscussionSnapshot {
  return {
    sessionId,
    phase: 'listening',
    depth: 2,
    elapsedSec: 12,
    messages: [],
    rail: { focus: '', rootQuestion: '未锁定', you: '', understanding: '', advice: '', persisted: false },
    pending: null,
    epoch: 0,
    brief: null,
    muted: false,
    moderatorOn: false,
    interruptOn: true,
    modelLabel: 'mock-model',
  };
}

beforeEach(() => {
  discussionEventBus.resetListeners();
  getSnapshotMock.mockReset();
});

describe('discussionEventsHandler SSE 行为', () => {
  it('设置 SSE 头三件套并 flushHeaders', async () => {
    const { res, headers } = makeMockRes();
    const { req } = makeMockReq();
    await discussionEventsHandler({ requestBody: req, responseBody: res } as Props);

    expect(headers['Content-Type']).toBe('text/event-stream');
    expect(headers['Cache-Control']).toBe('no-cache');
    expect(headers['Connection']).toBe('keep-alive');
  });

  it('无 sessionId 首帧推 snapshot state null（不查会话核心）', async () => {
    const { res, written } = makeMockRes();
    const { req } = makeMockReq();
    await discussionEventsHandler({ requestBody: req, responseBody: res } as Props);

    const events = parseSseEvents(written);
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('snapshot');
    expect(events[0].state).toBeNull();
    expect(events[0].sessionId).toBe('');
    expect(getSnapshotMock).not.toHaveBeenCalled();
  });

  it('带 sessionId query 回该会话真实快照', async () => {
    const snapshot = makeSnapshot('disc-42');
    getSnapshotMock.mockReturnValue(snapshot);
    const { res, written } = makeMockRes();
    const { req } = makeMockReq({ sessionId: 'disc-42' });
    await discussionEventsHandler({ requestBody: req, responseBody: res } as Props);

    expect(getSnapshotMock).toHaveBeenCalledWith('disc-42');
    const events = parseSseEvents(written);
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('snapshot');
    expect(events[0].state).toEqual(snapshot);
    expect(events[0].sessionId).toBe('disc-42');
  });

  it('sessionId 对应会话不存在回 state null（不抛错）', async () => {
    getSnapshotMock.mockImplementation(() => {
      throw new Error('会话不存在: disc-gone');
    });
    const { res, written } = makeMockRes();
    const { req } = makeMockReq({ sessionId: 'disc-gone' });
    await discussionEventsHandler({ requestBody: req, responseBody: res } as Props);

    expect(getSnapshotMock).toHaveBeenCalledWith('disc-gone');
    const events = parseSseEvents(written);
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('snapshot');
    expect(events[0].state).toBeNull();
    expect(events[0].sessionId).toBe('disc-gone');
  });

  it('publish 后收到对应 data 行', async () => {
    const { res, written } = makeMockRes();
    const { req } = makeMockReq();
    await discussionEventsHandler({ requestBody: req, responseBody: res } as Props);

    discussionEventBus.publish(makeStateEvent('agent-speaking'));

    const events = parseSseEvents(written);
    expect(events).toHaveLength(2);
    expect(events[1].type).toBe('state');
    expect(events[1]).toMatchObject({ type: 'state', phase: 'agent-speaking', elapsedSec: 5 });
  });

  it('响应已结束时不再写入（防对已断开连接写事件）', async () => {
    const { res, written } = makeMockRes();
    const { req } = makeMockReq();
    await discussionEventsHandler({ requestBody: req, responseBody: res } as Props);
    const before = written.length;

    (res as unknown as { writableEnded: boolean }).writableEnded = true;
    discussionEventBus.publish(makeStateEvent());
    expect(written.length).toBe(before);
  });

  it('客户端 close 后退订（再 publish 不写）', async () => {
    const { res, written } = makeMockRes();
    const { req, fireClose } = makeMockReq();
    await discussionEventsHandler({ requestBody: req, responseBody: res } as Props);
    expect(discussionEventBus.listenerCount()).toBe(1);

    fireClose();

    // info 退订生效：总线监听器清空且后续 publish 不再写入
    expect(discussionEventBus.listenerCount()).toBe(0);
    const before = written.length;
    discussionEventBus.publish(makeStateEvent());
    expect(written.length).toBe(before);
  });

  it('订阅 sessionId=A 后广播 B 会话事件不推送（I2 多窗口过滤）', async () => {
    const { res, written } = makeMockRes();
    const { req } = makeMockReq({ sessionId: 'disc-a' });
    await discussionEventsHandler({ requestBody: req, responseBody: res } as Props);

    // info 外会话（disc-b）归属事件不推送给本连接
    discussionEventBus.publish({ type: 'state', phase: 'agent-speaking', elapsedSec: 1, sessionId: 'disc-b' });

    const events = parseSseEvents(written);
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('snapshot');
  });

  it('订阅 sessionId=A 后广播 A 会话事件正常推送', async () => {
    const { res, written } = makeMockRes();
    const { req } = makeMockReq({ sessionId: 'disc-a' });
    await discussionEventsHandler({ requestBody: req, responseBody: res } as Props);

    discussionEventBus.publish({ type: 'state', phase: 'agent-speaking', elapsedSec: 2, sessionId: 'disc-a' });

    const events = parseSseEvents(written);
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({ type: 'state', phase: 'agent-speaking', elapsedSec: 2 });
  });

  it('无归属事件放行（向后兼容旧广播路径）', async () => {
    const { res, written } = makeMockRes();
    const { req } = makeMockReq({ sessionId: 'disc-a' });
    await discussionEventsHandler({ requestBody: req, responseBody: res } as Props);

    discussionEventBus.publish(makeStateEvent());

    const events = parseSseEvents(written);
    expect(events).toHaveLength(2);
    expect(events[1].type).toBe('state');
  });

  it('无 sessionId 订阅不过滤：带归属事件也推送', async () => {
    const { res, written } = makeMockRes();
    const { req } = makeMockReq();
    await discussionEventsHandler({ requestBody: req, responseBody: res } as Props);

    discussionEventBus.publish({ type: 'state', phase: 'agent-speaking', elapsedSec: 3, sessionId: 'disc-x' });

    const events = parseSseEvents(written);
    expect(events).toHaveLength(2);
    expect(events[1].type).toBe('state');
  });
});
