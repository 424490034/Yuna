/**
 * @jest-environment node
 */
// info Antigravity 响应信封解包（Cloud Code Assist response 包装 → Gemini 原生分块）测试

import {
  adaptAntigravityResponse,
  readAntigravityExecutionId,
  transformAntigravitySseLine,
  unwrapAntigravityResponsePayload,
} from '../antigravityResponseCore';

describe('unwrapAntigravityResponsePayload', () => {
  it('解包 response 包装并保留内部未知字段', () => {
    const payload = {
      response: { candidates: [], usageMetadata: { promptTokenCount: 3 }, customField: 'keep' },
      traceId: 'trace-1',
    };

    expect(unwrapAntigravityResponsePayload(payload)).toEqual({
      candidates: [],
      usageMetadata: { promptTokenCount: 3 },
      customField: 'keep',
    });
  });

  it('已是原生分块时原样返回', () => {
    const payload = { candidates: [{ content: { role: 'model', parts: [] } }] };

    expect(unwrapAntigravityResponsePayload(payload)).toBe(payload);
  });

  it('错误信封原样返回以便上游错误分类', () => {
    const payload = { error: { code: 429, message: 'quota' } };

    expect(unwrapAntigravityResponsePayload(payload)).toBe(payload);
  });

  it('非法输入原样返回', () => {
    expect(unwrapAntigravityResponsePayload(null)).toBeNull();
    expect(unwrapAntigravityResponsePayload('text')).toBe('text');
    expect(unwrapAntigravityResponsePayload([{ response: {} }])).toEqual([{ response: {} }]);
  });
});

describe('readAntigravityExecutionId', () => {
  it('读取非空 responseId，缺失或非字符串时返回 undefined', () => {
    expect(readAntigravityExecutionId({ responseId: 'r1' })).toBe('r1');
    expect(readAntigravityExecutionId({ responseId: '' })).toBeUndefined();
    expect(readAntigravityExecutionId({ responseId: 42 })).toBeUndefined();
    expect(readAntigravityExecutionId(null)).toBeUndefined();
  });
});

describe('transformAntigravitySseLine', () => {
  it('解包 data 行的 response 包装', () => {
    const line = 'data: {"response":{"candidates":[],"custom":1},"traceId":"t"}';

    expect(transformAntigravitySseLine(line)).toBe('data: {"candidates":[],"custom":1}');
  });

  it('非 data 行与结束标记原样保留', () => {
    expect(transformAntigravitySseLine('event: message')).toBe('event: message');
    expect(transformAntigravitySseLine('data: [DONE]')).toBe('data: [DONE]');
  });

  it('非法 JSON 行原样保留', () => {
    expect(transformAntigravitySseLine('data: {broken')).toBe('data: {broken');
  });
});

describe('adaptAntigravityResponse', () => {
  it('流式响应逐行解包且保留分块边界', async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"response":{"candidates":[{"index":0}]}}\n\n'));
        controller.enqueue(encoder.encode('data: {"response":{"candidates":[{"index":1}]}}\n\n'));
        controller.close();
      },
    });
    const response = new Response(body, {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });

    const adapted = await adaptAntigravityResponse(response);
    const text = await adapted.text();

    expect(text).toContain('data: {"candidates":[{"index":0}]}');
    expect(text).toContain('data: {"candidates":[{"index":1}]}');
    expect(text).not.toContain('"response"');
  });

  it('流式响应解包时上报执行 id', async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"response":{"candidates":[],"responseId":"r1"}}\n\n'),
        );
        controller.close();
      },
    });
    const response = new Response(body, {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });
    const executionIds: string[] = [];

    const adapted = await adaptAntigravityResponse(response, (id) => executionIds.push(id));
    await adapted.text();

    expect(executionIds).toEqual(['r1']);
  });

  it('跨分块拆分的 data 行仍可正确解包', async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"response":{"cand'));
        controller.enqueue(encoder.encode('idates":[]}}\n\n'));
        controller.close();
      },
    });
    const response = new Response(body, {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });

    const adapted = await adaptAntigravityResponse(response);
    const text = await adapted.text();

    expect(text).toContain('data: {"candidates":[]}');
  });

  it('非流式 JSON 响应解包 wrapper', async () => {
    const response = new Response(JSON.stringify({ response: { candidates: [], extra: true } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });

    const adapted = await adaptAntigravityResponse(response);

    expect(await adapted.json()).toEqual({ candidates: [], extra: true });
  });

  it('非 SSE/JSON 响应原样返回', async () => {
    const response = new Response('plain', {
      status: 200,
      headers: { 'content-type': 'text/plain' },
    });

    expect(await adaptAntigravityResponse(response)).toBe(response);
  });
});
