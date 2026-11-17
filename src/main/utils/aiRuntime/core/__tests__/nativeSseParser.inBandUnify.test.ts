/**
 * @jest-environment node
 */
// info HTTP 200 流内错误帧进入统一裁决：状态码、结构化细节、响应头同名上线
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { parseSseStream } from '../nativeSseParser';
import { buildRpcEnvelopeText } from '../inBandStreamErrorCore';

/** 构造带响应头的 200 SSE 响应 */
const sseResponse = (payload: string, headers?: Record<string, string>): Response => {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });
  return {
    ok: true,
    status: 200,
    headers: new Headers(headers),
    body,
    text: async () => '',
  } as unknown as Response;
};

/** 收集全部流 part */
const collect = async (payload: string, headers?: Record<string, string>): Promise<LanguageModelV3StreamPart[]> => {
  const parts: LanguageModelV3StreamPart[] = [];
  for await (const part of parseSseStream(sseResponse(payload, headers))) {
    parts.push(part);
  }
  return parts;
};

describe('parseSseStream 200 流内错误统一裁决', () => {
  it('Google 形态错误帧携带状态码与 RPC 信封', async () => {
    const payload =
      'data: {"error":{"code":429,"message":"quota exceeded","status":"RESOURCE_EXHAUSTED",' +
      '"details":[{"@type":"type.googleapis.com/google.rpc.QuotaFailure","violations":[]}]}}\n\n';
    const parts = await collect(payload);
    const error = (parts.find((part) => part.type === 'error') as { error: Error }).error;
    const record = error as unknown as Record<string, unknown>;
    expect(record.statusCode).toBe(429);
    expect(record.errorStatus).toBe('RESOURCE_EXHAUSTED');
    expect(buildRpcEnvelopeText(error)).toContain('QuotaFailure');
  });

  it('响应头 x-should-retry 随错误对象传递', async () => {
    const parts = await collect('data: {"error":{"message":"boom","code":503}}\n\n', {
      'x-should-retry': 'false',
    });
    const error = (parts.find((part) => part.type === 'error') as { error: Error }).error;
    expect((error as { headers?: Headers }).headers?.get('x-should-retry')).toBe('false');
  });

  it('正常流行为不变（回归：正文增量与 finish 照常产出）', async () => {
    const parts = await collect(
      'data: {"choices":[{"delta":{"content":"hello"}}]}\n\n' +
        'data: {"choices":[{"delta":{"content":" world"},"finish_reason":"stop"}]}\n\n',
    );
    const text = parts
      .filter((part) => part.type === 'text-delta')
      .map((part) => (part as { delta: string }).delta)
      .join('');
    expect(text).toBe('hello world');
    expect(parts.some((part) => part.type === 'finish')).toBe(true);
    expect(parts.some((part) => part.type === 'error')).toBe(false);
  });
});
