/**
 * @jest-environment node
 */
// info anthropicThreadFetchCore 恢复路径测试 — OAuth 续发重发字段、400 去线程化兜底与标记生效

import { withAnthropicMessageThreads } from '../anthropicThreadFetchCore';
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

/** 构造请求体 */
function requestBody(messages: unknown[]): Record<string, unknown> {
  return {
    model: 'claude-sonnet-4-5',
    system: [{ type: 'text', text: 'sys' }],
    tools: [{ name: 'read', input_schema: { type: 'object' } }],
    messages,
    stream: true,
  };
}

/** 追加一轮用户消息后的历史 */
function appendedMessages(): unknown[] {
  return [
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: [{ type: 'text', text: 'A' }] },
    { role: 'user', content: 'bye' },
  ];
}

/** 发起一次请求 */
async function callFetch(wrapped: typeof fetch, body: Record<string, unknown>): Promise<Response> {
  return wrapped('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** 构造错误响应 */
function errorResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('withAnthropicMessageThreads 恢复路径', () => {
  it('OAuth 续发重发 system/tools', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const baseFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return sseResponse(`msg_${calls.length}`, calls.length === 1 ? 'A' : 'B');
    }) as unknown as typeof fetch;
    const wrapped = withAnthropicMessageThreads({
      baseFetch,
      threadKey: 'oauth-thread',
      store: createAnthropicThreadChainStore({ backend: createMemoryThreadStateBackend() }),
      config: { enabled: true, rebuildOnInvalid: true },
      resendSystemAndTools: true,
    });

    await (await callFetch(wrapped, requestBody([{ role: 'user', content: 'hi' }]))).text();
    await (await callFetch(wrapped, requestBody(appendedMessages()))).text();

    expect(calls[1].thread).toEqual({ type: 'continue', previous_message_id: 'msg_1' });
    expect(calls[1].system).toEqual([{ type: 'text', text: 'sys' }]);
    expect(calls[1].tools).toEqual([{ name: 'read', input_schema: { type: 'object' } }]);
  });

  it('无明确线程 code 的续发 400：禁用线程并只无状态重试一次，后续请求不再线程化', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const baseFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { thread?: { type?: string } };
      calls.push(body as Record<string, unknown>);
      if (body.thread?.type === 'create') {
        return sseResponse('msg_1', 'A');
      }
      if (body.thread?.type === 'continue') {
        return errorResponse(400, {
          error: { type: 'invalid_request_error', message: 'unexpected message role' },
        });
      }
      return errorResponse(400, {
        error: { type: 'invalid_request_error', message: 'stateless still bad' },
      });
    }) as unknown as typeof fetch;
    const store = createAnthropicThreadChainStore({ backend: createMemoryThreadStateBackend() });
    const wrapped = withAnthropicMessageThreads({
      baseFetch,
      threadKey: 'fallback-thread',
      store,
      config: { enabled: true, rebuildOnInvalid: true },
    });

    await (await callFetch(wrapped, requestBody([{ role: 'user', content: 'hi' }]))).text();
    const failed = await callFetch(wrapped, requestBody(appendedMessages()));
    expect(calls.map((body) => (body.thread as { type?: string } | undefined)?.type)).toEqual([
      'create',
      'continue',
      undefined,
    ]);
    expect(store.read('fallback-thread')?.disabled).toBe(true);
    expect(failed.status).toBe(400);
    expect(await failed.text()).toContain('stateless still bad');

    await callFetch(wrapped, requestBody(appendedMessages()));
    expect(calls).toHaveLength(4);
    expect(calls[3].thread).toBeUndefined();
  });

  it('明确的非线程 400 不做去线程化重试', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const baseFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { thread?: { type?: string } };
      calls.push(body as Record<string, unknown>);
      if (body.thread?.type === 'continue') {
        return errorResponse(400, {
          error: { type: 'invalid_request_error', error_code: 'request_too_large', message: 'too large' },
        });
      }
      return sseResponse('msg_1', 'A');
    }) as unknown as typeof fetch;
    const store = createAnthropicThreadChainStore({ backend: createMemoryThreadStateBackend() });
    const wrapped = withAnthropicMessageThreads({
      baseFetch,
      threadKey: 'explicit-thread',
      store,
      config: { enabled: true, rebuildOnInvalid: true },
    });

    await (await callFetch(wrapped, requestBody([{ role: 'user', content: 'hi' }]))).text();
    const response = await callFetch(wrapped, requestBody(appendedMessages()));
    expect(calls).toHaveLength(2);
    expect(store.read('explicit-thread')?.disabled).toBe(false);
    expect(response.status).toBe(400);
  });
});
