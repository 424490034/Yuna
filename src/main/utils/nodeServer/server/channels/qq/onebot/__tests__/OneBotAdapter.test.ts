/**
 * @jest-environment-options {"customExportConditions": ["node"]}
 */

// src/main/utils/nodeServer/server/channels/qq/onebot/__tests__/OneBotAdapter.test.ts
// info OneBot 适配器测试：配置解析、入站帧映射（WS 服务端以注入替身承载，类行为由冒烟脚本覆盖）

import { parseInboundToMessage, parseOneBotConfig } from '../../OneBotAdapter';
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
});
