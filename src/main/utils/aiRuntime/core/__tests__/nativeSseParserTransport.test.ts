/**
 * @jest-environment node
 */
// info native SSE 传输优化测试：工具参数分片数组拼装（单/多并发）与取消时显式释放底层流
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { parseSseStream } from '../nativeSseParser';

// info 构造单条 SSE data 帧
const sseChunk = (payload: unknown): string => `data: ${JSON.stringify(payload)}\n\n`;

// info 构造 SSE 假响应（parseSseStream 仅消费 ok/status/body）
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

// info 解析 SSE 载荷并收集全部产出分片
const collect = async (payload: string): Promise<LanguageModelV3StreamPart[]> => {
  const parts: LanguageModelV3StreamPart[] = [];
  for await (const part of parseSseStream(sseResponse(payload))) {
    parts.push(part);
  }
  return parts;
};

// info 提取全部 tool-call 分片（按 toolCallId 索引）
const collectToolCalls = (
  parts: LanguageModelV3StreamPart[],
): Map<string, { toolName: string; input: string }> => {
  const calls = new Map<string, { toolName: string; input: string }>();
  for (const part of parts) {
    if (part.type === 'tool-call') {
      calls.set(part.toolCallId, { toolName: part.toolName, input: part.input as string });
    }
  }
  return calls;
};

describe('parseSseStream（工具参数分片数组拼装）', () => {
  it('单个工具参数跨帧 → 收尾一次性 join，输出与逐段拼接完全一致', async () => {
    const parts = await collect(
      sseChunk({
        choices: [
          {
            delta: {
              tool_calls: [
                { index: 0, id: 'call_a', function: { name: 'read', arguments: '{"pa' } },
              ],
            },
          },
        ],
      }) +
        sseChunk({
          choices: [
            {
              delta: {
                tool_calls: [{ index: 0, function: { arguments: 'th":"a.ts"}' } }],
              },
              finish_reason: 'tool_calls',
            },
          ],
        }),
    );
    const calls = collectToolCalls(parts);
    expect(calls.get('call_a')).toEqual({ toolName: 'read', input: '{"path":"a.ts"}' });
  });

  it('多个并发工具调用分片交错 → 各自独立拼装，输出精确', async () => {
    const parts = await collect(
      sseChunk({
        choices: [
          {
            delta: {
              tool_calls: [
                { index: 0, id: 'call_a', function: { name: 'read', arguments: '{"a":' } },
                { index: 1, id: 'call_b', function: { name: 'write', arguments: '{"b":' } },
              ],
            },
          },
        ],
      }) +
        sseChunk({
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 1, function: { arguments: '2}' } },
                  { index: 0, function: { arguments: '1}' } },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        }),
    );
    const calls = collectToolCalls(parts);
    expect(calls.get('call_a')).toEqual({ toolName: 'read', input: '{"a":1}' });
    expect(calls.get('call_b')).toEqual({ toolName: 'write', input: '{"b":2}' });
  });
});

describe('parseSseStream（取消释放底层流）', () => {
  it('消费者提前结束 → 显式 cancel 底层流', async () => {
    const encoder = new TextEncoder();
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"a"}}]}\n\n'),
        );
      },
      cancel() {
        cancelled = true;
      },
    });
    const response = { ok: true, status: 200, body, text: async () => '' } as unknown as Response;
    const iterator = parseSseStream(response)[Symbol.asyncIterator]();
    // info stream-start → text-start：此时已进入 try/finally 区域
    await iterator.next();
    await iterator.next();
    await iterator.return?.(undefined);
    expect(cancelled).toBe(true);
  });

  it('底流中止错误 → 显式调用 reader.cancel 并产出 error part', async () => {
    const cancelSpy = jest.spyOn(ReadableStreamDefaultReader.prototype, 'cancel');
    try {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.error(new DOMException('Aborted', 'AbortError'));
        },
      });
      const response = { ok: true, status: 200, body, text: async () => '' } as unknown as Response;
      const parts: LanguageModelV3StreamPart[] = [];
      for await (const part of parseSseStream(response)) {
        parts.push(part);
      }
      expect(cancelSpy).toHaveBeenCalled();
      expect(parts.some((part) => part.type === 'error')).toBe(true);
    } finally {
      cancelSpy.mockRestore();
    }
  });
});
