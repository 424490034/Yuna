/**
 * @jest-environment node
 */
// info responsesWebSocketTurnCore 单元测试 — 并发闸门、鉴权头透传、推理力度降级重试

import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { getProviderSemaphore } from '../../ide/chat/providerConcurrencyCore';
import { ResponsesWebSocketPool } from '../responsesWebSocketPoolCore';
import { streamResponsesWebSocketTurn } from '../responsesWebSocketTurnCore';
import type { ResponsesWebSocketTurnStreamPlan } from '../responsesWebSocketTurnCore';
import type { ResponsesSocketLike } from '../responsesWebSocketTransportCore';

/** 假 socket：握手后按 handler 回帧，记录发送帧 */
class ScriptedSocket implements ResponsesSocketLike {
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message?: string }) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  readonly sent: Array<Record<string, unknown>> = [];
  closed = false;

  constructor(
    private readonly handler: (payload: Record<string, unknown>, socket: ScriptedSocket) => void,
  ) {
    queueMicrotask(() => {
      this.readyState = 1;
      this.onopen?.();
    });
  }

  send(data: string): void {
    const payload = JSON.parse(data) as Record<string, unknown>;
    this.sent.push(payload);
    if (payload.type === 'response.cancel') {
      return;
    }
    queueMicrotask(() => this.handler(payload, this));
  }

  close(): void {
    this.closed = true;
    this.readyState = 3;
  }

  deliver(frames: Array<Record<string, unknown>>): void {
    for (const frame of frames) {
      this.onmessage?.({ data: JSON.stringify(frame) });
    }
  }
}

const CREATED = { type: 'response.created', response: { id: 'resp_1', model: 'gpt-5' } };
const TEXT_DELTA = { type: 'response.output_text.delta', delta: 'hello' };
const COMPLETED = { type: 'response.completed', response: { id: 'resp_1', status: 'completed' } };
const EFFORT_REJECTED = {
  type: 'response.failed',
  response: {
    status: 'failed',
    error: {
      message: "Unsupported value: 'reasoning_effort' is not supported for this model.",
      code: 'invalid_request_value',
    },
  },
};

/** 收集流内全部 part */
async function collect(
  stream: AsyncIterable<LanguageModelV3StreamPart>,
): Promise<LanguageModelV3StreamPart[]> {
  const parts: LanguageModelV3StreamPart[] = [];
  for await (const part of stream) {
    parts.push(part);
  }
  return parts;
}

/** 构造带注入 socket 方案的连接池 */
function createPool(
  handler: (payload: Record<string, unknown>, socket: ScriptedSocket) => void,
  sockets: ScriptedSocket[],
  captureHeaders?: (headers: Record<string, string>) => void,
): ResponsesWebSocketPool {
  return new ResponsesWebSocketPool({
    createSocket: (_url, headers) => {
      captureHeaders?.(headers);
      const socket = new ScriptedSocket(handler);
      sockets.push(socket);
      return socket;
    },
    connectTimeoutMs: 1000,
    firstEventTimeoutMs: 500,
    idleTimeoutMs: 500,
    idleReuseMs: 30_000,
    cooldownMs: 1000,
    maxReconnect: 2,
  });
}

