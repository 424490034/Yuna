/**
 * @jest-environment node
 */
// info responsesWebSocketChannelCore 单元测试 — 正常完成、未产出回退、已产出不回退、取消

import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import {
  consumeResponsesWebSocketTurn,
  openResponsesWebSocketTurn,
  ResponsesWebSocketReasoningEffortRejected,
} from '../responsesWebSocketChannelCore';
import { ResponsesWebSocketPool, responsesWebSocketPoolKey } from '../responsesWebSocketPoolCore';
import type { ResponsesSocketLike } from '../responsesWebSocketTransportCore';

/** 假 socket：握手后按脚本投递帧 */
class ScriptedSocket implements ResponsesSocketLike {
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message?: string }) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  readonly sent: string[] = [];
  closed = false;

  constructor(
    private readonly script: {
      frames: Array<Record<string, unknown>>;
      closeAfterFrames: boolean;
    },
  ) {
    queueMicrotask(() => {
      this.readyState = 1;
      this.onopen?.();
    });
  }

  send(data: string): void {
    this.sent.push(data);
    if (data.includes('response.cancel')) {
      return;
    }
    void this.deliver();
  }

  close(): void {
    this.closed = true;
    this.readyState = 3;
  }

  private async deliver(): Promise<void> {
    await Promise.resolve();
    for (const frame of this.script.frames) {
      this.onmessage?.({ data: JSON.stringify(frame) });
    }
    if (this.script.closeAfterFrames) {
      this.readyState = 3;
      this.onclose?.({ code: 1006 });
    }
  }
}

/** 构造连接池与会话 */
function createFixture(script: { frames: Array<Record<string, unknown>>; closeAfterFrames: boolean }): {
  pool: ResponsesWebSocketPool;
  sockets: ScriptedSocket[];
} {
  const sockets: ScriptedSocket[] = [];
  const pool = new ResponsesWebSocketPool({
    createSocket: () => {
      const socket = new ScriptedSocket(script);
      sockets.push(socket);
      return socket;
    },
    connectTimeoutMs: 1000,
    firstEventTimeoutMs: 200,
    idleTimeoutMs: 200,
    idleReuseMs: 30_000,
    cooldownMs: 1000,
    maxReconnect: 2,
  });
  return { pool, sockets };
}

const OPEN_INPUT = {
  provider: 'openai',
  authFingerprint: 'fp-test',
  url: 'https://example.com/v1/responses',
  modelId: 'gpt-5',
  sessionId: 's1',
  headers: { Authorization: 'Bearer test' },
  payload: { type: 'response.create', model: 'gpt-5' },
};

const CREATED = { type: 'response.created', response: { id: 'resp_1', model: 'gpt-5' } };
const TEXT_DELTA = { type: 'response.output_text.delta', delta: 'hello' };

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

/** 收集流内全部 part */
async function collect(stream: AsyncIterable<LanguageModelV3StreamPart>): Promise<LanguageModelV3StreamPart[]> {
  const parts: LanguageModelV3StreamPart[] = [];
  for await (const part of stream) {
    parts.push(part);
  }
  return parts;
}

