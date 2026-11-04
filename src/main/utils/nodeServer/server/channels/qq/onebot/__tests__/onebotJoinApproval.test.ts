/**
 * onebotJoinApproval 测试：开关门槛与入群/加好友审批动作。
 */

import type { OneBotConfig } from '../../onebot.types';
import { mergeOneBotFeatureDefaults } from '../onebotFeatureGateCore';
import { decideJoinApproval } from '../onebotJoinApproval';
import type { OneBotEventFrame } from '../onebotProtocol';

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
    operationItems: { joinApproval: true },
    ...patch,
  });
}

/** 构造请求帧 */
function makeFrame(patch: Partial<OneBotEventFrame>): OneBotEventFrame {
  return {
    post_type: 'request',
    message_id: 0,
    user_id: 30001,
    time: 1000,
    ...patch,
  };
}

describe('decideJoinApproval', () => {
  it('未开启审批时忽略', () => {
    const decision = decideJoinApproval(
      makeFrame({ request_type: 'group', group_id: 20001, flag: 'f1' }),
      makeConfig({ operationItems: {} }),
    );
    expect(decision.action).toBe('ignore');
  });

  it('群邀请自动同意', () => {
    const decision = decideJoinApproval(
      makeFrame({ request_type: 'group', group_id: 20001, flag: 'f1', sub_type: 'invite' }),
      makeConfig(),
    );
    expect(decision).toEqual({
      action: 'approve-group',
      flag: 'f1',
      subType: 'invite',
    });
  });

  it('加好友请求自动同意', () => {
    const decision = decideJoinApproval(
      makeFrame({ request_type: 'friend', flag: 'f2' }),
      makeConfig(),
    );
    expect(decision).toEqual({ action: 'approve-friend', flag: 'f2' });
  });

  it('缺少 flag 时忽略', () => {
    const decision = decideJoinApproval(
      makeFrame({ request_type: 'friend' }),
      makeConfig(),
    );
    expect(decision.action).toBe('ignore');
  });
});
