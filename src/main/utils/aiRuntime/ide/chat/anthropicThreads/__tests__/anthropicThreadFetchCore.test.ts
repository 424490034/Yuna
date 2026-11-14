/**
 * @jest-environment node
 */
// info anthropicThreadFetchCore 单元测试 — 请求改写、状态推进、404 重建重放、损坏状态与关闭开关

import {
  parseAnthropicErrorBody,
  withAnthropicMessageThreads,
} from '../anthropicThreadFetchCore';
import {
  createAnthropicThreadChainStore,
  createMemoryThreadStateBackend,
} from '../anthropicThreadStoreCore';

/** 构造 Anthropic SSE 响应（文本回复） */
function sseResponse(id: string, text: string): Response {
  const events = [
    `event: message_start\ndata: {"type":"message_start","message":{"id":"${id}"}}`,
    'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}',
    `event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"${text}"}}`,
    'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}',
    'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}',
    'event: message_stop\ndata: {"type":"message_stop"}',
    '',
    '',
  ];
  return new Response(events.join('\n\n'), {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

/** 请求体构造 */
function requestBody(messages: unknown[], overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    model: 'claude-sonnet-4-5',
    system: [{ type: 'text', text: 'sys' }],
    tools: [{ name: 'read', input_schema: { type: 'object' } }],
    messages,
    stream: true,
    ...overrides,
  };
}

/** 发起一次请求（返回响应） */
async function callFetch(
  wrapped: typeof fetch,
  body: Record<string, unknown>,
): Promise<Response> {
  return wrapped('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'anthropic-beta': 'interleaved-thinking-2025-05-14' },
    body: JSON.stringify(body),
  });
}

describe('withAnthropicMessageThreads', () => {
  it('开关关闭时原样返回 baseFetch（请求体零改变）', () => {
    const baseFetch = jest.fn() as unknown as typeof fetch;
    const wrapped = withAnthropicMessageThreads({
      baseFetch,
      threadKey: 't1',
      store: createAnthropicThreadChainStore({ backend: createMemoryThreadStateBackend() }),
      config: { enabled: false, rebuildOnInvalid: true },
    });
    expect(wrapped).toBe(baseFetch);
  });

  it('首次 create，后续仅发追加消息并携带 previous_message_id', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const betas: Array<string | null> = [];
    const baseFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      betas.push(new Headers(init?.headers).get('anthropic-beta'));
      return sseResponse(`msg_${calls.length}`, calls.length === 1 ? 'A' : 'B');
    }) as unknown as typeof fetch;
    const wrapped = withAnthropicMessageThreads({
      baseFetch,
      threadKey: 't1',
      store: createAnthropicThreadChainStore({ backend: createMemoryThreadStateBackend() }),
      config: { enabled: true, rebuildOnInvalid: true },
    });

    const first = await callFetch(wrapped, requestBody([{ role: 'user', content: 'hi' }]));
    await first.text();
    expect(calls[0].thread).toEqual({ type: 'create' });
    expect(betas[0]).toContain('message-threads-2026-08-12');

    const second = await callFetch(
      wrapped,
      requestBody([
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: [{ type: 'text', text: 'A' }] },
        { role: 'user', content: 'bye' },
      ]),
    );
    await second.text();
    expect(calls[1].thread).toEqual({ type: 'continue', previous_message_id: 'msg_1' });
    expect((calls[1].messages as unknown[]).length).toBe(1);
    expect(calls[1].system).toBeUndefined();
    expect(calls[1].tools).toBeUndefined();
  });

  it('404 线程失效：全量重建重放一次', async () => {
    const kinds: Array<unknown> = [];
    const baseFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        thread?: { type?: string };
        messages: unknown[];
      };
      kinds.push(body.thread?.type);
      if (body.thread?.type === 'continue') {
        return new Response(
          JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'thread_not_found' } }),
          { status: 404, headers: { 'content-type': 'application/json' } },
        );
      }
      return sseResponse('msg_rebuild', 'A');
    }) as unknown as typeof fetch;
    const store = createAnthropicThreadChainStore({ backend: createMemoryThreadStateBackend() });
    let clock = 1_000;
    const wrapped = withAnthropicMessageThreads({
      baseFetch,
      threadKey: 't1',
      store,
      config: { enabled: true, rebuildOnInvalid: true },
      now: () => (clock += 1),
    });

    // info 先建立线程锚点
    let response = await callFetch(wrapped, requestBody([{ role: 'user', content: 'hi' }]));
    await response.text();
    // info 第二次为 continue，假服务端返回 404 后应自动 create 重放
    response = await callFetch(
      wrapped,
      requestBody([
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: [{ type: 'text', text: 'A' }] },
        { role: 'user', content: 'bye' },
      ]),
    );
    await response.text();
    expect(kinds).toEqual(['create', 'continue', 'create']);
    expect(response.status).toBe(200);
  });

  it('关闭失效重建：去线程化全量重发', async () => {
    const kinds: Array<unknown> = [];
    const baseFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { thread?: { type?: string } };
      kinds.push(body.thread?.type);
      if (body.thread?.type === 'continue') {
        return new Response(
          JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'previous_message_id missing' } }),
          { status: 400, headers: { 'content-type': 'application/json' } },
        );
      }
      return sseResponse('msg_unthreaded', 'A');
    }) as unknown as typeof fetch;
    const store = createAnthropicThreadChainStore({ backend: createMemoryThreadStateBackend() });
    const wrapped = withAnthropicMessageThreads({
      baseFetch,
      threadKey: 't1',
      store,
      config: { enabled: true, rebuildOnInvalid: false },
      now: () => 1_000,
    });

    let response = await callFetch(wrapped, requestBody([{ role: 'user', content: 'hi' }]));
    await response.text();
    response = await callFetch(
      wrapped,
      requestBody([
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: [{ type: 'text', text: 'A' }] },
        { role: 'user', content: 'bye' },
      ]),
    );
    await response.text();
    expect(kinds).toEqual(['create', 'continue', undefined]);
    expect(store.read('t1')?.disabled).toBe(true);
  });

  it('损坏的持久化状态被丢弃并重建', async () => {
    const backend = createMemoryThreadStateBackend({ t1: 'corrupted' });
    const store = createAnthropicThreadChainStore({ backend });
    expect(store.read('t1')).toBeUndefined();
    expect(backend.read('t1')).toBeUndefined();
  });

  it('parseAnthropicErrorBody 取 error_code/type 与 message', () => {
    expect(parseAnthropicErrorBody('{"error":{"type":"not_found_error","message":"x"}}')).toEqual({
      code: 'not_found_error',
      message: 'x',
    });
    expect(parseAnthropicErrorBody('plain text')).toEqual({ message: 'plain text' });
  });
});
