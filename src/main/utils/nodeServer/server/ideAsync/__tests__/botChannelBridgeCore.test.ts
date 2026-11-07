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
    expect(cfg?.enabled).toBe(true);
    expect(cfg?.bot_token).toBe('tk-1');
    // info bot 级与平台级白名单合并去重
    expect(cfg?.allowed_chat_ids).toEqual(['100', '200']);
  });

  it('模型 id 写入 bot_meta.model，不再误填 agentId', () => {
    const cfg = botToChannelConfig({
      id: 'bot-1',
      platform: 'telegram',
      defaultModelId: 'model-a',
      telegram: { botToken: 'tk-1' },
    });
    // info 运行时按 agentId 查 Agent 表，模型目录 id 填进去必然查不到
    expect(cfg).not.toHaveProperty('agentId');
    const meta = JSON.parse(String((cfg?.custom as Record<string, string>)?.bot_meta ?? '{}'));
    expect(meta.model).toBe('model-a');
  });

  it('显式绑定 Agent 时写入 agentId 并同步进 bot_meta', () => {
    const cfg = botToChannelConfig({
      id: 'bot-1',
      platform: 'telegram',
      defaultModelId: 'model-a',
      agentId: 'custom:reviewer',
      telegram: { botToken: 'tk-1' },
    });
    expect(cfg?.agentId).toBe('custom:reviewer');
    const meta = JSON.parse(String((cfg?.custom as Record<string, string>)?.bot_meta ?? '{}'));
    expect(meta.agentId).toBe('custom:reviewer');
    expect(meta.model).toBe('model-a');
  });

  it('裁剪后 slack/discord 平台返回 null', () => {
    expect(
      botToChannelConfig({
        id: 'bot-2',
        platform: 'slack',
        slack: { botToken: 'xoxb-1', appToken: 'xapp-1' },
      }),
    ).toBeNull();
    expect(
      botToChannelConfig({
        id: 'bot-4',
        platform: 'discord',
        discord: { botToken: 'dt-1' },
      }),
    ).toBeNull();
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

  it('工作目录与用户白名单进 bot_meta', () => {
    const cfg = botToChannelConfig({
      id: 'bot-5',
      platform: 'telegram',
      defaultWorkspaceRoot: 'D:/work/main',
      workspaceRoots: ['D:/work/main', 'D:/work/api'],
      allowedReplyUserIds: ['u-1', '  ', 'u-2'],
      telegram: { botToken: 'tk' },
    });
    const meta = JSON.parse(String((cfg?.custom as Record<string, string>)?.bot_meta ?? '{}'));
    expect(meta.defaultWorkspaceRoot).toBe('D:/work/main');
    expect(meta.workspaceRoots).toEqual(['D:/work/main', 'D:/work/api']);
    expect(meta.allowed_user_ids).toEqual(['u-1', 'u-2']);
  });

  it('工作区编排配置写入 bot_meta', () => {
    const cfg = botToChannelConfig({
      id: 'bot-orch',
      platform: 'qq',
      qq: { appId: 'a', clientSecret: 's' },
      orchestrationEnabled: false,
      supervisorWorkspaceRoot: 'D:/control',
      orchestrationWaitSeconds: 15,
      orchestrationTaskTimeoutMs: 60000,
    });
    const meta = JSON.parse(
      String((cfg?.custom as Record<string, string>)?.bot_meta ?? '{}'),
    );
    expect(meta.orchestrationEnabled).toBe(false);
    expect(meta.supervisorWorkspaceRoot).toBe('D:/control');
    expect(meta.orchestrationWaitSeconds).toBe(15);
    expect(meta.orchestrationTaskTimeoutMs).toBe(60000);
  });

  it('非法 platform 返回 null', () => {
    expect(botToChannelConfig({ id: 'b', platform: 'dingtalk' })).toBeNull();
    expect(botToChannelConfig({ id: 'b' })).toBeNull();
    expect(botToChannelConfig('not-object')).toBeNull();
  });

  it('QQ 凭据映射（开放平台 AppID + Client Secret）', () => {
    const cfg = botToChannelConfig({
      id: 'bot-qq',
      name: 'QQ 助手',
      platform: 'qq',
      enabled: true,
      allowedReplyChatIds: ['c2c:u1'],
      qq: { appId: '102089000', clientSecret: 'sec-1', allowedChatIds: ['group:g1'] },
    });
    expect(cfg).not.toBeNull();
    expect(cfg?.channelType).toBe('qq');
    expect(cfg?.app_id).toBe('102089000');
    expect(cfg?.client_secret).toBe('sec-1');
    // info QQ 适配器按 allowed_chat_ids 强制会话白名单
    expect(cfg?.allowed_chat_ids).toEqual(['c2c:u1', 'group:g1']);
  });

  it('QQ 缺必填凭据返回 null', () => {
    expect(botToChannelConfig({ id: 'b', platform: 'qq', qq: {} })).toBeNull();
    expect(
      botToChannelConfig({ id: 'b', platform: 'qq', qq: { appId: 'a' } }),
    ).toBeNull();
    expect(
      botToChannelConfig({ id: 'b', platform: 'qq', qq: { appId: '  ', clientSecret: 's' } }),
    ).toBeNull();
  });

  it('QQ 三档访问策略映射到 custom.qq_access，且不覆盖 bot_meta', () => {
    const cfg = botToChannelConfig({
      id: 'bot-qq-access',
      platform: 'qq',
      defaultModelId: 'model-a',
      allowedReplyUserIds: ['u-1'],
      qq: {
        appId: '102089000',
        clientSecret: 'sec-1',
        allowedChatIds: ['c2c:u1'],
        access: { c2c: 'open', group: 'disabled' },
      },
    });
    const custom = cfg?.custom as Record<string, string>;
    // info qq_access 与 bot_meta 共存，后者不被覆盖
    expect(Object.keys(custom).sort()).toEqual(['bot_meta', 'qq_access']);
    const meta = JSON.parse(custom.bot_meta) as Record<string, unknown>;
    expect(meta.model).toBe('model-a');
    expect(meta.allowed_user_ids).toEqual(['u-1']);
    const access = JSON.parse(custom.qq_access) as Record<string, string>;
    expect(access).toEqual({ c2c: 'open', group: 'disabled' });
    // info 会话白名单语义不变，仍由 allowed_chat_ids 承载
    expect(cfg?.allowed_chat_ids).toEqual(['c2c:u1']);
  });

  it('QQ 缺省 access 时映射为 allowlist/allowlist（失败关闭）', () => {
    const cfg = botToChannelConfig({
      id: 'bot-qq-default',
      platform: 'qq',
      qq: { appId: 'a', clientSecret: 's' },
    });
    const custom = cfg?.custom as Record<string, string>;
    expect(JSON.parse(custom.qq_access)).toEqual({ c2c: 'allowlist', group: 'allowlist' });
  });

  it('QQ 非法 access 档位归一为 allowlist', () => {
    const cfg = botToChannelConfig({
      id: 'bot-qq-invalid',
      platform: 'qq',
      qq: {
        appId: 'a',
        clientSecret: 's',
        access: { c2c: 'everyone', group: 'open' },
      },
    });
    const custom = cfg?.custom as Record<string, string>;
    expect(JSON.parse(custom.qq_access)).toEqual({ c2c: 'allowlist', group: 'open' });
  });

  it('微信凭据映射（扫码换取的 token 与服务地址）', () => {
    const cfg = botToChannelConfig({
      id: 'bot-wx',
      name: '微信助手',
      platform: 'wechat',
      enabled: true,
      allowedReplyChatIds: ['u-1'],
      wechat: {
        botToken: 'tok-1',
        baseUrl: 'https://ilinkai.weixin.qq.com',
        userId: 'wxid_u1',
        allowedChatIds: ['u-2'],
      },
    });
    expect(cfg).not.toBeNull();
    expect(cfg?.channelType).toBe('wechat');
    expect(cfg?.bot_token).toBe('tok-1');
    expect(cfg?.base_url).toBe('https://ilinkai.weixin.qq.com');
    expect(cfg?.ilink_user_id).toBe('wxid_u1');
    expect(cfg?.allowed_chat_ids).toEqual(['u-1', 'u-2']);
  });

  it('微信未扫码（缺 token 或服务地址）返回 null', () => {
    expect(botToChannelConfig({ id: 'b', platform: 'wechat', wechat: {} })).toBeNull();
    expect(
      botToChannelConfig({ id: 'b', platform: 'wechat', wechat: { botToken: 't' } }),
    ).toBeNull();
    expect(
      botToChannelConfig({ id: 'b', platform: 'wechat', wechat: { baseUrl: 'https://x' } }),
    ).toBeNull();
  });

  it('微信空串凭据视为未配置', () => {
    expect(
      botToChannelConfig({
        id: 'b',
        platform: 'wechat',
        wechat: { botToken: '   ', baseUrl: 'https://x' },
      }),
    ).toBeNull();
  });

  it('onebot 桥接映射（custom 双键 + 无 undefined 垃圾键）', () => {
    const cfg = botToChannelConfig({
      id: 'bot-ob',
      name: 'OneBot 助手',
      platform: 'onebot',
      enabled: true,
      defaultModelId: 'model-a',
      onebot: {
        enabled: true,
        port: 6701,
        accessToken: 't',
        allowUsers: ['111'],
        allowGroups: ['67890'],
        replyOnlyWhenMentioned: false,
        mentionAliases: ['助手'],
        ownerIds: ['1'],
        adminIds: ['2'],
      },
    });
    expect(cfg).not.toBeNull();
    expect(cfg?.channelType).toBe('onebot');
    expect(cfg?.accountId).toBe('bot-ob');
    // info 断言①：custom 同时含 bot_meta 与 onebot_config 两键（bot_meta 不被覆盖）
    const custom = cfg?.custom as Record<string, string>;
    expect(Object.keys(custom).sort()).toEqual(['bot_meta', 'onebot_config']);
    const meta = JSON.parse(custom.bot_meta) as Record<string, unknown>;
    expect(meta.model).toBe('model-a');
    // info 断言②：onebot_config JSON 可解析且回读字段一致
    const obConfig = JSON.parse(custom.onebot_config) as Record<string, unknown>;
    expect(obConfig.port).toBe(6701);
    expect(obConfig.accessToken).toBe('t');
    expect(obConfig.allowUsers).toEqual(['111']);
    expect(obConfig.allowGroups).toEqual(['67890']);
    expect(obConfig.replyOnlyWhenMentioned).toBe(false);
    expect(obConfig.mentionAliases).toEqual(['助手']);
    expect(obConfig.ownerIds).toEqual(['1']);
    expect(obConfig.adminIds).toEqual(['2']);
    // info 断言③：无 "undefined" 垃圾键（白名单无映射平台跳过写入）
    expect(cfg).not.toHaveProperty('undefined');
    // info 无必填凭据：无 allowed_chat_ids / allowed_channel_ids 等白名单字段
    expect(cfg).not.toHaveProperty('allowed_chat_ids');
    expect(cfg).not.toHaveProperty('allowed_channel_ids');
  });

  it('onebot 空配置对象也可转换（无必填凭据）', () => {
    const cfg = botToChannelConfig({ id: 'bot-ob2', platform: 'onebot', onebot: {} });
    expect(cfg).not.toBeNull();
    const custom = cfg?.custom as Record<string, string>;
    expect(custom.onebot_config).toBe('{}');
    const meta = JSON.parse(custom.bot_meta) as Record<string, unknown>;
    expect('model' in meta).toBe(false);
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
      botToChannelConfig({ id: 'bot-2', platform: 'qq', qq: { appId: 'a', clientSecret: 's' } }),
      botToChannelConfig({ id: 'bot-3', platform: 'feishu', feishu: { appId: 'a', appSecret: 's' } }),
    ].filter(Boolean) as Array<Record<string, unknown>>;
    const plan = syncPlan(existing, [
      // bot-1 变更 token → upsert + connect
      { ...tgBot, telegram: { botToken: 'tk-new' } },
      // bot-2 禁用 → upsert + disconnect
      { id: 'bot-2', platform: 'qq', enabled: false, qq: { appId: 'a', clientSecret: 's' } },
      // bot-4 新增
      {
        id: 'bot-4',
        platform: 'wechat',
        wechat: { botToken: 'b', baseUrl: 'https://example.test' },
      },
      // bot-3 不在 next → delete
    ]);
    expect(plan.upserts).toHaveLength(3); // bot-1 变更 + bot-2 禁用 + bot-4 新增
    expect(plan.connects).toEqual([keyOf('telegram', 'bot-1'), keyOf('wechat', 'bot-4')]);
    expect(plan.disconnects).toEqual([keyOf('qq', 'bot-2')]);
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

describe('批次2 配置映射', () => {
  it('onebot 语音/归档/治理/审批字段原样写入 onebot_config', () => {
    const cfg = botToChannelConfig({
      id: 'bot-ob-batch2',
      platform: 'onebot',
      onebot: {
        enabled: true,
        voiceInputEnabled: true,
        voiceOutputEnabled: true,
        voiceModel: 'speecht5',
        voiceName: 'af_heart',
        voiceMaxChars: 120,
        historyArchiveEnabled: false,
        historySearchEnabled: true,
        antiRecallEnabled: false,
        spamGuardEnabled: true,
        sensitiveWords: ['坏词'],
        quietHoursEnabled: true,
        quietHoursRange: { start: '22:30', end: '07:30', weekdaysOnly: true },
        quietHoursMode: 'silent',
        approvalRelayEnabled: true,
        ownerIds: ['1'],
        adminIds: ['2'],
      },
    });
    expect(cfg).not.toBeNull();
    const custom = cfg?.custom as Record<string, string>;
    const onebot = JSON.parse(custom.onebot_config) as Record<string, unknown>;
    expect(onebot.voiceInputEnabled).toBe(true);
    expect(onebot.voiceOutputEnabled).toBe(true);
    expect(onebot.voiceModel).toBe('speecht5');
    expect(onebot.voiceName).toBe('af_heart');
    expect(onebot.voiceMaxChars).toBe(120);
    expect(onebot.historyArchiveEnabled).toBe(false);
    expect(onebot.historySearchEnabled).toBe(true);
    expect(onebot.antiRecallEnabled).toBe(false);
    expect(onebot.spamGuardEnabled).toBe(true);
    expect(onebot.sensitiveWords).toEqual(['坏词']);
    expect(onebot.quietHoursEnabled).toBe(true);
    expect(onebot.quietHoursRange).toEqual({ start: '22:30', end: '07:30', weekdaysOnly: true });
    expect(onebot.quietHoursMode).toBe('silent');
    expect(onebot.approvalRelayEnabled).toBe(true);
    expect(onebot.ownerIds).toEqual(['1']);
    expect(onebot.adminIds).toEqual(['2']);
  });

  it('onebot 渠道3 开关与子项原样写入 onebot_config', () => {
    const cfg = botToChannelConfig({
      id: 'bot-ob-batch3',
      platform: 'onebot',
      onebot: {
        enabled: true,
        groupAdminEnabled: true,
        groupAdminItems: { mute: true, kick: true },
        operationsEnabled: true,
        operationItems: { checkin: true, dailyReport: true },
        tokenSavingEnabled: true,
        tokenSavingThreshold: 60,
        agentToolsEnabled: true,
        agentToolsRoleAccess: 'admin',
        webhookToken: 'secret',
      },
    });
    expect(cfg).not.toBeNull();
    const custom = cfg?.custom as Record<string, string>;
    const onebot = JSON.parse(custom.onebot_config) as Record<string, unknown>;
    expect(onebot.groupAdminEnabled).toBe(true);
    expect(onebot.groupAdminItems).toEqual({ mute: true, kick: true });
    expect(onebot.operationsEnabled).toBe(true);
    expect(onebot.operationItems).toEqual({ checkin: true, dailyReport: true });
    expect(onebot.tokenSavingEnabled).toBe(true);
    expect(onebot.tokenSavingThreshold).toBe(60);
    expect(onebot.agentToolsEnabled).toBe(true);
    expect(onebot.agentToolsRoleAccess).toBe('admin');
    expect(onebot.webhookToken).toBe('secret');
  });

  it('qq ownerIds/adminIds 写入 bot_meta 且保留既有元数据', () => {
    const cfg = botToChannelConfig({
      id: 'bot-qq-roles',
      platform: 'qq',
      defaultModelId: 'model-a',
      allowedReplyUserIds: ['u-1'],
      qq: {
        appId: 'app',
        clientSecret: 'secret',
        ownerIds: ['10001', '10002'],
        adminIds: ['20001'],
      },
    });
    expect(cfg).not.toBeNull();
    const custom = cfg?.custom as Record<string, string>;
    const meta = JSON.parse(custom.bot_meta) as Record<string, unknown>;
    expect(meta.ownerIds).toEqual(['10001', '10002']);
    expect(meta.adminIds).toEqual(['20001']);
    // info 既有元数据不被覆盖
    expect(meta.model).toBe('model-a');
    expect(meta.allowed_user_ids).toEqual(['u-1']);
    expect(JSON.parse(custom.qq_access)).toEqual({ c2c: 'allowlist', group: 'allowlist' });
  });
});

describe('keyOf', () => {
  it('关联键格式', () => {
    expect(keyOf('telegram', 'bot-1')).toBe('telegram:bot-1');
  });
});
