/**
 * discussionEvents SSE 端点测试（仿 mcpStatusEvents 测试的 mock express）
 *
 * 覆盖简报要求的四个关键面：
 * - 写 SSE 头三件套
 * - 首帧 snapshot（骨架期 state 为 null）
 * - publish 后收到对应 data 行
 * - close 后退订（再 publish 不写）
 */

import type { Request, Response } from 'express';
import type { DiscussionEvent, DiscussionPhase } from '../../../../../../../shared/ide/discussionSettings';
import { discussionEventBus } from '../discussionEventBus';
import discussionEventsHandler from '../events';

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

/** 构造伪请求（仅登记 close 监听器） */
function makeMockReq(): { req: Request; fireClose: () => void } {
  const closeListeners: Array<() => void> = [];
  const req = {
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

beforeEach(() => {
  discussionEventBus.resetListeners();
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

  it('首帧推送 snapshot（骨架期 state 为 null）', async () => {
    const { res, written } = makeMockRes();
    const { req } = makeMockReq();
    await discussionEventsHandler({ requestBody: req, responseBody: res } as Props);

    const events = parseSseEvents(written);
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('snapshot');
    expect(events[0].state).toBeNull();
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
});