/** HTTP 回退响应（SSE） */
function httpSseResponse(): Response {
  const body = [
    'data: {"type":"response.created","response":{"id":"resp_http","model":"gpt-5"}}',
    '',
    'data: {"type":"response.output_text.delta","delta":"fallback"}',
    '',
    'data: {"type":"response.completed","response":{"status":"completed"}}',
    '',
    '',
  ].join('\n');
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

/** 基础计划（调用方覆盖池与载荷） */
function basePlan(overrides: Record<string, unknown>): ResponsesWebSocketTurnStreamPlan {
  return {
    url: 'https://example.com/v1/responses',
    provider: 'openai-ws-turn',
    modelId: 'gpt-5',
    sessionId: 's1',
    headers: { Authorization: 'Bearer key-a' },
    authFingerprint: 'fp-turn',
    payload: { type: 'response.create', model: 'gpt-5' },
    limit: 1,
    fallback: async () => httpSseResponse(),
    buildHttpError: () => new Error('http'),
    ...overrides,
  } as unknown as ResponsesWebSocketTurnStreamPlan;
}

describe('streamResponsesWebSocketTurn', () => {
  it('首轮推理力度被拒：降级请求体后重试一次（仅一次）', async () => {
    const sockets: ScriptedSocket[] = [];
    const pool = createPool((_payload, socket) => {
      socket.deliver([CREATED, EFFORT_REJECTED]);
    }, sockets);
    const commit = jest.fn();
    const plan = basePlan({
      pool,
      provider: 'openai-ws-effort',
      payload: { type: 'response.create', model: 'gpt-5', reasoning: { effort: 'high' } },
      planReasoningEffortRetry: (payload: Record<string, unknown>) => ({
        payload: { ...payload, reasoning: { effort: 'medium' } },
        commit,
      }),
    });

    const parts = await collect(streamResponsesWebSocketTurn(plan));

    expect(sockets).toHaveLength(2);
    expect(sockets[0].sent[0].reasoning).toEqual({ effort: 'high' });
    expect(sockets[1].sent[0].reasoning).toEqual({ effort: 'medium' });
    expect(commit).toHaveBeenCalledTimes(1);
    // info 第二次仍被拒：不再重试，按 in-band 错误收尾
    expect(parts.some((part) => part.type === 'error')).toBe(true);
  });

  it('降级不可行时不重试，按错误帧收尾', async () => {
    const sockets: ScriptedSocket[] = [];
    const pool = createPool((_payload, socket) => {
      socket.deliver([CREATED, EFFORT_REJECTED]);
    }, sockets);
    const plan = basePlan({
      pool,
      provider: 'openai-ws-no-fallback',
      payload: { type: 'response.create', model: 'gpt-5', reasoning: { effort: 'none' } },
      planReasoningEffortRetry: () => null,
    });

    const parts = await collect(streamResponsesWebSocketTurn(plan));

    expect(sockets).toHaveLength(1);
    expect(parts.some((part) => part.type === 'error')).toBe(true);
  });

  it('WS 请求使用准备后的鉴权头与载荷（不绕过鉴权选择）', async () => {
    const sockets: ScriptedSocket[] = [];
    const capturedHeaders: Array<Record<string, string>> = [];
    const pool = createPool(
      (_payload, socket) => {
        socket.deliver([CREATED, TEXT_DELTA, COMPLETED]);
      },
      sockets,
      (headers) => capturedHeaders.push(headers),
    );
    const payload = { type: 'response.create', model: 'gpt-5', input: [] };

    await collect(
      streamResponsesWebSocketTurn(
        basePlan({
          pool,
          provider: 'openai-ws-auth',
          headers: { Authorization: 'Bearer key-b', Accept: 'text/event-stream' },
          payload,
        }),
      ),
    );

    expect(capturedHeaders[0]?.Authorization).toBe('Bearer key-b');
    expect(sockets[0].sent[0]).toEqual(payload);
  });

  it('并发名额随流结算释放（不泄漏）', async () => {
    const sockets: ScriptedSocket[] = [];
    const pool = createPool((_payload, socket) => {
      socket.deliver([CREATED, TEXT_DELTA, COMPLETED]);
    }, sockets);
    const plan = basePlan({ pool, provider: 'openai-ws-gate' });
    const semaphore = getProviderSemaphore('openai-ws-gate', 1);

    const iterator = streamResponsesWebSocketTurn(plan)[Symbol.asyncIterator]();
    await iterator.next();
    expect(semaphore.inFlight).toBe(1);
    while (!(await iterator.next()).done) {
      // info 排空剩余事件
    }
    expect(semaphore.inFlight).toBe(0);
  });

  it('建连失败回退 HTTP 前释放名额（配额为 1 不自锁）', async () => {
    const fallback = jest.fn(async () => httpSseResponse());
    const pool = new ResponsesWebSocketPool({
      createSocket: () => {
        throw new Error('connect refused');
      },
      connectTimeoutMs: 500,
      firstEventTimeoutMs: 500,
      idleTimeoutMs: 500,
      idleReuseMs: 30_000,
      cooldownMs: 1000,
      maxReconnect: 2,
    });
    const plan = basePlan({ pool, provider: 'openai-ws-fallback', fallback });
    const semaphore = getProviderSemaphore('openai-ws-fallback', 1);

    const parts = await collect(streamResponsesWebSocketTurn(plan));

    expect(fallback).toHaveBeenCalledTimes(1);
    expect(semaphore.inFlight).toBe(0);
    const text = parts
      .filter((part) => part.type === 'text-delta')
      .map((part) => (part as { delta: string }).delta)
      .join('');
    expect(text).toBe('fallback');
  });

  it('取消：中止信号触发时释放名额并抛中止错误', async () => {
    const sockets: ScriptedSocket[] = [];
    const pool = createPool((_payload, socket) => {
      socket.deliver([CREATED]);
    }, sockets);
    const controller = new AbortController();
    const plan = basePlan({
      pool,
      provider: 'openai-ws-abort',
      signal: controller.signal,
    });
    const semaphore = getProviderSemaphore('openai-ws-abort', 1);

    const iterator = streamResponsesWebSocketTurn(plan)[Symbol.asyncIterator]();
    await iterator.next();
    controller.abort();
    await expect(iterator.next()).rejects.toMatchObject({ reason: 'aborted' });
    expect(semaphore.inFlight).toBe(0);
  });
});
