/**
 * 消息条目结构化测试（W1.1）
 *
 * 覆盖：条目账本块保留、发送视图结构化投影；旧数据块解析口径由持久层原语测试承载。
 */
import type { ModelMessage } from 'ai';
import { buildContext } from '../buildContext';
import { initEntryLedger } from '../sendPathWiring';

describe('模型消息 → 条目账本', () => {
  it('保留思考、工具调用、工具结果与图片', () => {
    const messages: ModelMessage[] = [
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: '先分析' },
          { type: 'text', text: '执行中' },
          { type: 'tool-call', toolCallId: 'call-1', toolName: 'read', input: { path: 'a.ts' } },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'read',
            output: { type: 'text', value: 'ok' },
          },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: '看图' },
          { type: 'image', image: 'aGVsbG8=', mediaType: 'image/png' },
        ],
      },
    ];
    const entries = initEntryLedger(messages, 1000);
    const first = entries[0];
    expect(first.kind === 'message' ? first.blocks : undefined).toEqual([
      { type: 'thinking', text: '先分析' },
      { type: 'text', text: '执行中' },
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'read', input: { path: 'a.ts' } },
    ]);
    const second = entries[1];
    expect(second.kind === 'message' ? second.blocks : undefined).toEqual([
      {
        type: 'tool-result',
        toolCallId: 'call-1',
        toolName: 'read',
        output: { type: 'text', value: 'ok' },
      },
    ]);
    const third = entries[2];
    expect(third.kind === 'message' ? third.blocks : undefined).toEqual([
      { type: 'text', text: '看图' },
      { type: 'image', mediaType: 'image/png', data: 'aGVsbG8=' },
    ]);
  });
});

describe('条目账本 → 发送视图', () => {
  it('assistant 结构化块投影为内容分片', () => {
    const entries = initEntryLedger(
      [
        {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: '先分析' },
            { type: 'text', text: '执行中' },
            { type: 'tool-call', toolCallId: 'call-1', toolName: 'read', input: { path: 'a.ts' } },
          ],
        },
      ],
      1000,
    );
    const [message] = buildContext(entries).messages;
    expect(message.role).toBe('assistant');
    expect(Array.isArray(message.content)).toBe(true);
    expect(message.content).toEqual([
      { type: 'reasoning', text: '先分析' },
      { type: 'text', text: '执行中' },
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'read', input: { path: 'a.ts' } },
    ]);
  });

  it('工具结果投影为 tool-result 分片', () => {
    const entries = initEntryLedger(
      [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              toolName: 'read',
              output: { type: 'text', value: 'ok' },
            },
          ],
        },
      ],
      1000,
    );
    const [message] = buildContext(entries).messages;
    expect(message).toEqual({
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'read',
          output: { type: 'text', value: 'ok' },
        },
      ],
    });
  });

  it('纯文本条目仍投影为字符串正文', () => {
    const entries = initEntryLedger([{ role: 'user', content: '你好' }], 1000);
    expect(buildContext(entries).messages).toEqual([{ role: 'user', content: '你好' }]);
  });
});
