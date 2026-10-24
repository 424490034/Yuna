/**
 * 流适配器入站变换测试（W1.5）
 *
 * 验证正文、思考与工具参数中的占位被还原，且不影响其他事件。
 */
import { streamText } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { adaptChatStream, type TextAccumulator } from '../chatStreamAdapter';

/** 用量结构 */
const USAGE = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

/** 构造含正文、思考与工具调用的流 */
function streamParts(): LanguageModelV3StreamPart[] {
  return [
    { type: 'stream-start', warnings: [] },
    { type: 'reasoning-start', id: 'r1' },
    { type: 'reasoning-delta', id: 'r1', delta: '思考 <secret:api-key:abc>' },
    { type: 'reasoning-end', id: 'r1' },
    { type: 'text-start', id: 't1' },
    { type: 'text-delta', id: 't1', delta: '正文 <secret:api-key:abc>' },
    { type: 'text-end', id: 't1' },
    { type: 'tool-call', toolCallId: 'call-1', toolName: 'lookup', input: '{"key":"<secret:api-key:abc>"}' },
    { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage: USAGE },
  ];
}

describe('adaptChatStream 入站变换', () => {
  it('只还原模型自产的正文、思考与工具参数', async () => {
    const model = new MockLanguageModelV3({
      doStream: async () => ({
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            for (const part of streamParts()) {
              controller.enqueue(part);
            }
            controller.close();
          },
        }),
      }),
    });
    const result = streamText({ model, prompt: 'ping' });
    const textAcc: TextAccumulator = { text: '' };
    const events: Array<{ type: string; [key: string]: unknown }> = [];
    for await (const event of adaptChatStream(
      result,
      { transformText: (text) => text.split('<secret:api-key:abc>').join('sk-real') },
      textAcc,
    )) {
      events.push(event as unknown as { type: string });
    }
    const text = events.find((event) => event.type === 'text-delta');
    expect(text?.content).toBe('正文 sk-real');
    const thinking = events.find((event) => event.type === 'think');
    expect(thinking?.content).toBe('思考 sk-real');
    const toolCall = events.find((event) => event.type === 'tool-call');
    expect(toolCall?.args).toEqual({ key: 'sk-real' });
    expect(textAcc.text).toBe('正文 sk-real');
  });
});
