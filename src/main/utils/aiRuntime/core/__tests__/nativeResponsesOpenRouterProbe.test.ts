/**
 * @jest-environment node
 */
// info OpenRouter 空完成探针测试：reasoning-only 空停回查 generation 并进入回退

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock('../../observability', () => ({
  customFetch: jest.fn(),
  isTracePreferenceEnabled: () => false,
  createHttpTraceFetch: (baseFetch: unknown) => baseFetch,
}));

import type { FetchFunction } from '@ai-sdk/provider-utils';
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import {
  inferOpenRouterDroppedOutputError,
  probeOpenRouterGeneration,
  resolveOpenRouterNativeFailure,
  shouldProbeOpenRouterGeneration,
  withOpenRouterGenerationProbe,
  type OpenRouterGenerationProbeContext,
} from '../nativeResponsesLanguageModel';

/** 构造探针上下文 */
function makeContext(fetchImpl: FetchFunction): OpenRouterGenerationProbeContext {
  return {
    isOpenRouterHost: true,
    baseUrl: 'https://openrouter.example/api/v1',
    headers: { Authorization: 'Bearer test-key' },
    fetchFn: fetchImpl,
  };
}

/** 将流 part 列表转为异步迭代器 */
async function* toStream(
  parts: LanguageModelV3StreamPart[],
): AsyncIterable<LanguageModelV3StreamPart> {
  for (const part of parts) {
    yield part;
  }
}

/** 收集流输出 */
async function collect(
  stream: AsyncIterable<LanguageModelV3StreamPart>,
): Promise<LanguageModelV3StreamPart[]> {
  const parts: LanguageModelV3StreamPart[] = [];
  for await (const part of stream) {
    parts.push(part);
  }
  return parts;
}

/** 构造空完成 finish part */
function emptyFinish(reasoningTokens: number): LanguageModelV3StreamPart {
  return {
    type: 'finish',
    usage: {
      inputTokens: { total: 100, noCache: 100, cacheRead: undefined, cacheWrite: undefined },
      outputTokens: { total: 604, text: 604 - reasoningTokens, reasoning: reasoningTokens },
    },
    finishReason: { unified: 'stop', raw: 'completed' },
  };
}

describe('OpenRouter 空完成探针门控', () => {
  it('无可见输出且无计费推理时探针', () => {
    expect(
      shouldProbeOpenRouterGeneration({
        isOpenRouterHost: true,
        finishReason: 'stop',
        hasVisibleOutput: false,
        sawReasoning: true,
        responseId: 'gen-1',
        reasoningTokens: 0,
      }),
    ).toBe(true);
  });

  it('有可见输出、已计费推理或非 OpenRouter 时不探针', () => {
    const base = {
      isOpenRouterHost: true,
      finishReason: 'stop',
      hasVisibleOutput: false,
      sawReasoning: true,
      responseId: 'gen-1',
      reasoningTokens: 0,
    };
    expect(shouldProbeOpenRouterGeneration({ ...base, hasVisibleOutput: true })).toBe(false);
    expect(shouldProbeOpenRouterGeneration({ ...base, reasoningTokens: 12 })).toBe(false);
    expect(shouldProbeOpenRouterGeneration({ ...base, isOpenRouterHost: false })).toBe(false);
  });
});

