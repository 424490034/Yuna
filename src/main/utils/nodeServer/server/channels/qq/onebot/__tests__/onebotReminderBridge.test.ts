/**
 * onebotReminderBridge 测试：时间解析、开关门槛与到点回复。
 */

import type { InboundMessage } from '../../../types';
import type { OneBotConfig } from '../../onebot.types';
import { mergeOneBotFeatureDefaults } from '../onebotFeatureGateCore';
import {
  maybeHandleReminderCommand,
  parseReminderArgs,
} from '../onebotReminderBridge';

/** 构造基础配置 */
function makeConfig(patch: Partial<OneBotConfig> = {}): OneBotConfig {
  return mergeOneBotFeatureDefaults({
    port: 6700,
    allowUsers: [],
    allowGroups: [],
    replyOnlyWhenMentioned: false,
    mentionAliases: [],
    ownerIds: [],
    adminIds: [],
    approvalRelayEnabled: false,
    voiceInputEnabled: false,
    voiceSttTier: 'base',
    voiceSttTierExplicit: false,
    historyArchiveEnabled: false,
    historySearchEnabled: false,
    antiRecallEnabled: false,
    spamGuardEnabled: false,
    spamGuardMaxMessages: 5,
    spamGuardWindowMs: 10000,
    sensitiveWords: [],
    quietHoursEnabled: false,
    quietHoursRange: { start: '23:00', end: '08:00', weekdaysOnly: false },
    quietHoursMode: 'notice',
    operationsEnabled: true,
    operationItems: { reminder: true },
    ...patch,
  });
}

/** 构造入站消息 */
function makeMessage(text: string): InboundMessage {
  return {
    channelType: 'onebot',
    externalChatId: 'group:20001',
    externalMessageId: 'm1',
    externalUserId: '30001',
    senderName: '小明',
    parts: [{ type: 'text', text }],
    receivedAt: 1,
  };
}

describe('parseReminderArgs', () => {
  const now = new Date('2026-11-04T10:00:00').getTime();

  it('解析当天时刻', () => {
    const parsed = parseReminderArgs('10:30 开会', now);
    expect(parsed?.text).toBe('开会');
    expect(parsed?.dueAt).toBe(new Date('2026-11-04T10:30:00').getTime());
  });

  it('解析完整日期时刻', () => {
    const parsed = parseReminderArgs('2026-11-05 09:00 交周报', now);
    expect(parsed?.text).toBe('交周报');
    expect(parsed?.dueAt).toBe(new Date('2026-11-05T09:00:00').getTime());
  });

  it('非法或已过期时间返回 null', () => {
    expect(parseReminderArgs('开会', now)).toBeNull();
    expect(parseReminderArgs('2026-11-03 09:00 过期', now)).toBeNull();
  });
});

describe('maybeHandleReminderCommand', () => {
  it('未开启提醒时交回主链路', async () => {
    const reply = jest.fn();
    const handled = await maybeHandleReminderCommand(
      makeMessage('/提醒 10:30 开会'),
      makeConfig({ operationItems: {} }),
      { reply },
    );
    expect(handled).toBe(false);
    expect(reply).not.toHaveBeenCalled();
  });

  it('设置提醒并在到点回复', async () => {
    const reply = jest.fn(async () => undefined);
    const scheduled: Array<{ task: () => void; delayMs: number }> = [];
    const handled = await maybeHandleReminderCommand(
      makeMessage('/提醒 10:30 开会'),
      makeConfig(),
      {
        reply,
        now: () => new Date('2026-11-04T10:00:00').getTime(),
        schedule: (task, delayMs) => scheduled.push({ task, delayMs }),
      },
    );
    expect(handled).toBe(true);
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0].delayMs).toBe(30 * 60 * 1000);
    expect(reply).toHaveBeenCalledWith(
      'group:20001',
      expect.stringContaining('已设置提醒'),
    );
    scheduled[0].task();
    expect(reply).toHaveBeenLastCalledWith('group:20001', '提醒：开会');
  });
});
