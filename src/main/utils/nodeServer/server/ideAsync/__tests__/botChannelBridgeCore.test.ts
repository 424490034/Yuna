/**
 * botChannelBridgeCore.test — Bot 集成配置 → Channels 配置转换核心测试
 * 覆盖：四平台字段映射 / 非法输入剔除 / syncPlan 差异计划幂等性
 */
import {
  botToChannelConfig,
  syncPlan,
  keyOf,
} from '../botChannelBridgeCore';

describe('botToChannelConfig 字段映射', () => {
  it('telegram 全字段映射', () => {
    const cfg = botToChannelConfig({
      id: 'bot-1',
      name: 'TG 机器人',
      platform: 'telegram',
      enabled: true,
      defaultModelId: 'model-a',
      allowedReplyChatIds: ['100', '200'],
      telegram: { botToken: 'tk-1', allowedChatIds: ['100'], requireMentionInGroups: true },
    });
    expect(cfg).not.toBeNull();
    expect(cfg?.channelType).toBe('telegram');
    expect(cfg?.accountId).toBe('bot-1');
    expect(cfg?.name).toBe('TG 机器人');
    expect(cfg?.agentId).toBe('model-a');
    expect(cfg?.enabled).toBe(true);
    expect(cfg?.bot_token).toBe('tk-1');
    // info bot 级与平台级白名单合并去重
    expect(cfg?.allowed_chat_ids).toEqual(['100', '200']);
  });

  it('slack 双 token 映射', () => {
    const cfg = botToChannelConfig({
      id: 'bot-2',
      platform: 'slack',
      slack: { botToken: 'xoxb-1', appToken: 'xapp-1' },
    });
    expect(cfg?.bot_token).toBe('xoxb-1');
    expect(cfg?.app_token).toBe('xapp-1');
  });

  it('feishu 四字段映射', () => {
    const cfg = botToChannelConfig({
      id: 'bot-3',
      platform: 'feishu',
      systemPrompt: '你是助手',
      skills: [{ slug: 'a' }],
      feishu: {
        appId: 'cli-1',
        appSecret: 'sec-1',
        encryptKey: 'ek',
        verificationToken: 'vt',
        userAccessToken: 'uat',
      },
    });
    expect(cfg?.app_id).toBe('cli-1');
    expect(cfg?.app_secret).toBe('sec-1');
    expect(cfg?.encrypt_key).toBe('ek');
    expect(cfg?.verification_token).toBe('vt');
    // info OAuth 与人设/技能进 custom.bot_meta
    const meta = JSON.parse(String((cfg?.custom as Record<string, string>)?.bot_meta ?? '{}'));
    expect(meta.feishuOAuth.userAccessToken).toBe('uat');
    expect(meta.systemPrompt).toBe('你是助手');
    expect(meta.skills).toEqual([{ slug: 'a' }]);
  });

  it('discord 映射', () => {
    const cfg = botToChannelConfig({
      id: 'bot-4',
      platform: 'discord',
      discord: { botToken: 'dt-1', allowedChannelIds: ['c1'] },
    });
    expect(cfg?.bot_token).toBe('dt-1');
    expect(cfg?.allowed_channel_ids).toEqual(['c1']);
  });

  it('非法 platform 返回 null', () => {
    expect(botToChannelConfig({ id: 'b', platform: 'wechat' })).toBeNull();
    expect(botToChannelConfig({ id: 'b', platform: 'qq' })).toBeNull();
    expect(botToChannelConfig({ id: 'b' })).toBeNull();
    expect(botToChannelConfig('not-object')).toBeNull();
  });

  it('缺必填 token 返回 null', () => {
    expect(botToChannelConfig({ id: 'b', platform: 'telegram', telegram: {} })).toBeNull();
    expect(
      botToChannelConfig({ id: 'b', platform: 'slack', slack: { botToken: 't' } }),
    ).toBeNull();
    expect(
      botToChannelConfig({ id: 'b', platform: 'feishu', feishu: { appId: 'a' } }),
    ).toBeNull();
    expect(botToChannelConfig({ id: 'b', platform: 'discord', discord: {} })).toBeNull();
  });

  it('空 token 剔除后判缺失', () => {
    expect(
      botToChannelConfig({ id: 'b', platform: 'telegram', telegram: { botToken: '   ' } }),
    ).toBeNull();
  });

  it('enabled 缺省为 true，false 保留', () => {
    expect(botToChannelConfig({ id: 'b', platform: 'telegram', telegram: { botToken: 't' } })?.enabled).toBe(true);
    expect(
      botToChannelConfig({ id: 'b', platform: 'telegram', enabled: false, telegram: { botToken: 't' } })?.enabled,
    ).toBe(false);
  });

  it('白名单行归一（空串过滤）', () => {
    const cfg = botToChannelConfig({
      id: 'b',
      platform: 'telegram',
      allowedReplyChatIds: ['1', '', '  ', '2'],
      telegram: { botToken: 't' },
    });
    expect(cfg?.allowed_chat_ids).toEqual(['1', '2']);
  });

  it('name 缺省回退 id', () => {
    const cfg = botToChannelConfig({ id: 'b9', platform: 'telegram', telegram: { botToken: 't' } });
    expect(cfg?.name).toBe('b9');
  });
});

