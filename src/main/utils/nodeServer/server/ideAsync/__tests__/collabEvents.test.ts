/**
 * 协作 SSE 鉴权：缺少令牌 401，非法/角色不符/房间不符 403，合法 guest 可订阅。
 */
import type { Request, Response } from 'express';
import collabEventsHandler from '../collabEvents';
import { CollabRegistry, setCollabRegistryForTests } from '../../../../aiRuntime/ide/collab/collabRegistry';
import type { CollabSessionSource } from '../../../../aiRuntime/ide/collab/sessionSource';
import type { CollabEntry } from '../../../../aiRuntime/ide/collab/types';

/** 固定会话源 */
function createSource(entries: CollabEntry[]): CollabSessionSource {
  return {
    readEntries: () => entries,
    subscribe: () => () => undefined,
  };
}

/** 假 SSE 请求 */
interface FakeRequest {
  /** 请求头 */
  headers: Record<string, string>;
  /** 查询参数 */
  query: Record<string, string>;
  /** 关闭回调 */
  on: (event: string, listener: () => void) => void;
  /** 触发关闭 */
  close: () => void;
}

/** 假 SSE 响应 */
interface FakeResponse {
  /** 状态码 */
  statusCode: number;
  /** 响应头 */
  headers: Record<string, string>;
  /** 写入内容 */
  chunks: string[];
  /** JSON 响应体 */
  body: unknown;
  /** 是否已结束 */
  writableEnded: boolean;
  /** 设置状态码 */
  status: (code: number) => FakeResponse;
  /** 设置响应头 */
  set: (name: string, value: string) => FakeResponse;
  /** 刷新响应头 */
  flushHeaders: () => void;
  /** 写入 SSE 数据 */
  write: (chunk: string) => boolean;
  /** 输出 JSON */
  json: (value: unknown) => FakeResponse;
  /** 结束响应 */
  end: () => void;
}

/** 创建假请求 */
function createRequest(headers: Record<string, string>, query: Record<string, string>): FakeRequest {
  let closeListener: () => void = () => undefined;
  return {
    headers,
    query,
    on: (event, listener) => {
      if (event === 'close') {
        closeListener = listener;
      }
    },
    close: () => closeListener(),
  };
}

/** 创建假响应 */
function createResponse(): FakeResponse {
  const response: FakeResponse = {
    statusCode: 200,
    headers: {},
    chunks: [],
    body: undefined,
    writableEnded: false,
    status(code) {
      response.statusCode = code;
      return response;
    },
    set(name, value) {
      response.headers[name] = value;
      return response;
    },
    flushHeaders() {
      // 头部刷新无需额外动作
    },
    write(chunk) {
      response.chunks.push(chunk);
      return true;
    },
    json(value) {
      response.body = value;
      response.writableEnded = true;
      return response;
    },
    end() {
      response.writableEnded = true;
    },
  };
  return response;
}

/** 调用事件流 handler */
async function callEvents(req: FakeRequest, res: FakeResponse): Promise<void> {
  await collabEventsHandler({
    requestBody: req as unknown as Request,
    responseBody: res as unknown as Response,
  });
}

describe('collabEventsHandler authorization', () => {
  let registry: CollabRegistry;
  let guestToken: string;
  let hostToken: string;
  let roomId: string;

  beforeEach(() => {
    jest.useFakeTimers();
    registry = new CollabRegistry({ source: createSource([{ id: 'e1', kind: 'message', content: 'hi' }]) });
    setCollabRegistryForTests(registry);
    const created = registry.createRoom({ sessionId: 'thread-1' });
    if (!created.ok) {
      throw new Error('create failed');
    }
    hostToken = created.value.connectionToken;
    roomId = created.value.room.roomId;
    const joined = registry.joinRoom({ roomId, guestId: 'g1' });
    if (!joined.ok) {
      throw new Error('join failed');
    }
    guestToken = joined.value.connectionToken;
  });

  afterEach(() => {
    setCollabRegistryForTests(null);
    registry.dispose();
    jest.useRealTimers();
  });

  it('缺少令牌返回 401', async () => {
    const res = createResponse();
    await callEvents(createRequest({}, {}), res);
    expect(res.statusCode).toBe(401);
    expect(res.body).toMatchObject({ ok: false, code: 'unauthorized' });
  });

  it('非法令牌、host 令牌与房间不匹配均返回 403', async () => {
    const invalid = createResponse();
    await callEvents(createRequest({ 'x-collab-token': 'forged' }, {}), invalid);
    expect(invalid.statusCode).toBe(403);

    const host = createResponse();
    await callEvents(createRequest({ 'x-collab-token': hostToken }, {}), host);
    expect(host.statusCode).toBe(403);

    const wrongRoom = createResponse();
    await callEvents(createRequest({ 'x-collab-token': guestToken, 'x-collab-room': 'other' }, {}), wrongRoom);
    expect(wrongRoom.statusCode).toBe(403);
  });

  it('合法 guest 令牌建立 SSE 并补发快照帧', async () => {
    const req = createRequest({ 'x-collab-token': guestToken, 'x-collab-room': roomId }, {});
    const res = createResponse();
    await callEvents(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.headers['Content-Type']).toBe('text/event-stream');
    const payloads = res.chunks
      .filter(chunk => chunk.startsWith('data: '))
      .map(chunk => JSON.parse(chunk.slice(6).trim()) as { type: string; frame?: { t: string } });
    const types = payloads
      .filter(payload => payload.type === 'frame')
      .map(payload => payload.frame?.t);
    expect(types).toEqual(['welcome', 'snapshot-chunk', 'state']);
    req.close();
    expect(res.writableEnded).toBe(true);
  });
});
