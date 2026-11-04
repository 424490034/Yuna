/**
 * onebotOperationsCommands 测试：开关门槛、签到持久化与回复文本。
 */

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { InboundMessage } from '../../../types';
import type { OneBotConfig } from '../../onebot.types';
import { mergeOneBotFeatureDefaults } from '../onebotFeatureGateCore';
import { maybeHandleOperationsCommand } from '../onebotOperationsCommands';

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
    operationItems: {
      checkin: true,
      points: true,
      dice: true,
      idiom: true,
      poll: true,
      todo: true,
      leaderboard: true,
    },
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

describe('maybeHandleOperationsCommand', () => {
  let rootDir = '';

  beforeEach(async () => {
    rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'onebot-ops-'));
  });

  afterEach(async () => {
    await fs.rm(rootDir, { recursive: true, force: true });
  });

  it('未开启运营玩法时不消费命令', async () => {
    const reply = jest.fn();
    const handled = await maybeHandleOperationsCommand(
      makeMessage('/签到'),
      makeConfig({ operationsEnabled: false }),
      { accountId: 'acc-1', reply, rootDir },
    );
    expect(handled).toBe(false);
    expect(reply).not.toHaveBeenCalled();
  });

  it('签到成功并持久化积分', async () => {
    const reply = jest.fn(async () => undefined);
    const deps = {
      accountId: 'acc-1',
      reply,
      rootDir,
      now: () => new Date('2026-11-04T10:00:00').getTime(),
      random: () => 0,
    };
    const first = await maybeHandleOperationsCommand(
      makeMessage('/签到'),
      makeConfig(),
      deps,
    );
    expect(first).toBe(true);
    expect(reply).toHaveBeenCalledWith(
      'group:20001',
      '签到成功，获得 6 积分，连续签到 1 天，当前积分 6。',
    );
    reply.mockClear();
    const second = await maybeHandleOperationsCommand(
      makeMessage('/签到'),
      makeConfig(),
      deps,
    );
    expect(second).toBe(true);
    expect(reply).toHaveBeenCalledWith(
      'group:20001',
      '今天已经签到过了，连续签到 1 天。',
    );
  });

  it('子项未开启时交回主链路', async () => {
    const reply = jest.fn();
    const handled = await maybeHandleOperationsCommand(
      makeMessage('/骰子'),
      makeConfig({ operationItems: { checkin: true } }),
      { accountId: 'acc-1', reply, rootDir },
    );
    expect(handled).toBe(false);
    expect(reply).not.toHaveBeenCalled();
  });

  it('骰子与接龙回复符合预期', async () => {
    const reply = jest.fn(async () => undefined);
    const deps = {
      accountId: 'acc-1',
      reply,
      rootDir,
      now: () => 1000,
      random: () => 0,
    };
    await maybeHandleOperationsCommand(makeMessage('/骰子 20'), makeConfig(), deps);
    expect(reply).toHaveBeenLastCalledWith('group:20001', '掷出了 1 点（20 面骰）。');
    await maybeHandleOperationsCommand(
      makeMessage('/接龙 一心一意'),
      makeConfig(),
      deps,
    );
    expect(reply).toHaveBeenLastCalledWith(
      'group:20001',
      '接龙开始：一心一意，请以「意」开头接龙。',
    );
    await maybeHandleOperationsCommand(
      makeMessage('/接龙 意气风发'),
      makeConfig(),
      deps,
    );
    expect(reply).toHaveBeenLastCalledWith(
      'group:20001',
      '接龙成功：意气风发，下一位请以「发」开头。',
    );
  });

  it('创建投票并投票', async () => {
    const reply = jest.fn(async () => undefined);
    const deps = {
      accountId: 'acc-1',
      reply,
      rootDir,
      now: () => 1000,
      random: () => 0,
    };
    await maybeHandleOperationsCommand(
      makeMessage('/投票 周末去哪 | 爬山 | 看电影'),
      makeConfig(),
      deps,
    );
    expect(reply).toHaveBeenLastCalledWith(
      'group:20001',
      '投票已创建：周末去哪\n1. 爬山\n2. 看电影\n发送 /投票 序号 参与。',
    );
    await maybeHandleOperationsCommand(makeMessage('/投票 2'), makeConfig(), deps);
    expect(reply).toHaveBeenLastCalledWith(
      'group:20001',
      '已投给「看电影」。\n1. 爬山（0 票）\n2. 看电影（1 票）',
    );
  });

  it('待办添加、列表与完成', async () => {
    const reply = jest.fn(async () => undefined);
    const deps = {
      accountId: 'acc-1',
      reply,
      rootDir,
      now: () => 1000,
      random: () => 0,
    };
    await maybeHandleOperationsCommand(
      makeMessage('/待办 添加 写周报'),
      makeConfig(),
      deps,
    );
    expect(reply).toHaveBeenLastCalledWith('group:20001', '已添加待办：写周报');
    await maybeHandleOperationsCommand(makeMessage('/待办'), makeConfig(), deps);
    expect(reply).toHaveBeenLastCalledWith(
      'group:20001',
      '待办列表：\n1. [未完成] 写周报',
    );
    await maybeHandleOperationsCommand(
      makeMessage('/待办 完成 1'),
      makeConfig(),
      deps,
    );
    expect(reply).toHaveBeenLastCalledWith('group:20001', '已完成待办：写周报');
  });

  it('广播仅管理员可用', async () => {
    const reply = jest.fn(async () => undefined);
    const broadcast = jest.fn(async () => undefined);
    const baseDeps = {
      accountId: 'acc-1',
      reply,
      rootDir,
      now: () => 1000,
      random: () => 0,
      broadcast,
    };
    const config = makeConfig({ operationItems: { broadcast: true } });
    await maybeHandleOperationsCommand(makeMessage('/广播 维护通知'), config, {
      ...baseDeps,
      isAdmin: false,
    });
    expect(reply).toHaveBeenLastCalledWith('group:20001', '仅管理员可以发送广播。');
    await maybeHandleOperationsCommand(makeMessage('/广播 维护通知'), config, {
      ...baseDeps,
      isAdmin: true,
    });
    expect(broadcast).toHaveBeenCalledWith('维护通知');
    expect(reply).toHaveBeenLastCalledWith('group:20001', '广播已发送。');
  });

  it('日报汇总签到与活跃榜', async () => {
    const reply = jest.fn(async () => undefined);
    const deps = {
      accountId: 'acc-1',
      reply,
      rootDir,
      now: () => new Date('2026-11-04T10:00:00').getTime(),
      random: () => 0,
    };
    const config = makeConfig({
      operationItems: { checkin: true, dailyReport: true },
    });
    await maybeHandleOperationsCommand(makeMessage('/签到'), config, deps);
    reply.mockClear();
    await maybeHandleOperationsCommand(makeMessage('/日报'), config, deps);
    expect(reply).toHaveBeenLastCalledWith(
      'group:20001',
      '今日日报\n签到人数：1\n活跃前三：\n1. 30001：6 分',
    );
  });

  it('活跃榜按积分排序', async () => {
    const reply = jest.fn(async () => undefined);
    const deps = {
      accountId: 'acc-1',
      reply,
      rootDir,
      now: () => new Date('2026-11-04T10:00:00').getTime(),
      random: () => 0,
    };
    await maybeHandleOperationsCommand(makeMessage('/签到'), makeConfig(), deps);
    reply.mockClear();
    await maybeHandleOperationsCommand(makeMessage('/活跃榜'), makeConfig(), deps);
    expect(reply).toHaveBeenLastCalledWith(
      'group:20001',
      '活跃榜：\n1. 30001：6 分',
    );
  });
});