describe('syncPlan 差异计划', () => {
  const tgBot = {
    id: 'bot-1',
    platform: 'telegram',
    enabled: true,
    telegram: { botToken: 'tk-1' },
  };

  it('新增→upsert+connect', () => {
    const plan = syncPlan([], [tgBot]);
    expect(plan.upserts).toHaveLength(1);
    expect(plan.connects).toEqual([keyOf('telegram', 'bot-1')]);
    expect(plan.disconnects).toHaveLength(0);
    expect(plan.deletes).toHaveLength(0);
  });

  it('disable→disconnect 且保留配置', () => {
    const plan = syncPlan([], [{ ...tgBot, enabled: false }]);
    expect(plan.upserts).toHaveLength(1);
    expect(plan.disconnects).toEqual([keyOf('telegram', 'bot-1')]);
    expect(plan.connects).toHaveLength(0);
  });

  it('删除→delete（delete 内部先 stop）', () => {
    const plan = syncPlan(
      [{ channelType: 'telegram', accountId: 'bot-1', name: 'bot-1', bot_token: 'tk-1', enabled: true }],
      [],
    );
    expect(plan.deletes).toEqual([{ channelType: 'telegram', accountId: 'bot-1' }]);
    expect(plan.disconnects).toHaveLength(0);
    expect(plan.upserts).toHaveLength(0);
  });

  it('无变更→空计划（幂等）', () => {
    const converted = botToChannelConfig(tgBot);
    const plan = syncPlan([converted as unknown as Record<string, unknown>], [tgBot]);
    expect(plan.upserts).toHaveLength(0);
    expect(plan.connects).toHaveLength(0);
    expect(plan.disconnects).toHaveLength(0);
    expect(plan.deletes).toHaveLength(0);
  });

  it('混合场景：一新二旧一删一禁', () => {
    const existing = [
      botToChannelConfig(tgBot),
      botToChannelConfig({ id: 'bot-2', platform: 'discord', discord: { botToken: 'd1' } }),
      botToChannelConfig({ id: 'bot-3', platform: 'feishu', feishu: { appId: 'a', appSecret: 's' } }),
    ].filter(Boolean) as Array<Record<string, unknown>>;
    const plan = syncPlan(existing, [
      // bot-1 变更 token → upsert + connect
      { ...tgBot, telegram: { botToken: 'tk-new' } },
      // bot-2 禁用 → upsert + disconnect
      { id: 'bot-2', platform: 'discord', enabled: false, discord: { botToken: 'd1' } },
      // bot-4 新增
      { id: 'bot-4', platform: 'slack', slack: { botToken: 'b', appToken: 'a' } },
      // bot-3 不在 next → delete
    ]);
    expect(plan.upserts).toHaveLength(3); // bot-1 变更 + bot-2 禁用 + bot-4 新增
    expect(plan.connects).toEqual([keyOf('telegram', 'bot-1'), keyOf('slack', 'bot-4')]);
    expect(plan.disconnects).toEqual([keyOf('discord', 'bot-2')]);
    expect(plan.deletes).toEqual([{ channelType: 'feishu', accountId: 'bot-3' }]);
  });

  it('skipped 计数', () => {
    const plan = syncPlan([], [
      tgBot,
      { id: 'x', platform: 'wechat' },
      { id: 'y', platform: 'telegram', telegram: {} },
    ]);
    expect(plan.skipped).toBe(2);
    expect(plan.upserts).toHaveLength(1);
  });
});

describe('keyOf', () => {
  it('关联键格式', () => {
    expect(keyOf('telegram', 'bot-1')).toBe('telegram:bot-1');
  });
});
