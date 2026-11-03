/**
 * @jest-environment-options {"customExportConditions": ["node"]}
 */

// src/main/utils/nodeServer/server/channels/qq/onebot/__tests__/OneBotAdapter.test.ts
// info OneBot 适配器测试：配置解析、入站帧映射（WS 服务端以注入替身承载，类行为由冒烟脚本覆盖）

import { parseInboundToMessage, parseOneBotConfig } from '../../OneBotAdapter';
import { extractForwardIds } from '../onebotAdapterCore';
import type { OneBotEventFrame } from '../onebotProtocol';

// info 构造最小渠道配置
function makeConfig(custom: Record<string, string> = {}) {
  return {
    channelType: 'onebot',
    accountId: 'acc-1',
    enabled: true,
    custom,
  };
}

describe('parseOneBotConfig', () => {
  it('默认值归一（端口 6700 / 仅 @ 触发 true）', () => {
    const config = parseOneBotConfig(makeConfig({ onebot_config: JSON.stringify({}) }));
    expect(config.port).toBe(6700);
    expect(config.replyOnlyWhenMentioned).toBe(true);
    expect(config.allowUsers).toEqual([]);
    expect(config.allowGroups).toEqual([]);
  });

  it('字段完整解析', () => {
    const config = parseOneBotConfig(makeConfig({
      onebot_config: JSON.stringify({
        port: 6701,
        accessToken: 't',
        allowUsers: ['111'],
        allowGroups: ['67890'],
        replyOnlyWhenMentioned: false,
        mentionAliases: ['小助手'],
        ownerIds: ['1'],
        adminIds: ['2'],
      }),
    }));
    expect(config.port).toBe(6701);
    expect(config.accessToken).toBe('t');
    expect(config.ownerIds).toEqual(['1']);
  });

  it('非法 JSON 抛可读错误', () => {
    expect(() => parseOneBotConfig(makeConfig({ onebot_config: '{bad' }))).toThrow('onebot_config');
  });

  it('缺失 onebot_config 抛可读错误', () => {
    expect(() => parseOneBotConfig(makeConfig())).toThrow('onebot_config');
  });

  it('语音入站默认关闭且档位默认 base', () => {
    const config = parseOneBotConfig(makeConfig({ onebot_config: JSON.stringify({}) }));
    expect(config.voiceInputEnabled).toBe(false);
    expect(config.voiceSttTier).toBe('base');
  });

  it('语音入站开关与档位可显式配置', () => {
    const config = parseOneBotConfig(makeConfig({
      onebot_config: JSON.stringify({ voiceInputEnabled: true, voiceSttTier: 'small' }),
    }));
    expect(config.voiceInputEnabled).toBe(true);
    expect(config.voiceSttTier).toBe('small');
  });
});

describe('入站帧 → InboundMessage 映射', () => {
  it('群消息映射 group: 前缀与群名片', () => {
    const frame: OneBotEventFrame = {
      post_type: 'message',
      message_type: 'group',
      message_id: 11,
      user_id: 222,
      group_id: 67890,
      message: [{ type: 'text', data: { text: '群消息' } }],
      sender: { card: '群名片', nickname: '昵称' },
      time: 1,
    };
    const message = parseInboundToMessage(frame);
    expect(message?.externalChatId).toBe('group:67890');
    expect(message?.externalUserId).toBe('222');
    expect(message?.senderName).toBe('群名片');
    expect(message?.parts[0]).toEqual({ type: 'text', text: '群消息' });
    expect(message?.channelType).toBe('onebot');
  });

  it('图片段映射为 image part', () => {
    const frame: OneBotEventFrame = {
      post_type: 'message',
      message_type: 'private',
      message_id: 12,
      user_id: 333,
      message: [
        { type: 'text', data: { text: '看图' } },
        { type: 'image', data: { url: 'http://x/a.png' } },
      ],
      time: 1,
    };
    const message = parseInboundToMessage(frame);
    expect(message?.externalChatId).toBe('private:333');
    expect(message?.parts).toEqual([
      { type: 'text', text: '看图' },
      { type: 'image', url: 'http://x/a.png' },
    ]);
  });

  it('无文本且无图片返回 null', () => {
    const frame: OneBotEventFrame = {
      post_type: 'message',
      message_type: 'private',
      message_id: 13,
      user_id: 1,
      message: [{ type: 'face', data: { id: 1 } }],
      time: 1,
    };
    expect(parseInboundToMessage(frame)).toBeNull();
  });

  it('缺 message_id 返回 null（不再产出 undefined 外部消息 id）', () => {
    const frame = {
      post_type: 'message',
      message_type: 'private',
      user_id: 1,
      message: [{ type: 'text', data: { text: 'hi' } }],
      time: 1,
    } as unknown as OneBotEventFrame;
    expect(parseInboundToMessage(frame)).toBeNull();
  });
});

