/**
 * @jest-environment-options {"customExportConditions": ["node"]}
 */

// src/main/utils/nodeServer/server/channels/qq/onebot/__tests__/OneBotAdapter.test.ts
// info OneBot 适配器测试：配置解析、入站帧映射（WS 服务端以注入替身承载，类行为由冒烟脚本覆盖）

import { parseInboundToMessage, parseOneBotConfig } from '../../OneBotAdapter';
import { extractForwardIds, resolveOneBotSttTier } from '../onebotAdapterCore';
import { sendVoiceReply } from '../onebotVoiceReply';
import type { OneBotEventFrame } from '../onebotProtocol';
import type { SynthesizeToWavResult } from '../onebotTtsSynth';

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

  it('渠道3 功能字段默认全关且可显式开启', () => {
    const defaults = parseOneBotConfig(makeConfig({ onebot_config: JSON.stringify({}) }));
    expect(defaults.groupAdminEnabled).toBe(false);
    expect(defaults.operationsEnabled).toBe(false);
    expect(defaults.tokenSavingEnabled).toBe(false);
    expect(defaults.agentToolsEnabled).toBe(false);
    expect(defaults.agentToolsRoleAccess).toBe('guest');
    expect(defaults.tokenSavingThreshold).toBe(40);

    const enabled = parseOneBotConfig(makeConfig({
      onebot_config: JSON.stringify({
        groupAdminEnabled: true,
        groupAdminItems: { mute: true, kick: false },
        operationsEnabled: true,
        operationItems: { checkin: true },
        tokenSavingEnabled: true,
        tokenSavingThreshold: 60,
        agentToolsEnabled: true,
        agentToolsRoleAccess: 'admin',
        webhookToken: 'secret',
      }),
    }));
    expect(enabled.groupAdminItems?.mute).toBe(true);
    expect(enabled.groupAdminItems?.kick).toBe(false);
    expect(enabled.operationItems?.checkin).toBe(true);
    expect(enabled.tokenSavingThreshold).toBe(60);
    expect(enabled.agentToolsRoleAccess).toBe('admin');
    expect(enabled.webhookToken).toBe('secret');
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

  it('语音入站默认关闭且档位默认 base（未显式配置）', () => {
    const config = parseOneBotConfig(makeConfig({ onebot_config: JSON.stringify({}) }));
    expect(config.voiceInputEnabled).toBe(false);
    expect(config.voiceSttTier).toBe('base');
    expect(config.voiceSttTierExplicit).toBe(false);
  });

  it('语音入站开关与档位可显式配置', () => {
    const config = parseOneBotConfig(makeConfig({
      onebot_config: JSON.stringify({ voiceInputEnabled: true, voiceSttTier: 'small' }),
    }));
    expect(config.voiceInputEnabled).toBe(true);
    expect(config.voiceSttTier).toBe('small');
    expect(config.voiceSttTierExplicit).toBe(true);
  });

  it('未显式配置档位时跟随全局当前档位', () => {
    const config = parseOneBotConfig(makeConfig({
      onebot_config: JSON.stringify({ voiceInputEnabled: true }),
    }));
    expect(resolveOneBotSttTier(config, 'tiny')).toBe('tiny');
    expect(resolveOneBotSttTier(config, 'small')).toBe('small');
  });

  it('显式配置档位时优先于全局当前档位', () => {
    const config = parseOneBotConfig(makeConfig({
      onebot_config: JSON.stringify({ voiceInputEnabled: true, voiceSttTier: 'small' }),
    }));
    expect(resolveOneBotSttTier(config, 'tiny')).toBe('small');
  });

  it('历史归档默认开启、检索默认关闭', () => {
    const config = parseOneBotConfig(makeConfig({ onebot_config: JSON.stringify({}) }));
    expect(config.historyArchiveEnabled).toBe(true);
    expect(config.historySearchEnabled).toBe(false);
  });

  it('历史归档与检索开关可显式配置', () => {
    const config = parseOneBotConfig(makeConfig({
      onebot_config: JSON.stringify({ historyArchiveEnabled: false, historySearchEnabled: true }),
    }));
    expect(config.historyArchiveEnabled).toBe(false);
    expect(config.historySearchEnabled).toBe(true);
  });

  it('治理开关默认值：防撤回开、刷屏关、敏感词空、安静时段关', () => {
    const config = parseOneBotConfig(makeConfig({ onebot_config: JSON.stringify({}) }));
    expect(config.antiRecallEnabled).toBe(true);
    expect(config.spamGuardEnabled).toBe(false);
    expect(config.spamGuardMaxMessages).toBe(5);
    expect(config.spamGuardWindowMs).toBe(10_000);
    expect(config.sensitiveWords).toEqual([]);
    expect(config.quietHoursEnabled).toBe(false);
    expect(config.quietHoursRange).toEqual({ start: '23:00', end: '08:00', weekdaysOnly: false });
    expect(config.quietHoursMode).toBe('notice');
  });

  it('治理配置可显式配置并归一非法值', () => {
    const config = parseOneBotConfig(makeConfig({
      onebot_config: JSON.stringify({
        antiRecallEnabled: false,
        spamGuardEnabled: true,
        spamGuardMaxMessages: 3.9,
        spamGuardWindowMs: -1,
        sensitiveWords: [' 坏词 ', '', 1],
        quietHoursEnabled: true,
        quietHoursRange: { start: '22:00', end: '25:00', weekdaysOnly: true },
        quietHoursMode: 'silent',
      }),
    }));
    expect(config.antiRecallEnabled).toBe(false);
    expect(config.spamGuardEnabled).toBe(true);
    expect(config.spamGuardMaxMessages).toBe(3);
    expect(config.spamGuardWindowMs).toBe(10_000);
    expect(config.sensitiveWords).toEqual(['坏词']);
    expect(config.quietHoursEnabled).toBe(true);
    expect(config.quietHoursRange).toEqual({ start: '22:00', end: '08:00', weekdaysOnly: true });
    expect(config.quietHoursMode).toBe('silent');
  });

  it('审批/提问卡片转发默认关闭且可显式开启', () => {
    const disabled = parseOneBotConfig(makeConfig({ onebot_config: JSON.stringify({}) }));
    expect(disabled.approvalRelayEnabled).toBe(false);

    const enabled = parseOneBotConfig(makeConfig({
      onebot_config: JSON.stringify({ approvalRelayEnabled: true }),
    }));
    expect(enabled.approvalRelayEnabled).toBe(true);
  });

  it('语音回复默认关闭、MMS English、上限 200', () => {
    const config = parseOneBotConfig(makeConfig({ onebot_config: JSON.stringify({}) }));
    expect(config.voiceOutputEnabled).toBe(false);
    expect(config.voiceModel).toBe('mms-en');
    expect(config.voiceMaxChars).toBe(200);
  });

  it('语音回复字段可显式配置并归一非法值', () => {
    const config = parseOneBotConfig(makeConfig({
      onebot_config: JSON.stringify({
        voiceOutputEnabled: true,
        voiceModel: 'mms-en',
        voiceName: ' zf_xiaobei ',
        voiceMaxChars: 80.9,
      }),
    }));
    expect(config.voiceOutputEnabled).toBe(true);
    expect(config.voiceModel).toBe('mms-en');
    expect(config.voiceName).toBe('zf_xiaobei');
    expect(config.voiceMaxChars).toBe(80);
    const invalid = parseOneBotConfig(makeConfig({
      onebot_config: JSON.stringify({ voiceModel: 'other', voiceMaxChars: -1 }),
    }));
    expect(invalid.voiceModel).toBe('mms-en');
    expect(invalid.voiceMaxChars).toBe(200);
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

// info 语音回复依赖构造（sendAction / 合成 / 删除均可注入）
function makeVoiceReplyDeps(overrides: {
  result?: SynthesizeToWavResult;
  sendAction?: jest.Mock;
  synthesize?: jest.Mock;
} = {}) {
  const sendAction = overrides.sendAction ?? jest.fn().mockResolvedValue({});
  const synthesize =
    overrides.synthesize ??
    jest.fn().mockResolvedValue(overrides.result ?? { ok: true, filePath: 'C:/tmp/onebot-tts-a.wav' });
  const removeFile = jest.fn().mockResolvedValue(undefined);
  const onWarn = jest.fn();
  return {
    sendAction,
    synthesize,
    removeFile,
    onWarn,
    deps: {
      sendAction,
      synthesize,
      removeFile,
      onWarn,
      outDir: 'C:/tmp/onebot-tts',
    },
  };
}

describe('语音回复 send_record 动作帧', () => {
  it('群聊：合成后发送 send_record(group_id) 并删除临时文件', async () => {
    const ctx = makeVoiceReplyDeps();
    await sendVoiceReply(
      { externalChatId: 'group:67890', text: '你好' },
      { voiceOutputEnabled: true },
      ctx.deps,
    );
    expect(ctx.synthesize).toHaveBeenCalledWith(
      expect.objectContaining({ text: '你好', model: 'mms-en', outDir: 'C:/tmp/onebot-tts' }),
    );
    expect(ctx.sendAction).toHaveBeenCalledWith('send_record', {
      group_id: 67890,
      record: 'file:///C:/tmp/onebot-tts-a.wav',
    });
    expect(ctx.removeFile).toHaveBeenCalledWith('C:/tmp/onebot-tts-a.wav');
  });

  it('私聊：发送 send_record(user_id) 且透传音色与模型', async () => {
    const ctx = makeVoiceReplyDeps();
    await sendVoiceReply(
      { externalChatId: 'private:12345', text: '晚安' },
      { voiceOutputEnabled: true, voiceModel: 'gptsovits', voiceName: 'zf_xiaobei' },
      ctx.deps,
    );
    expect(ctx.synthesize).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'gptsovits', voice: 'zf_xiaobei' }),
    );
    expect(ctx.sendAction).toHaveBeenCalledWith('send_record', {
      user_id: 12345,
      record: 'file:///C:/tmp/onebot-tts-a.wav',
    });
  });
});

describe('语音回复降级与阈值', () => {
  it('开关关闭时不合成也不发送', async () => {
    const ctx = makeVoiceReplyDeps();
    await sendVoiceReply(
      { externalChatId: 'group:1', text: '你好' },
      { voiceOutputEnabled: false },
      ctx.deps,
    );
    expect(ctx.synthesize).not.toHaveBeenCalled();
    expect(ctx.sendAction).not.toHaveBeenCalled();
  });

  it('文本超过上限时跳过合成', async () => {
    const ctx = makeVoiceReplyDeps();
    await sendVoiceReply(
      { externalChatId: 'group:1', text: '字'.repeat(201) },
      { voiceOutputEnabled: true },
      ctx.deps,
    );
    expect(ctx.synthesize).not.toHaveBeenCalled();
    expect(ctx.sendAction).not.toHaveBeenCalled();
  });

  it('文本恰好等于上限时仍合成', async () => {
    const ctx = makeVoiceReplyDeps();
    await sendVoiceReply(
      { externalChatId: 'group:1', text: '字'.repeat(200) },
      { voiceOutputEnabled: true },
      ctx.deps,
    );
    expect(ctx.synthesize).toHaveBeenCalled();
  });

  it('自定义 voiceMaxChars 生效', async () => {
    const ctx = makeVoiceReplyDeps();
    await sendVoiceReply(
      { externalChatId: 'group:1', text: '字'.repeat(5) },
      { voiceOutputEnabled: true, voiceMaxChars: 4 },
      ctx.deps,
    );
    expect(ctx.synthesize).not.toHaveBeenCalled();
  });

  it('合成失败只告警，不发送也不抛出', async () => {
    const ctx = makeVoiceReplyDeps({
      synthesize: jest.fn().mockResolvedValue({ ok: false, reason: '本地语音模型未下载' }),
    });
    await expect(
      sendVoiceReply(
        { externalChatId: 'group:1', text: '你好' },
        { voiceOutputEnabled: true },
        ctx.deps,
      ),
    ).resolves.toBe(false);
    expect(ctx.sendAction).not.toHaveBeenCalled();
    expect(ctx.onWarn).toHaveBeenCalled();
    expect(ctx.removeFile).not.toHaveBeenCalled();
  });

  it('send_record 失败仍删除临时文件且不抛出', async () => {
    const ctx = makeVoiceReplyDeps({
      sendAction: jest.fn().mockRejectedValue(new Error('boom')),
    });
    await expect(
      sendVoiceReply(
        { externalChatId: 'group:1', text: '你好' },
        { voiceOutputEnabled: true },
        ctx.deps,
      ),
    ).resolves.toBe(false);
    expect(ctx.removeFile).toHaveBeenCalledWith('C:/tmp/onebot-tts-a.wav');
    expect(ctx.onWarn).toHaveBeenCalled();
  });
});
