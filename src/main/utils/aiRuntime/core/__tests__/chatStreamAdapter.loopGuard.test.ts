/**
 * @jest-environment node
 */
// info 流适配器思考环分档：off 档不截断，semantic 档命中精确环即停流
import { streamText } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { adaptChatStream, type TextAccumulator } from '../chatStreamAdapter';

/** 用量结构 */
const USAGE = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

/** 构造重复正文流（触发精确后缀环） */
function repeatedTextStream(): LanguageModelV3StreamPart[] {
  return [
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: 't1' },
    { type: 'text-delta', id: 't1', delta: 'abc'.repeat(360) },
    { type: 'text-end', id: 't1' },
    { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: USAGE },
  ];
}

/** 运行适配器并收集事件类型 */
async function run(level: 'off' | 'exact' | 'semantic'): Promise<Array<{ type: string }>> {
  const model = new MockLanguageModelV3({
    doStream: async () => ({
      stream: new ReadableStream<LanguageModelV3StreamPart>({
        start(controller) {
          for (const part of repeatedTextStream()) {
            controller.enqueue(part);
          }
          controller.close();
        },
      }),
    }),
  });
  const result = streamText({ model, prompt: 'ping' });
  const textAcc: TextAccumulator = { text: '' };
  const events: Array<{ type: string }> = [];
  for await (const event of adaptChatStream(result, { loopGuardLevel: level }, textAcc)) {
    events.push(event as unknown as { type: string });
  }
  return events;
}

describe('adaptChatStream 思考环分档', () => {
  it('off 档不截断重复正文（Claude 正常推理不误杀）', async () => {
    const events = await run('off');
    expect(events.some((event) => event.type === 'error')).toBe(false);
    expect(events.some((event) => event.type === 'text-delta')).toBe(true);
  });

  it('exact 档命中精确环并产出可重试错误', async () => {
    const events = await run('exact');
    const error = events.find((event) => event.type === 'error') as
      | { type: string; retryable?: boolean }
      | undefined;
    expect(error).toBeDefined();
    expect(error?.retryable).toBe(true);
  });
});
