// src/main/utils/nodeServer/server/channels/__tests__/OutboundChunkCollector.test.ts
// info 出站切分委托测试：适配器自带结构感知切分时不再被上游朴素预切分绕过

import { outboundChunkCollector } from '../OutboundChunkCollector';
import { splitOutboundMessage } from '../qq/onebot/onebotMessageSplit';
import type { ChannelAdapter, OutboundMessage, StreamChunk } from '../types';

// info 构造测试用 text-delta chunk
function textChunk(text: string): StreamChunk[] {
  return [{ type: 'text-delta', textDelta: text }];
}

// info 记录发送内容的假适配器
function makeAdapter(options: {
  maxMessageLength: number;
  split?: (text: string) => string[];
}): { adapter: ChannelAdapter; sent: string[]; splitCalls: string[] } {
  const sent: string[] = [];
  const splitCalls: string[] = [];
  const adapter = {
    channelType: 'onebot',
    capabilities: {
      supportsImage: true,
      supportsImageOutput: true,
      supportsStreaming: false,
      maxMessageLength: options.maxMessageLength,
      supportsMarkdown: true,
      supportsToolApproval: false,
      supportsFile: true,
      rateLimitPerSecond: 20,
      streamThrottleMs: 1000,
    },
    send: async (message: OutboundMessage) => {
      sent.push('text' in message.content ? message.content.text : '');
      return { externalMessageId: 'm', internalMessageId: 'i', sentAt: Date.now() };
    },
    ...(options.split
      ? {
          splitOutboundMessage: (text: string) => {
            splitCalls.push(text);
            return options.split?.(text) ?? [];
          },
        }
      : {}),
  } as unknown as ChannelAdapter;
  return { adapter, sent, splitCalls };
}

describe('OutboundChunkCollector.collectAndSend 切分委托', () => {
  it('适配器提供 splitOutboundMessage 时以其结果为准（代码块不被上游切断）', async () => {
    const text = '```ts\nconst a = 1;\n```\n尾部说明文字内容';
    const { adapter, sent, splitCalls } = makeAdapter({
      maxMessageLength: 25,
      split: (raw) => splitOutboundMessage(raw, 25),
    });

    await outboundChunkCollector.collectAndSend(textChunk(text), adapter, 'group:1');

    // info 只调用一次结构感知切分，且传入的是完整原文
    expect(splitCalls).toEqual([text]);
    // info 代码块整体保留（未被 20 字上限从中间切断）
    expect(sent[0]).toContain('```ts\nconst a = 1;\n```');
    expect(sent.join('\n')).toContain('尾部说明文字');
  });

  it('适配器未提供切分方法时保持原有朴素切分行为', async () => {
    const text = 'aaaa\nbbbb\ncccc\ndddd';
    const { adapter, sent } = makeAdapter({ maxMessageLength: 10 });

    await outboundChunkCollector.collectAndSend(textChunk(text), adapter, 'group:1');

    expect(sent.length).toBeGreaterThan(1);
    expect(sent.join('\n')).toBe(text);
    for (const part of sent) {
      expect(part.length).toBeLessThanOrEqual(10);
    }
  });
});
