/**
 * ChannelMessageHandler 测试：附件引用注入、失败降级与统一 ingress 接线。
 */

import { ChannelMessageHandler } from '../ChannelMessageHandler';
import { ChannelIngressCore } from '../ChannelIngressCore';
import type { ChannelAttachmentIngestor } from '../ChannelAttachmentIngestor';
import type { ChannelAdapter, InboundMessage } from '../types';
import { TELEGRAM_CAPABILITY } from '../types';

/** 构造最小适配器 */
function makeAdapter(): ChannelAdapter & { emitInbound: jest.Mock } {
  return {
    channelType: 'telegram',
    capabilities: TELEGRAM_CAPABILITY,
    send: jest.fn(async () => ({
      externalMessageId: 'sent',
      internalMessageId: 'sent',
      sentAt: 1,
    })),
    emitInbound: jest.fn(async () => {}),
  } as unknown as ChannelAdapter & { emitInbound: jest.Mock };
}

/** 构造入站消息 */
function makeMessage(parts: InboundMessage['parts']): InboundMessage {
  return {
    channelType: 'telegram',
    externalChatId: 'chat-1',
    externalMessageId: `msg-${Math.random()}`,
    externalUserId: 'user-1',
    senderName: 'Tester',
    parts,
    receivedAt: 1,
  };
}

/** 内存去重器 */
function createDeduplicator(): { checkAndMark(key: string): boolean } {
  const seen = new Set<string>();
  return {
    checkAndMark(key: string): boolean {
      if (seen.has(key)) return true;
      seen.add(key);
      return false;
    },
  };
}

/** 构造处理器 */
function makeHandler(
  ingestor: ChannelAttachmentIngestor,
): ChannelMessageHandler {
  return new ChannelMessageHandler({
    ingress: new ChannelIngressCore({
      batchDelayMs: 1,
      deduplicator: createDeduplicator(),
      commandExecutor: async () => false,
    }),
    ingestor,
  });
}

describe('ChannelMessageHandler 附件摄取', () => {
  it('图片引用写入 rawMetadata 且不写入 base64', async () => {
    const adapter = makeAdapter();
    const ingestMany = jest.fn(async () => [
      { kind: 'image_ref' as const, relPath: '.yuna/ide-attachments/cat.png', sha256: 'abc' },
    ]);
    const handler = makeHandler({ ingestMany } as unknown as ChannelAttachmentIngestor);

    await handler.handleIncoming(
      adapter,
      makeMessage([
        { type: 'text', text: '看这个' },
        { type: 'image', url: 'https://cdn.example.com/cat.png', mimeType: 'image/png' },
      ]),
      'acc-1',
    );

    expect(ingestMany).toHaveBeenCalledTimes(1);
    const emitted = adapter.emitInbound.mock.calls[0][0] as InboundMessage;
    expect(emitted.rawMetadata?.channelAttachments).toEqual([
      { kind: 'image_ref', relPath: '.yuna/ide-attachments/cat.png', sha256: 'abc' },
    ]);
    expect(JSON.stringify(emitted)).not.toContain('base64');
    expect(emitted.parts[0]).toMatchObject({ type: 'text' });
    expect(emitted.parts).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'image' })]),
    );
  });

  it('附件下载失败降级为文本并继续分发', async () => {
    const adapter = makeAdapter();
    const ingestMany = jest.fn(async () => [
      { kind: 'text' as const, text: '[附件下载失败: cat.png]' },
    ]);
    const handler = makeHandler({ ingestMany } as unknown as ChannelAttachmentIngestor);

    await handler.handleIncoming(
      adapter,
      makeMessage([
        { type: 'text', text: '看这个' },
        { type: 'image', url: 'https://cdn.example.com/cat.png' },
      ]),
      'acc-1',
    );

    const emitted = adapter.emitInbound.mock.calls[0][0] as InboundMessage;
    expect(emitted.parts[0].type).toBe('text');
    expect(JSON.stringify(emitted.parts)).toContain('[附件下载失败: cat.png]');
    expect(emitted.rawMetadata?.channelAttachments).toBeUndefined();
  });

  it('重复消息在 ingress 层被丢弃', async () => {
    const adapter = makeAdapter();
    const ingestMany = jest.fn(async () => []);
    const handler = makeHandler({ ingestMany } as unknown as ChannelAttachmentIngestor);
    const message = makeMessage([{ type: 'text', text: '你好' }]);

    await handler.handleIncoming(adapter, message, 'acc-1');
    await handler.handleIncoming(adapter, message, 'acc-1');

    expect(adapter.emitInbound).toHaveBeenCalledTimes(1);
  });
});
