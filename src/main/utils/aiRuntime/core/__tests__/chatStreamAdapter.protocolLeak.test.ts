/** 流适配器协议泄漏过滤：正文增量跨 chunk 剥离 DSML/控制标记，并回调泄漏观测。 */
import { streamText } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { adaptChatStream, type TextAccumulator } from '../chatStreamAdapter';

/** 最小用量结构 */
const USAGE = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

/** 构造按给定片段拆分的正文流 */
function buildStream(chunks: string[]): MockLanguageModelV3 {
  return new MockLanguageModelV3({
    doStream: async () => ({
      stream: new ReadableStream<LanguageModelV3StreamPart>({
        start(controller) {
          controller.enqueue({ type: 'stream-start', warnings: [] });
          controller.enqueue({ type: 'text-start', id: 't1' });
          for (const delta of chunks) {
            controller.enqueue({ type: 'text-delta', id: 't1', delta });
          }
          controller.enqueue({ type: 'text-end', id: 't1' });
          controller.enqueue({
            type: 'finish',
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: USAGE,
          });
          controller.close();
        },
      }),
    }),
  });
}

describe('adaptChatStream 协议泄漏过滤', () => {
  it('跨 chunk 剥离 DSML 调用块，展示与累加器均为可见正文', async () => {
    const chunks = [
      '<\uFF5Cbegin_of_sentence\uFF5C>前文',
      '<\uFF5CDSML\uFF5C',
      'calls> <\uFF5CDSML\uFF5Cinvoke name="bash">',
      '<\uFF5CDSML\uFF5Cparameter name="command">pwd</\uFF5CDSML\uFF5Cparameter>',
      '</\uFF5CDSML\uFF5Cinvoke> </\uFF5CDSML\uFF5Ccalls>后文',
    ];
    const result = streamText({ model: buildStream(chunks), prompt: 'ping' });
    const textAcc: TextAccumulator = { text: '' };
    const events: Array<{ type: string; content?: string }> = [];
    const leaks: string[] = [];
    for await (const event of adaptChatStream(
      result,
      { onProtocolLeak: (kind) => leaks.push(kind) },
      textAcc,
    )) {
      events.push(event as { type: string; content?: string });
    }
    const text = events
      .filter((event) => event.type === 'text-delta')
      .map((event) => event.content ?? '')
      .join('');
    expect(text).toBe('前文后文');
    expect(textAcc.text).toBe('前文后文');
    expect(leaks).toContain('control-token');
    expect(leaks).toContain('dsml-block');
  });
});
