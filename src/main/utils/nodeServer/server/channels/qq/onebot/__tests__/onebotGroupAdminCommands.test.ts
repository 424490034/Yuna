/**
 * onebotGroupAdminCommands 单测：权限、kick 二次确认、清屏与失败回复。
 */

import {
  KickConfirmationStore,
  maybeHandleGroupAdminCommand,
} from '../onebotGroupAdminCommands';
import type { OneBotConfig } from '../../onebot.types';

/** 构造配置 */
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
    groupAdminEnabled: true,
    groupAdminItems: { mute: true, kick: true, clear: true },
    ...patch,
  };
}

/** 构造测试依赖 */
function makeDeps(now: () => number = () => 1000) {
  const calls: Array<{ action: string; params: Record<string, unknown> }> = [];
  const replies: string[] = [];
  return {
    calls,
    replies,
    deps: {
      sendAction: async (action: string, params: Record<string, unknown>) => {
        calls.push({ action, params });
        if (action === 'get_group_msg_history') {
          return { messages: [{ message_id: 1 }, { message_id: 2 }] };
        }
        return {};
      },
      reply: async (_chatId: string, text: string) => {
        replies.push(text);
      },
      now,
    },
  };
}

describe('maybeHandleGroupAdminCommand', () => {
  it('非群管命令不拦截', async () => {
    const harness = makeDeps();
    const handled = await maybeHandleGroupAdminCommand({
      text: '/help',
      chatId: 'group:100',
      groupId: 100,
      userId: '10002',
      role: 'admin',
      config: makeConfig(),
      deps: harness.deps,
    });
    expect(handled).toBe(false);
  });

  it('私聊拒绝群管命令', async () => {
    const harness = makeDeps();
    await maybeHandleGroupAdminCommand({
      text: '/禁言 123456',
      chatId: 'private:123',
      groupId: 100,
      userId: '10002',
      role: 'admin',
      config: makeConfig(),
      deps: harness.deps,
    });
    expect(harness.replies[0]).toContain('仅支持群聊');
  });

  it('普通成员无权限', async () => {
    const harness = makeDeps();
    await maybeHandleGroupAdminCommand({
      text: '/禁言 123456',
      chatId: 'group:100',
      groupId: 100,
      userId: '10003',
      role: 'member',
      config: makeConfig(),
      deps: harness.deps,
    });
    expect(harness.replies[0]).toContain('管理员');
    expect(harness.calls).toHaveLength(0);
  });

  it('管理员禁言成功', async () => {
    const harness = makeDeps();
    await maybeHandleGroupAdminCommand({
      text: '/禁言 123456 5',
      chatId: 'group:100',
      groupId: 100,
      userId: '10002',
      role: 'admin',
      config: makeConfig(),
      deps: harness.deps,
    });
    expect(harness.calls[0]).toEqual({
      action: 'set_group_ban',
      params: { group_id: 100, user_id: 123456, duration: 300 },
    });
    expect(harness.replies[0]).toContain('已禁言');
  });

  it('kick 需要二次确认', async () => {
    const harness = makeDeps();
    const kickStore = new KickConfirmationStore(60_000, () => 1000);
    const base = {
      text: '/kick 123456',
      chatId: 'group:100',
      groupId: 100,
      userId: '10002',
      role: 'admin' as const,
      config: makeConfig(),
      deps: harness.deps,
      kickStore,
    };
    await maybeHandleGroupAdminCommand(base);
    expect(harness.calls).toHaveLength(0);
    expect(harness.replies[0]).toContain('再次发送');
    await maybeHandleGroupAdminCommand(base);
    expect(harness.calls[0].action).toBe('set_group_kick');
    expect(harness.replies[1]).toContain('已移出');
  });

  it('清屏拉取历史并逐条撤回', async () => {
    const harness = makeDeps();
    await maybeHandleGroupAdminCommand({
      text: '/清屏 2',
      chatId: 'group:100',
      groupId: 100,
      userId: '10002',
      role: 'admin',
      config: makeConfig(),
      deps: harness.deps,
    });
    expect(harness.calls.map((call) => call.action)).toEqual([
      'get_group_msg_history',
      'delete_msg',
      'delete_msg',
    ]);
    expect(harness.replies[0]).toContain('已清理 2 条');
  });

  it('动作失败时回复原因', async () => {
    const replies: string[] = [];
    await maybeHandleGroupAdminCommand({
      text: '/公告 维护通知',
      chatId: 'group:100',
      groupId: 100,
      userId: '10002',
      role: 'admin',
      config: makeConfig({ groupAdminItems: { notice: true } }),
      deps: {
        sendAction: async () => {
          throw new Error('协议端拒绝');
        },
        reply: async (_chatId, text) => {
          replies.push(text);
        },
        now: () => 1000,
      },
    });
    expect(replies[0]).toContain('群管操作失败');
  });
});
