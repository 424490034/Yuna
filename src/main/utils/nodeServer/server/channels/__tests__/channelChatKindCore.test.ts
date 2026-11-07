/**
 * channelChatKindCore 测试 — 覆盖适配器显式类型、平台元数据与兼容推断。
 */

import {
  inferChannelChatKind,
  isDirectChatKind,
  normalizeChannelChatKind,
  resolveInboundChatKind,
} from '../channelChatKindCore';

describe('normalizeChannelChatKind', () => {
  it('接受合法会话类型并归一化大小写', () => {
    expect(normalizeChannelChatKind(' DIRECT ')).toBe('direct');
    expect(normalizeChannelChatKind('group')).toBe('group');
    expect(normalizeChannelChatKind('channel')).toBe('channel');
    expect(normalizeChannelChatKind('unknown')).toBe('unknown');
  });

  it('拒绝非法值', () => {
    expect(normalizeChannelChatKind('private')).toBeNull();
    expect(normalizeChannelChatKind(1)).toBeNull();
    expect(normalizeChannelChatKind(undefined)).toBeNull();
  });
});

describe('inferChannelChatKind', () => {
  it('QQ 前缀区分私聊、群聊与频道', () => {
    expect(inferChannelChatKind('qq', 'c2c:user-1')).toBe('direct');
    expect(inferChannelChatKind('qq', 'dm:guild-1')).toBe('direct');
    expect(inferChannelChatKind('qq', 'group:group-1')).toBe('group');
    expect(inferChannelChatKind('qq', 'channel:channel-1')).toBe('channel');
    expect(inferChannelChatKind('qq', 'unknown-1')).toBe('unknown');
  });

  it('OneBot 前缀区分私聊与群聊', () => {
    expect(inferChannelChatKind('onebot', 'private:10001')).toBe('direct');
    expect(inferChannelChatKind('onebot', 'group:20002')).toBe('group');
  });

  it('Telegram 正数私聊、负数群聊', () => {
    expect(inferChannelChatKind('telegram', '10001')).toBe('direct');
    expect(inferChannelChatKind('telegram', '-10001')).toBe('group');
  });

  it('微信按私聊处理', () => {
    expect(inferChannelChatKind('wechat', 'user-1')).toBe('direct');
  });
});

describe('resolveInboundChatKind', () => {
  it('适配器显式类型优先于字符串推断', () => {
    expect(
      resolveInboundChatKind({
        channelType: 'qq',
        externalChatId: 'group:g-1',
        chatKind: 'direct',
      }),
    ).toBe('direct');
  });

  it('飞书从事件元数据读取 p2p 与 group', () => {
    expect(
      resolveInboundChatKind({
        channelType: 'feishu',
        externalChatId: 'oc_1',
        rawMetadata: { event: { message: { chat_type: 'p2p' } } },
      }),
    ).toBe('direct');
    expect(
      resolveInboundChatKind({
        channelType: 'feishu',
        externalChatId: 'oc_2',
        rawMetadata: { event: { message: { chat_type: 'group' } } },
      }),
    ).toBe('group');
  });

  it('Telegram 从原始 chat.type 读取', () => {
    expect(
      resolveInboundChatKind({
        channelType: 'telegram',
        externalChatId: '1',
        rawMetadata: { chat: { type: 'private' } },
      }),
    ).toBe('direct');
    expect(
      resolveInboundChatKind({
        channelType: 'telegram',
        externalChatId: '-1',
        rawMetadata: { chat: { type: 'supergroup' } },
      }),
    ).toBe('group');
  });
});

describe('isDirectChatKind', () => {
  it('仅 direct 为 true', () => {
    expect(isDirectChatKind('direct')).toBe(true);
    expect(isDirectChatKind('group')).toBe(false);
    expect(isDirectChatKind(null)).toBe(false);
  });
});
