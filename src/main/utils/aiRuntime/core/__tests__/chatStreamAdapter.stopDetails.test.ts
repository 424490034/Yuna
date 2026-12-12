/**
 * 流适配器错误结束明细透出测试（P0-03）
 *
 * 验证 provider 错误（含 cause 链上的结束明细）转成流错误事件时携带 stopDetails，
 * 供回合重试层识别 reasoning_extraction 拒答。
 */
import { streamText } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { adaptChatStream, type TextAccumulator } from '../chatStreamAdapter';
import { AiRuntimeError } from '../types';

/** 用量结构 */
const USAGE = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
};

describe('adaptChatStream 错误结束明细透出', () => {
  it('错误 cause 链上的 reasoning_extraction 明细随错误事件透出', async () => {
    // info 外层分类错误把上游原始错误包在 cause 中，结束明细只挂在底层错误
    const upstream = new AiRuntimeError(
      'AIRUNTIME_CONTENT_BLOCKED',
      '内容被安全策略拦截',
      undefined,
      false,
      400,
      undefined,
      { stopDetails: { type: 'refusal', category: 'reasoning_extraction' } },
    );
    const model = new MockLanguageModelV3({
      doStream: async () => ({
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'error', error: upstream });
            controller.enqueue({
              type: 'finish',
              finishReason: { unified: 'error', raw: 'error' },
              usage: USAGE,
            });
            controller.close();
          },
        }),
      }),
    });
    const result = streamText({ model, prompt: 'ping' });
    const textAcc: TextAccumulator = { text: '' };
    const events: Array<{ type: string; stopDetails?: unknown }> = [];
    for await (const event of adaptChatStream(result, {}, textAcc)) {
      events.push(event as unknown as { type: string; stopDetails?: unknown });
    }
    const errorEvent = events.find((event) => event.type === 'error');
    expect(errorEvent?.stopDetails).toEqual({
      type: 'refusal',
      category: 'reasoning_extraction',
    });
  });
});
