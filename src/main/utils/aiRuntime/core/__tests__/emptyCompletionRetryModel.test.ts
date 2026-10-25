/**
 * @jest-environment node
 */
// info 空完成重试模型包装测试：空完成重放、提交后不重试、中止不重试
import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3StreamPart,
} from '@ai-sdk/provider';
import { withEmptyCompletionRetryModel } from '../emptyCompletionRetryModel';

// info 构造流式结果（把事件一次性写入流）
function streamOf(parts: LanguageModelV3StreamPart[]): ReadableStream<LanguageModelV3StreamPart> {
  return new ReadableStream<LanguageModelV3StreamPart>({
    start(controller) {
      for (const part of parts) {
        controller.enqueue(part);
      }
      controller.close();
    },
  });
}

// info 空完成事件序列（仅 start + finish，无可见内容）
function emptyParts(): LanguageModelV3StreamPart[] {
  return [
    { type: 'stream-start', warnings: [] },
    {
      type: 'finish',
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 0, text: 0, reasoning: 0 },
      },
    },
  ];
}

// info 有文本内容的事件序列
function contentParts(text: string): LanguageModelV3StreamPart[] {
  return [
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: 't1' },
    { type: 'text-delta', id: 't1', delta: text },
    { type: 'text-end', id: 't1' },
    {
      type: 'finish',
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 1, text: 1, reasoning: 0 },
      },
    },
  ];
}

// info 构造假模型：按次序返回预置事件序列并记录调用次数
function makeModel(sequences: LanguageModelV3StreamPart[][]): {
  model: LanguageModelV3;
  calls: () => number;
} {
  let calls = 0;
  const model: LanguageModelV3 = {
    specificationVersion: 'v3',
    provider: 'test',
    modelId: 'test-model',
    supportedUrls: {},
    doGenerate: async () => {
      throw new Error('doGenerate not used');
    },
    doStream: async () => {
      const parts = sequences[Math.min(calls, sequences.length - 1)];
      calls += 1;
      return { stream: streamOf(parts) };
    },
  };
  return { model, calls: () => calls };
}

// info 收集流内全部事件
async function drain(stream: ReadableStream<LanguageModelV3StreamPart>): Promise<LanguageModelV3StreamPart[]> {
  const reader = stream.getReader();
  const parts: LanguageModelV3StreamPart[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
  }
  return parts;
}

const callOptions = {} as LanguageModelV3CallOptions;

describe('withEmptyCompletionRetryModel', () => {
  it('空完成后重放请求并只交付最终有内容的一路', async () => {
    const { model, calls } = makeModel([emptyParts(), contentParts('hello')]);
    const wrapped = withEmptyCompletionRetryModel(model, {
      retryDelayMs: () => 0,
    });

    const result = await wrapped.doStream(callOptions);
    const parts = await drain(result.stream);

    expect(calls()).toBe(2);
    expect(parts.filter((part) => part.type === 'text-delta')).toHaveLength(1);
    expect(
      parts.filter((part) => part.type === 'text-delta').map((part) => (part as { delta: string }).delta),
    ).toEqual(['hello']);
    expect(parts.at(-1)?.type).toBe('finish');
    // info 丢弃的尝试不得泄漏其 stream-start
    expect(parts.filter((part) => part.type === 'stream-start')).toHaveLength(1);
  });

  it('已有可见内容时不重试', async () => {
    const { model, calls } = makeModel([contentParts('ok')]);
    const wrapped = withEmptyCompletionRetryModel(model, {
      retryDelayMs: () => 0,
    });

    const result = await wrapped.doStream(callOptions);
    const parts = await drain(result.stream);

    expect(calls()).toBe(1);
    expect(parts.filter((part) => part.type === 'text-delta')).toHaveLength(1);
  });

  it('acceptEmptyResponse 开启时保留空完成', async () => {
    const { model, calls } = makeModel([emptyParts()]);
    const wrapped = withEmptyCompletionRetryModel(model, {
      retryDelayMs: () => 0,
      acceptEmptyResponse: true,
    });

    const result = await wrapped.doStream(callOptions);
    const parts = await drain(result.stream);

    expect(calls()).toBe(1);
    expect(parts.at(-1)?.type).toBe('finish');
  });

  it('达到重试上限后交付最后一次空完成', async () => {
    const { model, calls } = makeModel([emptyParts(), emptyParts(), emptyParts()]);
    const wrapped = withEmptyCompletionRetryModel(model, {
      retryDelayMs: () => 0,
      maxRetries: 1,
    });

    const result = await wrapped.doStream(callOptions);
    await drain(result.stream);

    expect(calls()).toBe(2);
  });

  it('已中止的请求不重试', async () => {
    const controller = new AbortController();
    controller.abort('user-cancelled');
    const { model, calls } = makeModel([emptyParts(), contentParts('hello')]);
    const wrapped = withEmptyCompletionRetryModel(model, {
      retryDelayMs: () => 0,
      signal: controller.signal,
    });

    const result = await wrapped.doStream(callOptions);
    await drain(result.stream);

    expect(calls()).toBe(1);
  });
});