describe('合并转发段识别与展开注入', () => {
  it('提取 forward 段的字符串 id', () => {
    expect(
      extractForwardIds([
        { type: 'text', data: { text: '前缀' } },
        { type: 'forward', data: { id: 'fid-1' } },
        { type: 'forward', data: {} },
      ]),
    ).toEqual(['fid-1']);
  });

  it('纯转发消息（仅 forward 段）不返回 null', () => {
    const frame: OneBotEventFrame = {
      post_type: 'message',
      message_type: 'private',
      message_id: 14,
      user_id: 1,
      message: [{ type: 'forward', data: { id: 'fid-1' } }],
      time: 1,
    };
    expect(parseInboundToMessage(frame)).not.toBeNull();
  });

  it('注入 forwardText 时作为正文并入且置于常规内容之前', () => {
    const frame: OneBotEventFrame = {
      post_type: 'message',
      message_type: 'private',
      message_id: 15,
      user_id: 1,
      message: [
        { type: 'text', data: { text: '请看转发' } },
        { type: 'forward', data: { id: 'fid-1' } },
      ],
      time: 1,
    };
    const message = parseInboundToMessage(frame, { forwardText: 'Alice: 转发内容' });
    expect(message?.parts).toEqual([
      { type: 'text', text: 'Alice: 转发内容' },
      { type: 'text', text: '请看转发' },
    ]);
  });
});

describe('语音段入站映射', () => {
  it('仅 record 段的消息不返回 null，并注入语音提示文本', () => {
    const frame: OneBotEventFrame = {
      post_type: 'message',
      message_type: 'private',
      message_id: 31,
      user_id: 1,
      message: [{ type: 'record', data: { url: 'https://x/a.amr' } }],
      time: 1,
    };
    const message = parseInboundToMessage(frame, { voiceText: '[语音] 你好' });
    expect(message).not.toBeNull();
    expect(message?.parts).toEqual([{ type: 'text', text: '[语音] 你好' }]);
  });

  it('文本与语音共存时按文本在前、语音在后的顺序组装', () => {
    const frame: OneBotEventFrame = {
      post_type: 'message',
      message_type: 'private',
      message_id: 32,
      user_id: 1,
      message: [
        { type: 'record', data: { url: 'https://x/a.amr' } },
        { type: 'text', data: { text: '看这个' } },
      ],
      time: 1,
    };
    const message = parseInboundToMessage(frame, { voiceText: '[语音] 转写内容' });
    expect(message?.parts).toEqual([
      { type: 'text', text: '看这个' },
      { type: 'text', text: '[语音] 转写内容' },
    ]);
  });
});

describe('群聊前导 mention 剥离', () => {
  const groupFrame = (text: string): OneBotEventFrame => ({
    post_type: 'message',
    message_type: 'group',
    message_id: 21,
    user_id: 222,
    group_id: 67890,
    message: [{ type: 'text', data: { text } }],
    time: 1,
  });

  it('@10000 /help → text 以 /help 开头', () => {
    const message = parseInboundToMessage(groupFrame('@10000 /help'), {
      stripLeadingMentions: { selfId: '10000', aliases: [] },
    });
    expect(message?.parts[0]).toEqual({ type: 'text', text: '/help' });
  });

  it('别名 小助手 /new → text 为 /new', () => {
    const message = parseInboundToMessage(groupFrame('小助手 /new'), {
      stripLeadingMentions: { selfId: '10000', aliases: ['小助手'] },
    });
    expect(message?.parts[0]).toEqual({ type: 'text', text: '/new' });
  });

  it('连续 mention 占位全部剥离', () => {
    const message = parseInboundToMessage(groupFrame('@10000 @全体成员 /whoami'), {
      stripLeadingMentions: { selfId: '10000', aliases: [] },
    });
    expect(message?.parts[0]).toEqual({ type: 'text', text: '/whoami' });
  });

  it('正文中间的 @ 不剥离', () => {
    const message = parseInboundToMessage(groupFrame('请 @10000 看这条'), {
      stripLeadingMentions: { selfId: '10000', aliases: [] },
    });
    expect(message?.parts[0]).toEqual({ type: 'text', text: '请 @10000 看这条' });
  });
});
