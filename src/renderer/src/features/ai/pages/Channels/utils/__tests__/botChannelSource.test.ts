// info Bots 渠道映射测试：平台过滤、状态归一、组状态与表单写入
import {
  groupBotIntegrations,
  integrationKey,
  mapBotAgents,
  type BotIntegrationConfig,
} from '../botChannelSource';
import { applyChannelForm, removeBotIntegrations } from '../botChannelForm';

// info 构造测试集成（允许指定不受支持的平台）
const integration = (
  id: string,
  platform: string,
  enabled: boolean,
): BotIntegrationConfig => ({
  id,
  name: id,
  platform: platform as BotIntegrationConfig['platform'],
  enabled,
});

// info 仅支持的平台进入列表
describe('groupBotIntegrations', () => {
  it('过滤非支持平台并按平台聚合账号状态', () => {
    const groups = groupBotIntegrations(
      [
        integration('bot-1', 'telegram', true),
        integration('bot-2', 'slack', false),
        integration('manual-1', 'manual', true),
      ],
      {
        'telegram:bot-1': { state: 'running' },
        'slack:bot-2': { state: 'stopped' },
      },
      {},
    );

    expect(groups.map((group) => group.channelType)).toEqual(['telegram', 'slack']);
    expect(groups[0]).toMatchObject({ status: 'connected' });
    expect(groups[0].accounts[0]).toMatchObject({
      accountId: 'bot-1',
      status: 'connected',
      enabled: true,
    });
    expect(groups[1]).toMatchObject({ status: 'disconnected' });
    expect(groups[1].accounts[0]).toMatchObject({
      accountId: 'bot-2',
      status: 'disconnected',
      enabled: false,
    });
  });

  it('错误状态携带最近错误摘要', () => {
    const groups = groupBotIntegrations(
      [integration('bot-1', 'telegram', true)],
      { 'telegram:bot-1': { state: 'error', errorSummary: '鉴权失败' } },
      {},
    );

    expect(groups[0].status).toBe('error');
    expect(groups[0].accounts[0]).toMatchObject({
      status: 'error',
      lastError: '鉴权失败',
    });
  });

  it('本地乐观状态覆盖服务端状态', () => {
    const groups = groupBotIntegrations(
      [integration('bot-1', 'telegram', true)],
      { 'telegram:bot-1': { state: 'stopped' } },
      { 'telegram:bot-1': 'connecting' },
    );

    expect(groups[0].accounts[0].status).toBe('connecting');
  });

  it('空列表返回空分组', () => {
    expect(groupBotIntegrations([], {}, {})).toEqual([]);
  });
});

// info Agent 选项归一
describe('mapBotAgents', () => {
  it('映射 id/name 并标记非默认', () => {
    expect(mapBotAgents({ ok: true, agents: [{ id: 'a1', name: '助手' }] })).toEqual([
      { id: 'a1', name: '助手', isDefault: false },
    ]);
  });

  it('响应失败返回空列表', () => {
    expect(mapBotAgents({ ok: false })).toEqual([]);
  });
});

// info 启停/绑定补丁与删除
describe('bots 集成补丁', () => {
  it('按平台与账号更新 agentId', () => {
    const next = applyChannelForm(
      [integration('bot-1', 'telegram', true)],
      {
        channelType: 'telegram',
        accountId: 'bot-1',
        name: 'Telegram',
        enabled: true,
        bot_token: 'token',
        agentId: 'agent-1',
      },
    );
    expect(next[0]).toMatchObject({ agentId: 'agent-1' });
  });

  it('新增时生成对应平台凭证配置', () => {
    const next = applyChannelForm([], {
      channelType: 'feishu',
      accountId: 'bot-new',
      name: '飞书助手',
      enabled: true,
      app_id: 'app',
      app_secret: 'secret',
      encrypt_key: 'enc',
      verification_token: 'verify',
      allowed_chat_ids: ['chat-1'],
    });
    expect(next[0]).toMatchObject({
      id: 'bot-new',
      platform: 'feishu',
      feishu: {
        appId: 'app',
        appSecret: 'secret',
        encryptKey: 'enc',
        verificationToken: 'verify',
        allowedChatIds: ['chat-1'],
      },
    });
  });

  it('按账号或平台删除集成', () => {
    const integrations = [
      integration('bot-1', 'telegram', true),
      integration('bot-2', 'telegram', true),
      integration('bot-3', 'slack', true),
    ];
    expect(
      removeBotIntegrations(integrations, 'telegram', 'bot-1').map((item) => item.id),
    ).toEqual(['bot-2', 'bot-3']);
    expect(removeBotIntegrations(integrations, 'telegram').map((item) => item.id)).toEqual([
      'bot-3',
    ]);
  });

  it('集成键由平台与账号组成', () => {
    expect(integrationKey('telegram', 'bot-1')).toBe('telegram:bot-1');
  });
});
