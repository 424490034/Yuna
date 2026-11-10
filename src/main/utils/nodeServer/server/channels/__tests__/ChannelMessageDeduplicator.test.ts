/**
 * @jest-environment node
 */
// info 渠道消息去重器测试
// info 覆盖作用域键构造、幂等去重与仅查询不标记

import {
  buildChannelDedupeKey,
  channelMessageDeduplicator,
} from '../ChannelMessageDeduplicator';

describe('ChannelMessageDeduplicator', () => {
  afterEach(() => {
    channelMessageDeduplicator.clear();
  });

  it('去重键包含渠道、账号与消息 ID', () => {
    expect(
      buildChannelDedupeKey({
        channelType: 'qq',
        accountId: 'bot-1',
        externalMessageId: '42',
      }),
    ).toBe('qq:bot-1:42');
    // info 账号缺省时使用占位符
    expect(
      buildChannelDedupeKey({ channelType: 'qq', externalMessageId: '42' }),
    ).toBe('qq:_:42');
  });

  it('同一消息首次返回未处理，再次返回已处理', () => {
    const scope = { channelType: 'wechat', accountId: 'a1' };
    expect(channelMessageDeduplicator.checkAndMark('m1', scope)).toBe(false);
    expect(channelMessageDeduplicator.checkAndMark('m1', scope)).toBe(true);
    expect(channelMessageDeduplicator.isSeen('m1', scope)).toBe(true);
    expect(channelMessageDeduplicator.isSeen('m2', scope)).toBe(false);
  });

  it('不同账号的同 ID 消息互不误判', () => {
    const scopeA = { channelType: 'qq', accountId: 'a' };
    const scopeB = { channelType: 'qq', accountId: 'b' };
    expect(channelMessageDeduplicator.checkAndMark('same', scopeA)).toBe(false);
    expect(channelMessageDeduplicator.checkAndMark('same', scopeB)).toBe(false);
  });

  it('clear 后重新视为首次', () => {
    channelMessageDeduplicator.checkAndMark('x');
    expect(channelMessageDeduplicator.checkAndMark('x')).toBe(true);
    channelMessageDeduplicator.clear();
    expect(channelMessageDeduplicator.checkAndMark('x')).toBe(false);
  });
});
