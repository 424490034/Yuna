/**
 * ChannelAttachmentTurnBridge 测试：引用转轮次文本、无引用时回落既有降级。
 */

import {
  ingestChannelAttachmentsForTurn,
  readChannelAttachmentRefs,
} from '../ChannelAttachmentTurnBridge';
import type { InboundMessage } from '../types';

/** 构造入站消息 */
function makeMessage(rawMetadata?: Record<string, unknown>): InboundMessage {
  return {
    channelType: 'telegram',
    externalChatId: 'chat-1',
    externalMessageId: 'msg-1',
    externalUserId: 'user-1',
    parts: [{ type: 'text', text: '看图' }],
    receivedAt: 1,
    rawMetadata,
  };
}

describe('ChannelAttachmentTurnBridge', () => {
  it('把附件引用转换为本地路径文本', async () => {
    const text = await ingestChannelAttachmentsForTurn(
      makeMessage({
        channelAttachments: [
          { kind: 'image_ref', relPath: '.yuna/ide-attachments/a.png', sha256: 'abc' },
          { kind: 'file_ref', relPath: '.yuna/ide-attachments/b.pdf' },
        ],
      }),
    );

    expect(text).toContain('[图片附件: .yuna/ide-attachments/a.png]');
    expect(text).toContain('[文件附件: .yuna/ide-attachments/b.pdf]');
  });

  it('无引用时返回 null，保留执行器文本降级', async () => {
    await expect(ingestChannelAttachmentsForTurn(makeMessage())).resolves.toBeNull();
    expect(readChannelAttachmentRefs({ channelAttachments: [{ bad: true }] })).toEqual([]);
  });

  it('忽略损坏的引用数据', async () => {
    const text = await ingestChannelAttachmentsForTurn(
      makeMessage({ channelAttachments: [{ kind: 'image_ref', relPath: 1 }] }),
    );
    expect(text).toBeNull();
  });
});
