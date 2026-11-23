/**
 * @jest-environment node
 */
// info Responses SSE 传输优化测试：工具参数分片数组拼装（多并发/完整覆盖）与取消时显式释放底层流
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import {
  createStreamState,
  finalizeResponsesStream,
  handleResponsesEvent,
  parseResponsesSseStream,
  type ResponsesSseEvent,
  type ResponsesStreamState,
} from '../nativeResponsesSseParser';

// info 执行单个事件并收集产出分片
const drain = (
  event: ResponsesSseEvent,
  state: ResponsesStreamState,
): LanguageModelV3StreamPart[] => [...handleResponsesEvent(event, state)];

// info 从收尾分片中提取全部 tool-call（按 toolCallId 索引）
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

describe('handleResponsesEvent（工具参数分片数组拼装）', () => {
  it('多个并发函数调用参数分片交错 → 收尾一次性 join 精确', () => {
    const state = createStreamState();
    // info 两个调用交错到达参数分片（item_id + output_index 维持稳定归并）
    drain(
      {
        type: 'response.function_call_arguments.delta',
        item_id: 'fc_a',
        output_index: 0,
        delta: '{"a":',
      },
      state,
    );
    drain(
      {
        type: 'response.function_call_arguments.delta',
        item_id: 'fc_b',
        output_index: 1,
        delta: '{"b":',
      },
      state,
    );
    drain(
      { type: 'response.function_call_arguments.delta', item_id: 'fc_b', output_index: 1, delta: '2}' },
      state,
    );
    drain(
      { type: 'response.function_call_arguments.delta', item_id: 'fc_a', output_index: 0, delta: '1}' },
      state,
    );

    const calls = collectToolCalls([...finalizeResponsesStream(state)]);
    expect(calls.get('fc_a')?.input).toBe('{"a":1}');
    expect(calls.get('fc_b')?.input).toBe('{"b":2}');
  });

  it('done 事件携带完整参数 → 覆盖累计分片，输出以完整参数为准', () => {
    const state = createStreamState();
    drain(
      { type: 'response.function_call_arguments.delta', item_id: 'fc_a', output_index: 0, delta: '{"partial"' },
      state,
    );
    const doneParts = drain(
      {
        type: 'response.function_call_arguments.done',
        item_id: 'fc_a',
        output_index: 0,
        arguments: '{"full":true}',
      },
      state,
    );

    const calls = collectToolCalls(doneParts);
    expect(calls.get('fc_a')?.input).toBe('{"full":true}');
  });

  it('output_item.done 自带完整参数 → 覆盖并结束工具调用', () => {
    const state = createStreamState();
    drain(
      { type: 'response.function_call_arguments.delta', item_id: 'fc_a', output_index: 0, delta: '{"partial"' },
      state,
    );
    const doneParts = drain(
      {
        type: 'response.output_item.done',
        item: {
          type: 'function_call',
          id: 'fc_a',
          call_id: 'call_a',
          name: 'read',
          arguments: '{"path":"a.ts"}',
        },
      },
      state,
    );

    const calls = collectToolCalls(doneParts);
    expect(calls.get('call_a')).toEqual({ toolName: 'read', input: '{"path":"a.ts"}' });
  });
});

describe('parseResponsesSseStream（取消释放底层流）', () => {
  it('消费者提前结束 → 显式 cancel 底层流', async () => {
    const encoder = new TextEncoder();
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"type":"response.output_text.delta","delta":"a"}\n\n'),
        );
      },
      cancel() {
        cancelled = true;
      },
    });
    const response = { ok: true, status: 200, body, text: async () => '' } as unknown as Response;
    const iterator = parseResponsesSseStream(response)[Symbol.asyncIterator]();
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
      for await (const part of parseResponsesSseStream(response)) {
        parts.push(part);
      }
      expect(cancelSpy).toHaveBeenCalled();
      expect(parts.some((part) => part.type === 'error')).toBe(true);
    } finally {
      cancelSpy.mockRestore();
    }
  });
});