describe('OpenRouter generation 元数据解析', () => {
  it('识别 MALFORMED_RESPONSE 等原生失败，未知原因不判错', () => {
    expect(resolveOpenRouterNativeFailure('MALFORMED_RESPONSE')).toContain(
      'native_finish_reason: MALFORMED_RESPONSE',
    );
    expect(resolveOpenRouterNativeFailure('NEW_PROVIDER_REASON')).toBeUndefined();
    expect(resolveOpenRouterNativeFailure(undefined)).toBeUndefined();
  });

  it('404 且存在非推理输出用量时推断输出被丢弃', () => {
    expect(
      inferOpenRouterDroppedOutputError({
        responseId: 'gen-1',
        outputTokens: 604,
        reasoningTokens: 590,
      }),
    ).toContain('inferred MALFORMED_RESPONSE');
    expect(
      inferOpenRouterDroppedOutputError({
        responseId: 'gen-1',
        outputTokens: 590,
        reasoningTokens: 590,
      }),
    ).toBeUndefined();
  });

  it('探针读取 generation?id= 并按原生失败返回错误', async () => {
    const fetchImpl = jest.fn(async (url: string | URL | Request) => {
      expect(String(url)).toBe('https://openrouter.example/api/v1/generation?id=gen-1');
      return Response.json({
        data: { id: 'gen-1', native_finish_reason: 'MALFORMED_RESPONSE' },
      });
    }) as unknown as FetchFunction;
    const failure = await probeOpenRouterGeneration({
      context: makeContext(fetchImpl),
      responseId: 'gen-1',
      outputTokens: 604,
      reasoningTokens: 590,
    });
    expect(failure).toContain('MALFORMED_RESPONSE');
  });

  it('认证/限流等诊断失败不改判既有空停', async () => {
    const fetchImpl = jest.fn(async () => new Response('unauthorized', { status: 401 }));
    const failure = await probeOpenRouterGeneration({
      context: makeContext(fetchImpl as unknown as FetchFunction),
      responseId: 'gen-1',
    });
    expect(failure).toBeUndefined();
  });
});

describe('OpenRouter 流式空完成探针', () => {
  it('reasoning-only 空停命中原生失败时以错误 part 终止', async () => {
    const fetchImpl = jest.fn(async () =>
      Response.json({ data: { id: 'gen-1', native_finish_reason: 'MALFORMED_RESPONSE' } }),
    ) as unknown as FetchFunction;
    const parts = await collect(
      withOpenRouterGenerationProbe(
        toStream([
          { type: 'response-metadata', id: 'gen-1' },
          { type: 'reasoning-start', id: 'reasoning-0' },
          {
            type: 'reasoning-delta',
            id: 'reasoning-0',
            delta: '',
            providerMetadata: { openai: { reasoningItem: { id: 'rs_1' } } },
          } as LanguageModelV3StreamPart,
          emptyFinish(0),
        ]),
        makeContext(fetchImpl),
      ),
    );
    expect(parts.some((part) => part.type === 'error')).toBe(true);
    const finish = parts.find((part) => part.type === 'finish');
    expect(finish).toMatchObject({ finishReason: { unified: 'error' } });
  });

  it('已计费 reasoning 的空停保持原语义（不探针）', async () => {
    const fetchImpl = jest.fn();
    const parts = await collect(
      withOpenRouterGenerationProbe(
        toStream([
          { type: 'response-metadata', id: 'gen-1' },
          { type: 'reasoning-start', id: 'reasoning-0' },
          {
            type: 'reasoning-delta',
            id: 'reasoning-0',
            delta: 'thinking',
          } as LanguageModelV3StreamPart,
          emptyFinish(590),
        ]),
        makeContext(fetchImpl as unknown as FetchFunction),
      ),
    );
    expect(fetchImpl).not.toHaveBeenCalled();
    const finish = parts.find((part) => part.type === 'finish');
    expect(finish).toMatchObject({ finishReason: { unified: 'stop' } });
  });

  it('有可见正文时不回查 generation', async () => {
    const fetchImpl = jest.fn();
    const parts = await collect(
      withOpenRouterGenerationProbe(
        toStream([
          { type: 'response-metadata', id: 'gen-1' },
          { type: 'text-delta', id: 'text-0', delta: 'hello' },
          emptyFinish(0),
        ]),
        makeContext(fetchImpl as unknown as FetchFunction),
      ),
    );
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(parts.some((part) => part.type === 'error')).toBe(false);
  });
});
