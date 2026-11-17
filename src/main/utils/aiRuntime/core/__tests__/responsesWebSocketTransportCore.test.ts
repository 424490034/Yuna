/**
 * @jest-environment node
 */
// info responsesWebSocketTransportCore 单元测试 — 帧读取、首帧/空闲超时、关闭与取消语义

import {
  ResponsesWebSocketConnection,
  ResponsesWebSocketTransportError,
  toResponsesWebSocketUrl,
  type ResponsesSocketFactory,
  type ResponsesSocketLike,
} from '../responsesWebSocketTransportCore';

/** 测试用假 socket：记录发送帧并允许手动触发事件 */
class FakeSocket implements ResponsesSocketLike {
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message?: string }) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  readonly sent: string[] = [];
  closed = false;

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closed = true;
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  /** 模拟握手完成 */
  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }

  /** 模拟收到一帧 */
  receive(frame: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
}

/** 构造连接（默认短超时，便于真实计时测试） */
function createConnection(
  factory: ResponsesSocketFactory,
  overrides?: Partial<{
    connectTimeoutMs: number;
    firstEventTimeoutMs: number;
    idleTimeoutMs: number;
    idleReuseMs: number;
    maxQueuedFrames: number;
  }>,
): ResponsesWebSocketConnection {
  return new ResponsesWebSocketConnection({
    url: 'wss://example.com/v1/responses',
    headers: { Authorization: 'Bearer test' },
    connectTimeoutMs: overrides?.connectTimeoutMs ?? 1000,
    firstEventTimeoutMs: overrides?.firstEventTimeoutMs ?? 30,
    idleTimeoutMs: overrides?.idleTimeoutMs ?? 30,
    idleReuseMs: overrides?.idleReuseMs ?? 30000,
    maxQueuedFrames: overrides?.maxQueuedFrames,
    createSocket: factory,
  });
}

describe('toResponsesWebSocketUrl', () => {
  it('https/http 转 wss/ws 且保留路径与查询', () => {
    expect(toResponsesWebSocketUrl('https://api.example.com/v1/responses?x=1')).toBe(
      'wss://api.example.com/v1/responses?x=1',
    );
    expect(toResponsesWebSocketUrl('http://127.0.0.1:8080/v1/responses')).toBe(
      'ws://127.0.0.1:8080/v1/responses',
    );
  });
});

describe('ResponsesWebSocketConnection', () => {
  it('正常事件流：按序产出帧并在终止帧结束', async () => {
    let socket: FakeSocket | undefined;
    const connection = createConnection((url, headers) => {
      expect(url).toBe('wss://example.com/v1/responses');
      expect(headers.Authorization).toBe('Bearer test');
      socket = new FakeSocket();
      return socket;
    });
    const connecting = connection.connect();
    socket?.open();
    await connecting;

    const frames: Array<Record<string, unknown>> = [];
    const iterator = connection.events({ type: 'response.create' })[Symbol.asyncIterator]();
    const firstPromise = iterator.next();
    expect(JSON.parse(socket?.sent[0] ?? '{}')).toEqual({ type: 'response.create' });
    socket?.receive({ type: 'response.created', response: { id: 'resp_1' } });
    const first = await firstPromise;
    frames.push(first.value as Record<string, unknown>);
    socket?.receive({ type: 'response.completed', response: { id: 'resp_1' } });
    const second = await iterator.next();
    frames.push(second.value as Record<string, unknown>);
    const third = await iterator.next();
    expect(third.done).toBe(true);
    expect(frames.map((frame) => frame.type)).toEqual(['response.created', 'response.completed']);
    expect(connection.isHealthyForReuse()).toBe(true);
  });

  it('首帧超时抛 timeout/first-event', async () => {
    let socket: FakeSocket | undefined;
    const connection = createConnection((_url, _headers) => {
      socket = new FakeSocket();
      return socket;
    });
    const connecting = connection.connect();
    socket?.open();
    await connecting;
    const iterator = connection.events({ type: 'response.create' })[Symbol.asyncIterator]();
    await expect(iterator.next()).rejects.toMatchObject({
      name: 'ResponsesWebSocketTransportError',
      reason: 'timeout',
      phase: 'first-event',
    });
  });

  it('终止帧前关闭抛 closed', async () => {
    let socket: FakeSocket | undefined;
    const connection = createConnection((_url, _headers) => {
      socket = new FakeSocket();
      return socket;
    });
    const connecting = connection.connect();
    socket?.open();
    await connecting;
    const iterator = connection.events({ type: 'response.create' })[Symbol.asyncIterator]();
    const pending = iterator.next();
    socket?.onclose?.({ code: 1006 });
    await expect(pending).rejects.toBeInstanceOf(ResponsesWebSocketTransportError);
  });

  it('取消时发送 response.cancel 并关闭连接', async () => {
    let socket: FakeSocket | undefined;
    const connection = createConnection((_url, _headers) => {
      socket = new FakeSocket();
      return socket;
    });
    const connecting = connection.connect();
    socket?.open();
    await connecting;

    const controller = new AbortController();
    const iterator = connection.events({ type: 'response.create' }, controller.signal)[Symbol.asyncIterator]();
    const pending = iterator.next();
    controller.abort();
    await expect(pending).rejects.toMatchObject({ reason: 'aborted' });
    expect(socket?.sent.some((frame) => frame.includes('response.cancel'))).toBe(true);
    expect(socket?.closed).toBe(true);
  });

  it('建连超时抛 connect-timeout', async () => {
    const connection = createConnection(
      () => new FakeSocket(),
      { connectTimeoutMs: 20 },
    );
    await expect(connection.connect()).rejects.toMatchObject({
      reason: 'connect-timeout',
      phase: 'connect',
    });
  });

  it('握手拒绝保留 HTTP 状态码（401 供鉴权轮转识别）', async () => {
    let socket: FakeSocket | undefined;
    const connection = createConnection((_url, _headers) => {
      socket = new FakeSocket();
      return socket;
    });
    const connecting = connection.connect();
    socket?.onerror?.({ message: 'Unexpected server response: 401' });
    await expect(connecting).rejects.toMatchObject({
      reason: 'socket-error',
      phase: 'connect',
      statusCode: 401,
    });
  });

  it('帧积压超过上限按协议错误收敛（防无界内存增长）', async () => {
    let socket: FakeSocket | undefined;
    const connection = createConnection(
      (_url, _headers) => {
        socket = new FakeSocket();
        return socket;
      },
      { maxQueuedFrames: 1 },
    );
    const connecting = connection.connect();
    socket?.open();
    await connecting;

    const iterator = connection.events({ type: 'response.create' })[Symbol.asyncIterator]();
    const pending = iterator.next();
    socket?.receive({ type: 'response.created', response: { id: 'resp_1' } });
    socket?.receive({ type: 'response.output_text.delta', delta: 'a' });
    socket?.receive({ type: 'response.output_text.delta', delta: 'b' });
    await expect(pending).rejects.toMatchObject({ reason: 'protocol' });
  });
});
