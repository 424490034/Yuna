/**
 * @jest-environment node
 */
// info native SSE finish_reason 集成：Mistral model_length / 大写 MAX_TOKENS 归为 length 停止
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { parseSseStream } from '../nativeSseParser';

// info 构造 SSE 响应（parseSseStream 只消费 ok/status/body）
const sseResponse = (payload: string): Response => {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });
  return { ok: true, status: 200, body, text: async () => '' } as unknown as Response;
};

// info 收集全部流片段
const collect = async (payload: string): Promise<LanguageModelV3StreamPart[]> => {
  const parts: LanguageModelV3StreamPart[] = [];
  for await (const part of parseSseStream(sseResponse(payload))) {
    parts.push(part);
  }
  return parts;
};

// info 提取 finish 片段的统一停止原因
const unifiedOf = (parts: LanguageModelV3StreamPart[]): string | undefined => {
  const finish = parts.find((part) => part.type === 'finish') as
    | { finishReason?: { unified?: string } }
    | undefined;
  return finish?.finishReason?.unified;
};

describe('nativeSseParser finish_reason（长度停语义）', () => {
  it('finish_reason=model_length → finish.unified=length', async () => {
    const parts = await collect(
      'data: {"choices":[{"delta":{"content":"hi"},"finish_reason":"model_length"}]}\n\n',
    );
    expect(unifiedOf(parts)).toBe('length');
  });

  it('finish_reason=MAX_TOKENS（大写）→ finish.unified=length', async () => {
    const parts = await collect(
      'data: {"choices":[{"delta":{"content":"hi"},"finish_reason":"MAX_TOKENS"}]}\n\n',
    );
    expect(unifiedOf(parts)).toBe('length');
  });

  it('finish_reason=STOP（大写）→ finish.unified=stop', async () => {
    const parts = await collect(
      'data: {"choices":[{"delta":{"content":"hi"},"finish_reason":"STOP"}]}\n\n',
    );
    expect(unifiedOf(parts)).toBe('stop');
  });
});
