/**
 * @jest-environment node
 */
// info Antigravity fetch 适配接线测试（请求信封状态推进 + 响应解包）

import type { AntigravityEnvelopeState } from '../antigravityEnvelopeCore';
import { createAntigravityOAuthFetch } from '../oauthRequestAdapter';

/** 捕获的请求 */
interface CapturedRequest {
  url: string;
  body: Record<string, unknown>;
}

/** 构造带 response 包装的 SSE 响应 */
function buildWrappedSseResponse(): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"response":{"candidates":[{"index":0}],"responseId":"r1"}}\n\n'),
        );
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );
}

/** 读取信封 request 字段 */
function readRequest(body: Record<string, unknown>): Record<string, unknown> {
  return body.request as Record<string, unknown>;
}

/** 读取信封 labels */
function readLabels(body: Record<string, unknown>): Record<string, string> {
  return readRequest(body).labels as Record<string, string>;
}

describe('createAntigravityOAuthFetch', () => {
  it('改写 v1internal 端点、构建信封并推进会话状态', async () => {
    const captured: CapturedRequest[] = [];
    const fakeFetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      captured.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> });
      return buildWrappedSseResponse();
    };
    const adapterFetch = createAntigravityOAuthFetch({
      modelId: 'gemini-3-pro',
      projectId: 'proj-123',
      accessToken: 'token',
      baseFetch: fakeFetch as unknown as typeof fetch,
    });
    const requestUrl = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro:streamGenerateContent?alt=sse';
    // info 消费响应体，触发响应侧执行 id 回填
    const send = async (contents: unknown[]) => {
      const response = await adapterFetch(requestUrl, {
        method: 'POST',
        body: JSON.stringify({ contents, generationConfig: { temperature: 0.1 } }),
      });
      await response.text();
    };

    await send([{ role: 'user', parts: [{ text: 'hi' }] }]);
    await send([
      { role: 'user', parts: [{ text: 'hi' }] },
      { role: 'model', parts: [{ text: 'ok' }] },
      { role: 'user', parts: [{ text: 'next' }] },
    ]);

    expect(captured[0]?.url).toBe(
      'https://cloudcode-pa.googleapis.com/v1internal:streamGenerateContent?alt=sse',
    );
    const firstBody = captured[0]!.body;
    const firstLabels = readLabels(firstBody);
    expect(firstBody.model).toBe('gemini-3-pro');
    expect(firstBody.project).toBe('proj-123');
    expect(readRequest(firstBody).sessionId).toMatch(/^-[0-9]+$/);
    expect(firstLabels.request_id).toBe(`${firstLabels.trajectory_id}-0`);

    const secondBody = captured[1]!.body;
    const secondLabels = readLabels(secondBody);
    expect(secondLabels.cascade_id).toBe(firstLabels.cascade_id);
    expect(secondLabels.trajectory_id).toBe(firstLabels.trajectory_id);
    expect(secondLabels.request_id).toBe(`${firstLabels.trajectory_id}-1`);
    expect(secondLabels.last_step_index).toBe('2');
    // info 上一轮响应 id 回填为本轮 last_execution_id
    expect(secondLabels.last_execution_id).toBe('r1');
    const state = { agentId: firstLabels.cascade_id } as AntigravityEnvelopeState;
    expect(state.agentId).toBe(secondLabels.root_cascade_id);
  });

  it('流式响应解包 response 包装后交给 AI SDK', async () => {
    const fakeFetch = async (): Promise<Response> => buildWrappedSseResponse();
    const adapterFetch = createAntigravityOAuthFetch({
      modelId: 'gemini-3-pro',
      projectId: 'proj-123',
      accessToken: 'token',
      baseFetch: fakeFetch as unknown as typeof fetch,
    });

    const response = await adapterFetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro:streamGenerateContent?alt=sse',
      { method: 'POST', body: JSON.stringify({ contents: [] }) },
    );
    const text = await response.text();

    expect(text).toContain('data: {"candidates":[{"index":0}],"responseId":"r1"}');
    expect(text).not.toContain('"response"');
    expect(text).toContain('data: [DONE]');
  });

  it('非生成端点原样透传且不构建信封', async () => {
    const captured: string[] = [];
    const fakeFetch = async (input: string | URL | Request): Promise<Response> => {
      captured.push(String(input));
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const adapterFetch = createAntigravityOAuthFetch({
      modelId: 'gemini-3-pro',
      projectId: 'proj-123',
      accessToken: 'token',
      baseFetch: fakeFetch as unknown as typeof fetch,
    });

    await adapterFetch('https://generativelanguage.googleapis.com/v1beta/models');

    expect(captured).toEqual(['https://generativelanguage.googleapis.com/v1beta/models']);
  });
});
