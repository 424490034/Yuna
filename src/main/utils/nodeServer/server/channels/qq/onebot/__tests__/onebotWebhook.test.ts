/**
 * onebotWebhook 测试：令牌鉴权、会话校验与出站消息构造。
 */

import type { OneBotConfig } from '../../onebot.types';
import { mergeOneBotFeatureDefaults } from '../onebotFeatureGateCore';
import {
  buildOneBotWebhookMessage,
  verifyOneBotWebhook,
} from '../onebotWebhook';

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
    webhookToken: 'secret-token',
    ...patch,
  });
}

describe('verifyOneBotWebhook', () => {
  it('未配置令牌时拒绝', () => {
    const decision = verifyOneBotWebhook(
      { token: 'x', chatId: 'group:1', text: 'hi' },
      makeConfig({ webhookToken: '' }),
    );
    expect(decision.ok).toBe(false);
  });

  it('令牌错误时拒绝', () => {
    const decision = verifyOneBotWebhook(
      { token: 'wrong', chatId: 'group:1', text: 'hi' },
      makeConfig(),
    );
    expect(decision.ok).toBe(false);
  });

  it('会话格式错误时拒绝', () => {
    const decision = verifyOneBotWebhook(
      { token: 'secret-token', chatId: 'bad', text: 'hi' },
      makeConfig(),
    );
    expect(decision.ok).toBe(false);
  });

  it('合法载荷通过并构造出站消息', () => {
    const decision = verifyOneBotWebhook(
      { token: 'secret-token', chatId: 'group:1', text: 'hi' },
      makeConfig(),
    );
    expect(decision).toEqual({ ok: true, chatId: 'group:1', text: 'hi' });
    if (!decision.ok) {
      throw new Error('expected ok');
    }
    expect(buildOneBotWebhookMessage(decision)).toEqual({
      channelType: 'onebot',
      externalChatId: 'group:1',
      content: { type: 'text', text: 'hi' },
      isStreaming: false,
      bypassQuietHours: true,
      suppressVoice: true,
    });
  });
});
