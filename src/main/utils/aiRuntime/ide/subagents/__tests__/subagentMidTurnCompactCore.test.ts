/** subagentMidTurnCompactCore 单测：尾部保留、文本/工具结果截断与配对结构保持。 */
import type { ModelMessage } from 'ai';
import { compressSubagentMidTurnMessages } from '../subagentMidTurnCompactCore';

describe('compressSubagentMidTurnMessages', () => {
  it('尾部消息原样保留，较早长文本被截断', () => {
    const messages = [
      { role: 'user', content: 'x'.repeat(2_000) },
      { role: 'assistant', content: 'tail-1' },
      { role: 'user', content: 'tail-2' },
    ] as ModelMessage[];
    const result = compressSubagentMidTurnMessages(messages, {
      maxTextChars: 100,
      keepRecent: 2,
    });
    expect(result.compressedCount).toBe(1);
    expect(result.savedChars).toBeGreaterThan(0);
    const head = result.messages[0];
    expect(typeof head.content).toBe('string');
    expect((head.content as string).includes('轮内压缩省略')).toBe(true);
    expect(result.messages[1]).toBe(messages[1]);
    expect(result.messages[2]).toBe(messages[2]);
  });

  it('短消息不改写，返回原数组引用', () => {
    const messages = [
      { role: 'user', content: 'short' },
      { role: 'assistant', content: 'tail' },
    ] as ModelMessage[];
    const result = compressSubagentMidTurnMessages(messages, { keepRecent: 1 });
    expect(result.compressedCount).toBe(0);
    expect(result.messages).toBe(messages);
  });

  it('tool-result 结构保持，仅截断输出文本', () => {
    const messages = [
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'c1',
            toolName: 'read',
            output: { type: 'text', value: 'y'.repeat(1_000) },
          },
        ],
      },
      { role: 'assistant', content: 'tail' },
    ] as unknown as ModelMessage[];
    const result = compressSubagentMidTurnMessages(messages, {
      maxToolChars: 50,
      keepRecent: 1,
    });
    expect(result.compressedCount).toBe(1);
    const part = (result.messages[0].content as unknown as Array<Record<string, unknown>>)[0];
    expect(part.type).toBe('tool-result');
    expect(part.toolCallId).toBe('c1');
  });
});