describe('responsesWebSocketChannelCore', () => {
  it('正常完成：产出文本增量与 finish，不回退', async () => {
    const { pool } = createFixture({
      frames: [CREATED, TEXT_DELTA, { type: 'response.completed', response: { id: 'resp_1', status: 'completed' } }],
      closeAfterFrames: false,
    });
    const attempt = await openResponsesWebSocketTurn({ ...OPEN_INPUT, pool });
    expect(attempt.kind).toBe('open');
    if (attempt.kind !== 'open') {
      return;
    }
    const fallback = jest.fn(async () => httpSseResponse());
    const parts = await collect(
      consumeResponsesWebSocketTurn({
        turn: attempt.turn,
        fallback,
        buildHttpError: () => new Error('http'),
      }),
    );
    const text = parts
      .filter((part) => part.type === 'text-delta')
      .map((part) => (part as { delta: string }).delta)
      .join('');
    expect(text).toBe('hello');
    expect(parts.some((part) => part.type === 'finish')).toBe(true);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('未产出增量即断流：回退 HTTP+SSE', async () => {
    const { pool } = createFixture({ frames: [CREATED], closeAfterFrames: true });
    const attempt = await openResponsesWebSocketTurn({ ...OPEN_INPUT, pool });
    expect(attempt.kind).toBe('open');
    if (attempt.kind !== 'open') {
      return;
    }
    const fallback = jest.fn(async () => httpSseResponse());
    const parts = await collect(
      consumeResponsesWebSocketTurn({
        turn: attempt.turn,
        fallback,
        buildHttpError: () => new Error('http'),
      }),
    );
    expect(fallback).toHaveBeenCalledTimes(1);
    const text = parts
      .filter((part) => part.type === 'text-delta')
      .map((part) => (part as { delta: string }).delta)
      .join('');
    expect(text).toBe('fallback');
  });

  it('开启回退时未产出增量断流：保持回退 HTTP+SSE', async () => {
    const { pool } = createFixture({ frames: [CREATED], closeAfterFrames: true });
    const attempt = await openResponsesWebSocketTurn({ ...OPEN_INPUT, pool });
    expect(attempt.kind).toBe('open');
    if (attempt.kind !== 'open') {
      return;
    }
    const fallback = jest.fn(async () => httpSseResponse());
    const parts = await collect(
      consumeResponsesWebSocketTurn({
        turn: attempt.turn,
        fallbackEnabled: true,
        fallback,
        buildHttpError: () => new Error('http'),
      }),
    );
    expect(fallback).toHaveBeenCalledTimes(1);
    const text = parts
      .filter((part) => part.type === 'text-delta')
      .map((part) => (part as { delta: string }).delta)
      .join('');
    expect(text).toBe('fallback');
  });

  it('显式关闭回退时未产出增量断流：不回退并抛原错误', async () => {
    const { pool } = createFixture({ frames: [CREATED], closeAfterFrames: true });
    const attempt = await openResponsesWebSocketTurn({ ...OPEN_INPUT, pool });
    expect(attempt.kind).toBe('open');
    if (attempt.kind !== 'open') {
      return;
    }
    const fallback = jest.fn(async () => httpSseResponse());
    await expect(
      collect(
        consumeResponsesWebSocketTurn({
          turn: attempt.turn,
          fallbackEnabled: false,
          fallback,
          buildHttpError: () => new Error('http'),
        }),
      ),
    ).rejects.toThrow();
    expect(fallback).not.toHaveBeenCalled();
  });

  it('已产出增量后断流：不回退并抛错', async () => {
    const { pool } = createFixture({ frames: [CREATED, TEXT_DELTA], closeAfterFrames: true });
    const attempt = await openResponsesWebSocketTurn({ ...OPEN_INPUT, pool });
    expect(attempt.kind).toBe('open');
    if (attempt.kind !== 'open') {
      return;
    }
    const fallback = jest.fn(async () => httpSseResponse());
    await expect(
      collect(
        consumeResponsesWebSocketTurn({
          turn: attempt.turn,
          fallback,
          buildHttpError: () => new Error('http'),
        }),
      ),
    ).rejects.toThrow();
    expect(fallback).not.toHaveBeenCalled();
  });

  it('取消：发送取消帧并关闭连接', async () => {
    const { pool, sockets } = createFixture({
      frames: [CREATED, TEXT_DELTA, { type: 'response.completed', response: { id: 'resp_1' } }],
      closeAfterFrames: false,
    });
    const controller = new AbortController();
    const attempt = await openResponsesWebSocketTurn({
      ...OPEN_INPUT,
      pool,
      signal: controller.signal,
    });
    expect(attempt.kind).toBe('open');
    if (attempt.kind !== 'open') {
      return;
    }
    controller.abort();
    await expect(
      collect(
        consumeResponsesWebSocketTurn({
          turn: attempt.turn,
          signal: controller.signal,
          fallback: async () => httpSseResponse(),
          buildHttpError: () => new Error('http'),
        }),
      ),
    ).rejects.toThrow();
    expect(sockets[0]?.sent.some((frame) => frame.includes('response.cancel'))).toBe(true);
    expect(sockets[0]?.closed).toBe(true);
  });

  it('首帧即链失效：不标记传输失败，交回 HTTP 自愈', async () => {
    const { pool } = createFixture({
      frames: [
        {
          type: 'response.failed',
          response: { error: { code: 'previous_response_not_found', message: 'Previous response not found' } },
        },
      ],
      closeAfterFrames: false,
    });
    const attempt = await openResponsesWebSocketTurn({ ...OPEN_INPUT, pool });
    expect(attempt).toEqual({ kind: 'unavailable', reason: 'stale-anchor', aborted: false });
    const key = responsesWebSocketPoolKey({
      provider: OPEN_INPUT.provider,
      url: 'wss://example.com/v1/responses',
      modelId: OPEN_INPUT.modelId,
      sessionId: OPEN_INPUT.sessionId,
      authFingerprint: OPEN_INPUT.authFingerprint,
    });
    expect(pool.isAvailable(key)).toBe(true);
  });

  it('缺少会话键时不尝试 WebSocket', async () => {
    const { pool } = createFixture({ frames: [CREATED], closeAfterFrames: false });
    const attempt = await openResponsesWebSocketTurn({ ...OPEN_INPUT, sessionId: undefined, pool });
    expect(attempt).toEqual({ kind: 'unavailable', reason: 'no-session', aborted: false });
  });

  it('首轮推理力度被拒且已规划降级：归还连接并抛降级信号', async () => {
    const { pool } = createFixture({
      frames: [
        CREATED,
        {
          type: 'response.failed',
          response: {
            status: 'failed',
            error: {
              message: "Unsupported value: 'reasoning_effort' is not supported for this model.",
              code: 'invalid_request_value',
            },
          },
        },
      ],
      closeAfterFrames: false,
    });
    const attempt = await openResponsesWebSocketTurn({ ...OPEN_INPUT, pool });
    expect(attempt.kind).toBe('open');
    if (attempt.kind !== 'open') {
      return;
    }
    const onReasoningEffortRejected = jest.fn(() => true);
    await expect(
      collect(
        consumeResponsesWebSocketTurn({
          turn: attempt.turn,
          fallback: async () => httpSseResponse(),
          buildHttpError: () => new Error('http'),
          onReasoningEffortRejected,
        }),
      ),
    ).rejects.toBeInstanceOf(ResponsesWebSocketReasoningEffortRejected);
    expect(onReasoningEffortRejected).toHaveBeenCalledTimes(1);
    // info 连接归还归还但不进入冷却（协议内拒绝不是传输失败）
    const key = responsesWebSocketPoolKey({
      provider: OPEN_INPUT.provider,
      url: 'wss://example.com/v1/responses',
      modelId: OPEN_INPUT.modelId,
      sessionId: OPEN_INPUT.sessionId,
      authFingerprint: OPEN_INPUT.authFingerprint,
    });
    expect(pool.isAvailable(key)).toBe(true);
  });

  it('已产出增量后的推理力度拒绝不改走降级信号', async () => {
    const { pool } = createFixture({
      frames: [
        CREATED,
        TEXT_DELTA,
        {
          type: 'response.failed',
          response: {
            error: {
              message: "Unsupported value: 'reasoning_effort' is not supported for this model.",
            },
          },
        },
      ],
      closeAfterFrames: false,
    });
    const attempt = await openResponsesWebSocketTurn({ ...OPEN_INPUT, pool });
    expect(attempt.kind).toBe('open');
    if (attempt.kind !== 'open') {
      return;
    }
    const onReasoningEffortRejected = jest.fn(() => true);
    const parts = await collect(
      consumeResponsesWebSocketTurn({
        turn: attempt.turn,
        fallback: async () => httpSseResponse(),
        buildHttpError: () => new Error('http'),
        onReasoningEffortRejected,
      }),
    );
    expect(onReasoningEffortRejected).not.toHaveBeenCalled();
    expect(parts.some((part) => part.type === 'error')).toBe(true);
  });
});
