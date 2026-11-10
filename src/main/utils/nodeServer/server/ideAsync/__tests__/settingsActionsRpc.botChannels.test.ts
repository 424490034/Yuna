/**
 * settingsActionsRpc.botChannels.test — Bot→Channels 桥接 action 测试
 * 覆盖：syncBotChannels 幂等/单项失败不阻塞/skip 计数；botChannelStatus 四态/缺省兜底
 */

// info 隔离窗口模块重依赖链（本套件仅测桥接 action 逻辑路径）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastYunaUiSettings: jest.fn(),
}));
// info 隔离 workspaceRpc 重依赖链（undici/MCP 全局缺失问题），readIdeWorkspaceRoot 返回 null（无工作区）
jest.mock('../workspaceRpc', () => ({
  readIdeWorkspaceRoot: () => null,
}));

// info channels handler 桥接层 mock：记录调用、可控失败
const calls = {
  config: [] as Array<Record<string, unknown>>,
  connect: [] as Array<Record<string, unknown>>,
  disconnect: [] as Array<Record<string, unknown>>,
  del: [] as Array<Record<string, unknown>>,
  failConnectKey: '' as string,
};

jest.mock('../../channels/index', () => ({
  channelConfig: jest.fn(async (p: { data: Record<string, unknown> }) => {
    calls.config.push(p.data);
    return { success: true };
  }),
  channelConnect: jest.fn(async (p: { data: { channelType: string; accountId: string } }) => {
    calls.connect.push(p.data);
    if (calls.failConnectKey === `${p.data.channelType}:${p.data.accountId}`) {
      throw new Error('token invalid');
    }
    return { success: true };
  }),
  channelDisconnect: jest.fn(async (p: { data: { channelType: string; accountId: string } }) => {
    calls.disconnect.push(p.data);
    return { success: true };
  }),
  channelDelete: jest.fn(async (p: { data: { channelType: string; accountId?: string } }) => {
    calls.del.push(p.data);
    return { success: true };
  }),
  channelLogBuffer: {
    get: (key: string) =>
      key === 'telegram:bot-err'
        ? [{ timestamp: 1, level: 'error', message: 'connect failed' }]
        : [],
  },
}));

// info SQLite 服务 mock：元素形状与真实列一致（{ type, config, agentId, isActive }），首次空、二次含首次写入
let stored: Array<{ type: string; config: Record<string, unknown>; agentId?: string; isActive?: boolean }> = [];
jest.mock('../../../../../data/services/AgentChannelService', () => ({
  agentChannelService: {
    listChannels: async (q: { type: string }) =>
      stored.filter((c) => c.type === q.type),
  },
}));

// info 适配器条目（onebot 在线态探测用；默认空表示无运行实例）
let registryEntries: Record<string, { adapter: { healthCheck: () => Promise<{ healthy: boolean; detail?: string; lastHeartbeatAt: number }> } }> = {};

// info registry mock：账号在线状态 + 适配器条目
jest.mock('../../channels/ChannelAdapterRegistry', () => ({
  channelAdapterRegistry: {
    getChannelAccounts: async () => ({
      success: true,
      channels: [
        {
          channelType: 'telegram',
          status: 'connected',
          accounts: [
            { channelType: 'telegram', accountId: 'bot-on', status: 'connected', agentId: 'm1', enabled: true },
            { channelType: 'telegram', accountId: 'bot-err', status: 'disconnected', agentId: 'm1', enabled: true },
          ],
        },
      ],
    }),
    getAdapterEntry: (key: string) => registryEntries[key],
  },
}));

import settingsActionsRpc from '../settingsActionsRpc';

type Props = Parameters<typeof settingsActionsRpc>[0];

/** 构造 RPC 入参 */
function makeProps(action: string, payload: Record<string, unknown>): Props {
  return { requestBody: { body: { action, payload } } } as unknown as Props;
}

beforeEach(() => {
  stored = [];
  calls.config = [];
  calls.connect = [];
  calls.disconnect = [];
  calls.del = [];
  calls.failConnectKey = '';
  registryEntries = {};
});

