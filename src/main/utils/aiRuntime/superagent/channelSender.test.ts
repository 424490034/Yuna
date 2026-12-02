// info 会话键反向解析单测：渠道地址还原与不可达判定

import { createChannelSender, parseChannelAddress } from './channelSender';
import { ChannelSendError } from './outboxCore';
import type { ReplyReceipt } from './domainStore';

/** 造一条回执 */
const receiptOf = (conversation: string): ReplyReceipt => ({
  id: 'R-1',
  conversation,
  purpose: 'acknowledgement',
  text: '已接单',
  seq: 1,
  status: 'waiting',
  attempts: 0,
  at: 1,
});

describe('会话键反向解析', () => {
  it('解析渠道会话键', () => {
    expect(parseChannelAddress('channel:feishu:acc1:chat-9')).toEqual({
      type: 'feishu',
      account: 'acc1',
      chat: 'chat-9',
    });
  });

  it('带话题的会话键保留话题', () => {
    expect(parseChannelAddress('channel:feishu:acc1:chat-9:topic-2')).toEqual({
      type: 'feishu',
      account: 'acc1',
      chat: 'chat-9',
      topic: 'topic-2',
    });
  });

  it('非渠道键返回 undefined', () => {
    expect(parseChannelAddress('github:pr:acme/web:238')).toBeUndefined();
    expect(parseChannelAddress('ide:thread:t1')).toBeUndefined();
    expect(parseChannelAddress('channel:feishu')).toBeUndefined();
  });
});

describe('真实发送端口', () => {
  it('解析成功时调用适配器发送', async () => {
    /** 已发送消息 */
    const sent: unknown[] = [];
    const sender = createChannelSender((type, account) =>
      type === 'feishu' && account === 'acc1'
        ? {
            async send(message: unknown): Promise<void> {
              sent.push(message);
            },
          }
        : undefined,
    );
    await sender.send(receiptOf('channel:feishu:acc1:chat-9'));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      channelType: 'feishu',
      externalChatId: 'chat-9',
      content: { type: 'text', text: '已接单' },
    });
  });

  it('适配器未启动时按确定性不可达抛错', async () => {
    const sender = createChannelSender(() => undefined);
    await expect(sender.send(receiptOf('channel:feishu:acc1:chat-9'))).rejects.toBeInstanceOf(
      ChannelSendError,
    );
  });

  it('非渠道会话按确定性不可达抛错', async () => {
    const sender = createChannelSender(() => ({ async send(): Promise<void> {} }));
    await expect(sender.send(receiptOf('github:pr:acme/web:238'))).rejects.toBeInstanceOf(
      ChannelSendError,
    );
  });
});
