/**
 * bedrockStreamGuardCore 单测：messageStop 终点判定、截断失败、内容保留与 raw 隐藏。
 */
import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3StreamPart,
} from '@ai-sdk/provider';
import {
  BEDROCK_INCOMPLETE_STREAM_CODE,
  guardBedrockConverseStream,
  isBedrockMessageStopRawValue,
  withBedrockStreamGuard,
} from '../bedrockStreamGuardCore';

/** 构造仅关注流式入口的测试模型 */
function makeModel(
  parts: LanguageModelV3StreamPart[],
  onStream?: (options: LanguageModelV3CallOptions) => void,
): LanguageModelV3 {
  return {
    specificationVersion: 'v3',
    provider: 'bedrock',
    modelId: 'test-model',
    supportedUrls: {},
    doGenerate: async () => ({
      content: [],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: {
        inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 0, text: 0, reasoning: 0 },
      },
      warnings: [],
    }),
    async doStream(options: LanguageModelV3CallOptions) {
      onStream?.(options);
      return {
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            for (const part of parts) {
              controller.enqueue(part);
            }
            controller.close();
          },
        }),
      };
    },
  };
}

/** 构造文本增量 part */
function textDelta(delta: string): LanguageModelV3StreamPart {
  return { type: 'text-delta', id: '0', delta };
}

/** 构造 finish part */
function finishPart(unified: 'stop' | 'other' | 'error'): LanguageModelV3StreamPart {
  return {
    type: 'finish',
    usage: {
      inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 0, text: 0, reasoning: 0 },
    },
    finishReason: { unified, raw: unified },
  };
}

/** 收集流内所有 part（错误向上抛出） */
async function collect(stream: ReadableStream<LanguageModelV3StreamPart>): Promise<LanguageModelV3StreamPart[]> {
  const parts: LanguageModelV3StreamPart[] = [];
  const reader = stream.getReader();
  let reading = true;
  while (reading) {
    const { done, value } = await reader.read();
    if (done) {
      reading = false;
      continue;
    }
    parts.push(value);
  }
  return parts;
}

describe('isBedrockMessageStopRawValue', () => {
  it('识别 messageStop 事件并排除其他事件', () => {
    expect(isBedrockMessageStopRawValue({ messageStop: { stopReason: 'end_turn' } })).toBe(true);
    expect(isBedrockMessageStopRawValue({ contentBlockDelta: {} })).toBe(false);
    expect(isBedrockMessageStopRawValue(null)).toBe(false);
    expect(isBedrockMessageStopRawValue(['messageStop'])).toBe(false);
  });
});

describe('guardBedrockConverseStream', () => {
  it('未收到 messageStop 即结束：抛出可重试断流错误并保留已产出内容', async () => {
    const received: LanguageModelV3StreamPart[] = [];
    const stream = guardBedrockConverseStream(
      (async function* () {
        yield { type: 'text-start', id: '0' } as LanguageModelV3StreamPart;
        yield textDelta('Writing it now.');
        yield { type: 'raw', rawValue: { contentBlockDelta: { delta: { text: 'Writing' } } } } as LanguageModelV3StreamPart;
        yield { type: 'text-end', id: '0' } as LanguageModelV3StreamPart;
        yield finishPart('other');
      })(),
    );
    let error: unknown;
    try {
      for await (const part of stream) {
        received.push(part);
      }
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(Error);
    expect((error as { code?: string }).code).toBe(BEDROCK_INCOMPLETE_STREAM_CODE);
    expect((error as { retryable?: boolean }).retryable).toBe(true);
    expect((error as Error).message).toMatch(/stream closed before a terminal response event/);
    // info 已产出文本保留，finish 不被放行为成功终态
    expect(received).toContainEqual(textDelta('Writing it now.'));
    expect(received.some((part) => part.type === 'finish')).toBe(false);
  });

  it('收到 messageStop 后正常结束，不放行 raw part', async () => {
    const parts: LanguageModelV3StreamPart[] = [];
    for await (const part of guardBedrockConverseStream(
      (async function* () {
        yield { type: 'text-delta', id: '0', delta: 'Done.' } as LanguageModelV3StreamPart;
        yield { type: 'raw', rawValue: { messageStop: { stopReason: 'end_turn' } } } as LanguageModelV3StreamPart;
        yield finishPart('stop');
      })(),
    )) {
      parts.push(part);
    }
    expect(parts).toEqual([{ type: 'text-delta', id: '0', delta: 'Done.' }, finishPart('stop')]);
  });

  it('messageStop 已到但缺少尾部 finish 时保持成功', async () => {
    const parts: LanguageModelV3StreamPart[] = [];
    for await (const part of guardBedrockConverseStream(
      (async function* () {
        yield { type: 'text-delta', id: '0', delta: 'Done.' } as LanguageModelV3StreamPart;
        yield { type: 'raw', rawValue: { messageStop: { stopReason: 'end_turn' } } } as LanguageModelV3StreamPart;
      })(),
    )) {
      parts.push(part);
    }
    expect(parts).toEqual([{ type: 'text-delta', id: '0', delta: 'Done.' }]);
  });

  it('显式错误事件不被断流判定覆盖', async () => {
    const parts: LanguageModelV3StreamPart[] = [];
    for await (const part of guardBedrockConverseStream(
      (async function* () {
        yield { type: 'error', error: new Error('throttled') } as LanguageModelV3StreamPart;
        yield finishPart('error');
      })(),
    )) {
      parts.push(part);
    }
    expect(parts.map((part) => part.type)).toEqual(['error', 'finish']);
  });
});

describe('withBedrockStreamGuard', () => {
  it('流式调用开启 raw 采集并保留其他调用透传', async () => {
    const seenOptions: LanguageModelV3CallOptions[] = [];
    const model = withBedrockStreamGuard(
      makeModel(
        [
          { type: 'raw', rawValue: { messageStop: { stopReason: 'end_turn' } } } as LanguageModelV3StreamPart,
          finishPart('stop'),
        ],
        (options) => seenOptions.push(options),
      ),
    );
    const result = await model.doStream({ prompt: [] });
    await collect(result.stream);
    expect(seenOptions[0]?.includeRawChunks).toBe(true);

    const generated = await model.doGenerate({ prompt: [] });
    expect(generated.finishReason.unified).toBe('stop');
  });

  it('模型包装后截断流仍以可重试错误结束', async () => {
    const model = withBedrockStreamGuard(makeModel([textDelta('partial'), finishPart('other')]));
    const result = await model.doStream({ prompt: [] });
    await expect(collect(result.stream)).rejects.toMatchObject({
      code: BEDROCK_INCOMPLETE_STREAM_CODE,
      retryable: true,
    });
  });
});
