/**
 * onebotFeatureGateCore 单测：默认关闭、角色判定、子项与角色访问。
 */

import {
  DEFAULT_GROUP_ADMIN_ITEMS,
  DEFAULT_OPERATION_ITEMS,
  mergeOneBotFeatureDefaults,
  resolveFeatureAccess,
  resolveOneBotRole,
} from '../onebotFeatureGateCore';
import type { OneBotConfig } from '../../onebot.types';

/** 构造基础配置 */
function makeConfig(patch: Partial<OneBotConfig> = {}): OneBotConfig {
  return {
    port: 6700,
    allowUsers: [],
    allowGroups: [],
    replyOnlyWhenMentioned: true,
    mentionAliases: [],
    ownerIds: ['10001'],
    adminIds: ['10002'],
    approvalRelayEnabled: false,
    voiceInputEnabled: false,
    voiceSttTier: 'base',
    voiceSttTierExplicit: false,
    historyArchiveEnabled: true,
    historySearchEnabled: false,
    antiRecallEnabled: true,
    spamGuardEnabled: false,
    spamGuardMaxMessages: 5,
    spamGuardWindowMs: 10000,
    sensitiveWords: [],
    quietHoursEnabled: false,
    quietHoursRange: { start: '23:00', end: '08:00', weekdaysOnly: false },
    quietHoursMode: 'notice',
    ...patch,
  };
}

describe('mergeOneBotFeatureDefaults', () => {
  it('缺省时全部关闭并补齐子项', () => {
    const config = mergeOneBotFeatureDefaults(makeConfig());
    expect(config.groupAdminEnabled).toBe(false);
    expect(config.operationsEnabled).toBe(false);
    expect(config.tokenSavingEnabled).toBe(false);
    expect(config.agentToolsEnabled).toBe(false);
    expect(config.groupAdminItems).toEqual(DEFAULT_GROUP_ADMIN_ITEMS);
    expect(config.operationItems).toEqual(DEFAULT_OPERATION_ITEMS);
  });

  it('保留显式开启的子项', () => {
    const config = mergeOneBotFeatureDefaults(
      makeConfig({ groupAdminItems: { mute: true } }),
    );
    expect(config.groupAdminItems?.mute).toBe(true);
    expect(config.groupAdminItems?.kick).toBe(false);
  });
});

describe('resolveOneBotRole', () => {
  it('owner 优先于 admin，其余为 member', () => {
    const config = makeConfig();
    expect(resolveOneBotRole(config, '10001')).toBe('owner');
    expect(resolveOneBotRole(config, '10002')).toBe('admin');
    expect(resolveOneBotRole(config, '10003')).toBe('member');
    expect(resolveOneBotRole(config, '')).toBe('member');
  });
});

describe('resolveFeatureAccess', () => {
  it('群管子项需总开关 + 子项 + 管理员角色', () => {
    const disabled = makeConfig();
    expect(resolveFeatureAccess(disabled, 'owner', 'groupAdmin.mute').allowed).toBe(
      false,
    );
    const enabled = makeConfig({
      groupAdminEnabled: true,
      groupAdminItems: { mute: true },
    });
    expect(resolveFeatureAccess(enabled, 'owner', 'groupAdmin.mute').allowed).toBe(
      true,
    );
    expect(resolveFeatureAccess(enabled, 'admin', 'groupAdmin.mute').allowed).toBe(
      true,
    );
    expect(
      resolveFeatureAccess(enabled, 'member', 'groupAdmin.mute').allowed,
    ).toBe(false);
  });

  it('玩法子项对所有成员开放', () => {
    const config = makeConfig({
      operationsEnabled: true,
      operationItems: { checkin: true },
    });
    expect(
      resolveFeatureAccess(config, 'member', 'operations.checkin').allowed,
    ).toBe(true);
    expect(
      resolveFeatureAccess(config, 'member', 'operations.dice').allowed,
    ).toBe(false);
  });

  it('agent 工具按最低角色门控', () => {
    const config = makeConfig({
      agentToolsEnabled: true,
      agentToolsRoleAccess: 'admin',
    });
    expect(resolveFeatureAccess(config, 'member', 'agentTools').allowed).toBe(
      false,
    );
    expect(resolveFeatureAccess(config, 'admin', 'agentTools').allowed).toBe(
      true,
    );
  });

  it('顶层开关关闭时拒绝', () => {
    const config = makeConfig();
    expect(resolveFeatureAccess(config, 'owner', 'tokenSaving').allowed).toBe(
      false,
    );
    expect(resolveFeatureAccess(config, 'owner', 'operations').allowed).toBe(
      false,
    );
  });
});
