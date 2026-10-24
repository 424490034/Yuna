/**
 * 消息条目结构化测试（W1.1）
 *
 * 覆盖：旧字符串迁移为文本块、五类块往返、发送视图结构化投影。
 */
import type { ModelMessage } from 'ai';
import { buildContext } from '../buildContext';
import { migrateContextEntry } from '../migration';
import { textOfBlocks } from '../messageBlocks';
import { initEntryLedger } from '../sendPathWiring';
import type { MessageContentBlock } from '../types';

/** 五类块样例 */
const SAMPLE_BLOCKS: MessageContentBlock[] = [
  { type: 'thinking', text: '先分析', signature: 'sig-1' },
  { type: 'text', text: '执行中' },
  { type: 'tool-call', toolCallId: 'call-1', toolName: 'read', input: { path: 'a.ts' } },
  { type: 'tool-result', toolCallId: 'call-1', toolName: 'read', output: { type: 'text', value: 'ok' } },
  { type: 'image', mediaType: 'image/png', data: 'aGVsbG8=' },
];

describe('旧数据迁移', () => {
  it('纯字符串投影为单个文本块', () => {
    const entry = migrateContextEntry({
      id: 'e1',
      timestamp: 1,
      kind: 'message',
      role: 'user',
      content: '你好',
    });
    expect(entry).toMatchObject({ kind: 'message', content: '你好' });
    expect(entry?.kind === 'message' ? entry.blocks : undefined).toEqual([{ type: 'text', text: '你好' }]);
  });

  it('结构化块往返不丢失', () => {
    const entry = migrateContextEntry({
      id: 'e2',
      timestamp: 2,
      kind: 'message',
      role: 'assistant',
      content: textOfBlocks(SAMPLE_BLOCKS),
      blocks: SAMPLE_BLOCKS,
    });
    expect(entry?.kind === 'message' ? entry.blocks : undefined).toEqual(SAMPLE_BLOCKS);
  });

  it('非法块被丢弃但正文保留', () => {
    const entry = migrateContextEntry({
      id: 'e3',
      timestamp: 3,
      kind: 'message',
      role: 'assistant',
      content: '正文',
      blocks: [{ type: 'unknown' }, { type: 'text', text: '保留' }],
    });
    expect(entry?.kind === 'message' ? entry.blocks : undefined).toEqual([{ type: 'text', text: '保留' }]);
    expect(entry?.kind === 'message' ? entry.content : undefined).toBe('正文');
  });
});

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