describe('settings:syncBotChannels', () => {
  const tgBot = {
    id: 'bot-on',
    platform: 'telegram',
    enabled: true,
    telegram: { botToken: 'tk' },
  };

  it('幂等：无变更二次调用不重复 connect', async () => {
    await settingsActionsRpc(makeProps('settings:syncBotChannels', { integrations: [tgBot] }));
    const firstConnects = calls.connect.length;
    expect(firstConnects).toBe(1);
    // info 模拟 SQLite 已保存首次结果（channelConfig 写入的 config 即存储 config 列）
    stored = calls.config.map((cfg) => ({
      type: String(cfg.channelType),
      config: cfg,
      agentId: typeof cfg.agentId === 'string' ? cfg.agentId : undefined,
      isActive: true,
    }));

    const resp = await settingsActionsRpc(
      makeProps('settings:syncBotChannels', { integrations: [tgBot] }),
    );
    expect(resp.ok).toBe(true);
    expect(calls.connect.length).toBe(firstConnects);
  });

  it('单项失败不阻塞其余项', async () => {
    calls.failConnectKey = 'telegram:bot-bad';
    const resp = await settingsActionsRpc(
      makeProps('settings:syncBotChannels', {
        integrations: [
          { id: 'bot-bad', platform: 'telegram', telegram: { botToken: 'x' } },
          { id: 'bot-ok', platform: 'telegram', telegram: { botToken: 'y' } },
        ],
      }),
    );
    const results = resp.results as Array<{ id: string; ok: boolean }>;
    expect(results.find((r) => r.id === 'bot-bad')?.ok).toBe(false);
    expect(results.find((r) => r.id === 'bot-ok')?.ok).toBe(true);
    expect(resp.ok).toBe(true);
  });

  it('面板 UUID bot（custom.bot_meta）在移除后生成 delete', async () => {
    const uuid = '8f2a6c1e-1d2b-4c3a-9e4f-000000000001';
    stored = [
      {
        type: 'onebot',
        config: {
          channelType: 'onebot',
          accountId: uuid,
          custom: { bot_meta: JSON.stringify({ model: 'm1' }) },
        },
        isActive: true,
      },
    ];
    const resp = await settingsActionsRpc(
      makeProps('settings:syncBotChannels', { integrations: [] }),
    );
    expect(resp.ok).toBe(true);
    expect(calls.del).toEqual([{ channelType: 'onebot', accountId: uuid }]);
  });

  it('同一 accountId 从 onebot 切到 qq：旧 onebot delete + 新 qq upsert', async () => {
    const uuid = '8f2a6c1e-1d2b-4c3a-9e4f-000000000002';
    stored = [
      {
        type: 'onebot',
        config: {
          channelType: 'onebot',
          accountId: uuid,
          custom: { bot_meta: JSON.stringify({}) },
        },
        isActive: true,
      },
    ];
    await settingsActionsRpc(
      makeProps('settings:syncBotChannels', {
        integrations: [
          { id: uuid, platform: 'qq', qq: { appId: '102089000', clientSecret: 'sec-1' } },
        ],
      }),
    );
    expect(calls.config).toHaveLength(1);
    expect(calls.config[0]).toMatchObject({ channelType: 'qq', accountId: uuid });
    expect(calls.del).toEqual([{ channelType: 'onebot', accountId: uuid }]);
  });

  it('非法项 skip 计数', async () => {
    const resp = await settingsActionsRpc(
      makeProps('settings:syncBotChannels', {
        integrations: [tgBot, { id: 'x', platform: 'wechat' }],
      }),
    );
    expect(resp.ok).toBe(true);
    expect(resp.skipped).toBe(1);
  });
});

describe('settings:botChannelStatus', () => {
  it('四态判定：running/error/stopped/unbound', async () => {
    stored = [
      {
        type: 'telegram',
        config: { channelType: 'telegram', accountId: 'bot-on' },
        agentId: 'm1',
        isActive: true,
      },
      {
        type: 'telegram',
        config: { channelType: 'telegram', accountId: 'bot-err' },
        agentId: 'm1',
        isActive: true,
      },
    ];
    const resp = await settingsActionsRpc(
      makeProps('settings:botChannelStatus', {
        items: [
          { id: 'bot-on', platform: 'telegram' },
          { id: 'bot-err', platform: 'telegram' },
          { id: 'bot-off', platform: 'telegram' },
          { id: 'bot-nb', platform: 'slack' },
        ],
      }),
    );
    const statuses = resp.statuses as Array<{ id: string; state: string; errorSummary?: string }>;
    expect(statuses.find((s) => s.id === 'bot-on')?.state).toBe('running');
    expect(statuses.find((s) => s.id === 'bot-err')?.state).toBe('error');
    expect(statuses.find((s) => s.id === 'bot-err')?.errorSummary).toBe('connect failed');
    expect(statuses.find((s) => s.id === 'bot-off')?.state).toBe('stopped');
    expect(statuses.find((s) => s.id === 'bot-nb')?.state).toBe('stopped');
  });

  it('适配器条目在线即 running（不依赖旧账号快照）', async () => {
    registryEntries['wechat:bot-wx'] = {
      adapter: {
        healthCheck: async () => ({ healthy: true, lastHeartbeatAt: 1 }),
      },
    };
    const resp = await settingsActionsRpc(
      makeProps('settings:botChannelStatus', {
        items: [{ id: 'bot-wx', platform: 'wechat' }],
      }),
    );
    const statuses = resp.statuses as Array<{ id: string; state: string }>;
    expect(statuses[0]?.state).toBe('running');
  });

  it('缺省兜底 stopped（无配置无记录）', async () => {
    const resp = await settingsActionsRpc(
      makeProps('settings:botChannelStatus', { items: [{ id: 'ghost', platform: 'slack' }] }),
    );
    const statuses = resp.statuses as Array<{ id: string; state: string }>;
    expect(statuses[0]?.state).toBe('stopped');
  });

  it('onebot 协议端未连接时状态非 running 且 detail 含原因', async () => {
    registryEntries['onebot:bot-ob'] = {
      adapter: {
        healthCheck: async () => ({ healthy: false, detail: '协议端未连接', lastHeartbeatAt: 1 }),
      },
    };
    const resp = await settingsActionsRpc(
      makeProps('settings:botChannelStatus', {
        items: [{ id: 'bot-ob', platform: 'onebot' }],
      }),
    );
    const statuses = resp.statuses as Array<{ id: string; state: string; detail?: string }>;
    expect(statuses[0]?.state).not.toBe('running');
    expect(statuses[0]?.detail).toContain('协议端未连接');
  });

  it('onebot 协议端在线时判定 running', async () => {
    registryEntries['onebot:bot-ob'] = {
      adapter: {
        healthCheck: async () => ({ healthy: true, lastHeartbeatAt: 1 }),
      },
    };
    const resp = await settingsActionsRpc(
      makeProps('settings:botChannelStatus', {
        items: [{ id: 'bot-ob', platform: 'onebot' }],
      }),
    );
    const statuses = resp.statuses as Array<{ id: string; state: string }>;
    expect(statuses[0]?.state).toBe('running');
  });
});
