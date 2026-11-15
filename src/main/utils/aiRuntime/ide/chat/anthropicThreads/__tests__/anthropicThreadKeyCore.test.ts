/**
 * @jest-environment node
 */
// info anthropicThreadKeyCore 单元测试 — 角色/provider/model 分桶与三条线程链互不覆盖

import { buildAnthropicThreadKey } from '../anthropicThreadKeyCore';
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
  return { model: 'claude-sonnet-4-5', messages, stream: true };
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

describe('buildAnthropicThreadKey', () => {
  it('按角色/provider/model 分桶且缺省角色为主轮', () => {
    const base = {
      sessionAffinityId: 'thread-1',
      providerKey: 'custom-1',
      modelRef: 'custom-1/claude',
    };
    const main = buildAnthropicThreadKey(base);
    const subagent = buildAnthropicThreadKey({ ...base, role: 'subagent:task-1' });
    const judge = buildAnthropicThreadKey({ ...base, role: 'judge' });
    expect(main).toBe('main:thread-1|custom-1|custom-1/claude');
    expect(new Set([main, subagent, judge]).size).toBe(3);
    expect(buildAnthropicThreadKey({ sessionAffinityId: '  ' })).toBeUndefined();
  });
});

describe('三条线程链隔离', () => {
  it('主轮/子代理/判官共用会话 id 时锚点互不覆盖', async () => {
    const store = createAnthropicThreadChainStore({ backend: createMemoryThreadStateBackend() });
    const bodies: Array<Record<string, unknown>> = [];
    const roles = ['main', 'subagent:task-1', 'judge'] as const;
    const wrappers = new Map<string, typeof fetch>();
    for (const role of roles) {
      const baseFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return sseResponse(`msg_${role}`, 'A');
      }) as unknown as typeof fetch;
      const threadKey = buildAnthropicThreadKey({
        sessionAffinityId: 'thread-1',
        role,
        providerKey: 'custom-1',
        modelRef: 'custom-1/claude',
      });
      wrappers.set(
        role,
        withAnthropicMessageThreads({
          baseFetch,
          ...(threadKey ? { threadKey } : {}),
          store,
          config: { enabled: true, rebuildOnInvalid: true },
        }),
      );
    }

    // info 主轮先建锚点，随后子代理/判官以同一追加历史首发；若共享键会误走 continue
    const mainWrapped = wrappers.get('main') as typeof fetch;
    await (
      await callFetch(mainWrapped, requestBody([{ role: 'user', content: 'hi' }]))
    ).text();
    for (const role of roles.slice(1)) {
      const wrapped = wrappers.get(role) as typeof fetch;
      await (await callFetch(wrapped, requestBody(appendedMessages()))).text();
    }
    expect(bodies.map((body) => (body.thread as { type?: string }).type)).toEqual([
      'create',
      'create',
      'create',
    ]);

    // info 各链继续时只引用自身锚点，previous_message_id 互不相同
    bodies.length = 0;
    const extendedMessages = [
      ...appendedMessages(),
      { role: 'assistant', content: [{ type: 'text', text: 'A' }] },
      { role: 'user', content: 'again' },
    ];
    await (await callFetch(mainWrapped, requestBody(extendedMessages))).text();
    for (const role of roles.slice(1)) {
      const wrapped = wrappers.get(role) as typeof fetch;
      await (await callFetch(wrapped, requestBody(extendedMessages))).text();
    }
    expect(
      bodies.map((body) => (body.thread as { previous_message_id?: string }).previous_message_id),
    ).toEqual(['msg_main', 'msg_subagent:task-1', 'msg_judge']);
  });
});
