// info Channels 切源测试：列表/状态/绑定/启停/宿主附件/事件刷新/失败回滚
import { act, renderHook, waitFor } from '@testing-library/react';
import { NodeIPCServerUrl } from '../../../../../../consts/request';

// info 避免加载完整 yuna 面板入口
jest.mock('../../../../../../../packages/ide/src/features/yuna/panelEntry', () => ({
  installPlatformYunaShell: jest.fn(),
}));

// info 捕获宿主表单请求配置，验证表单能力仍走宿主路由
const mockFormFetcher = jest.fn();
jest.mock('../../../../../../hooks/useRequest', () => ({
  useRequest: jest.fn(() => [{ data: null, loading: false }, mockFormFetcher]),
}));

import { useRequest } from '../../../../../../hooks/useRequest';
import type { BotIntegrationConfig } from '../../utils/botChannelSource';
import { useChannels } from '../useChannels';

// info 单个 bot 集成样例
const botIntegration: BotIntegrationConfig = {
  id: 'bot-1',
  name: 'Telegram 助手',
  platform: 'telegram',
  enabled: true,
  telegram: { botToken: 'token-1', allowedChatIds: ['1'] },
};

// info 测试壳句柄
interface TestShell {
  invoke: jest.Mock;
  settings: { bots: { integrations: unknown[] } };
}

// info 安装测试壳并返回可变设置快照
const installShell = (initial: BotIntegrationConfig[] = [botIntegration]): TestShell => {
  const state: TestShell['settings'] = { bots: { integrations: initial } };
  const invoke = jest.fn(async (channel: string, payload?: unknown): Promise<unknown> => {
    if (channel === 'settings:get') {
      return state;
    }
    if (channel === 'settings:set') {
      const patch = (payload ?? {}) as { bots?: { integrations?: unknown[] } };
      if (patch.bots?.integrations) {
        state.bots.integrations = patch.bots.integrations;
      }
      return { ok: true };
    }
    if (channel === 'settings:syncBotChannels') {
      const body = (payload ?? {}) as { integrations?: Array<{ id: string }> };
      return {
        ok: true,
        skipped: 0,
        results: (body.integrations ?? []).map((item) => ({ id: item.id, ok: true })),
      };
    }
    if (channel === 'settings:botChannelStatus') {
      return { ok: true, statuses: [{ id: 'bot-1', state: 'running' }] };
    }
    if (channel === 'settings:listBotAgents') {
      return {
        ok: true,
        agents: [{ id: 'agent-1', name: '默认助手', permissionMode: 'default' }],
      };
    }
    return { ok: true };
  });
  (window as unknown as { yunaShell?: { invoke: jest.Mock } }).yunaShell = { invoke };
  return { invoke, settings: state };
};

// info 清理测试壳与 IPC
const clearShell = (): void => {
  delete (window as unknown as { yunaShell?: unknown }).yunaShell;
  delete (window as unknown as { electron?: unknown }).electron;
};

describe('useChannels', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFormFetcher.mockResolvedValue({ data: { success: true, values: {} } });
  });

  afterEach(() => {
    clearShell();
  });

  it('列表与状态读 settings:get bots.integrations + botChannelStatus，Agent 读 listBotAgents', async () => {
    const shell = installShell([
      botIntegration,
      { id: 'bot-off', name: 'Slack', platform: 'slack', enabled: false },
      {
        id: 'manual-1',
        name: '手工渠道',
        platform: 'manual' as BotIntegrationConfig['platform'],
        enabled: true,
      },
    ]);

    const { result } = renderHook(() => useChannels());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(shell.invoke).toHaveBeenCalledWith('settings:get');
    expect(shell.invoke).toHaveBeenCalledWith('settings:botChannelStatus', {
      items: [
        { id: 'bot-1', platform: 'telegram' },
        { id: 'bot-off', platform: 'slack' },
      ],
    });
    expect(shell.invoke).toHaveBeenCalledWith('settings:listBotAgents', {});

    // info 非 bot / 非支持平台不进入列表
    expect(result.current.channels.map((group) => group.channelType)).toEqual([
      'telegram',
      'slack',
    ]);
    expect(result.current.channels[0].status).toBe('connected');
    expect(result.current.channels[0].accounts[0]).toMatchObject({
      accountId: 'bot-1',
      name: 'Telegram 助手',
      status: 'connected',
      enabled: true,
    });
    expect(result.current.channels[1].accounts[0]).toMatchObject({
      accountId: 'bot-off',
      status: 'disconnected',
      enabled: false,
    });
    expect(result.current.agents[0]).toMatchObject({ id: 'agent-1', name: '默认助手' });
  });

  it('绑定 Agent 写 bots.integrations 并触发 syncBotChannels', async () => {
    const shell = installShell();

    const { result } = renderHook(() => useChannels());
    await waitFor(() => expect(result.current.loading).toBe(false));

    let response = { success: false } as { success: boolean; error?: string };
    await act(async () => {
      response = await result.current.bindAgent({
        channelType: 'telegram',
        accountId: 'bot-1',
        agentId: 'agent-9',
      });
    });

    expect(response.success).toBe(true);
    const saveCall = shell.invoke.mock.calls.find(([channel]) => channel === 'settings:set');
    expect(saveCall?.[1]).toMatchObject({
      bots: { integrations: [{ id: 'bot-1', agentId: 'agent-9' }] },
    });
    const syncCall = shell.invoke.mock.calls.find(
      ([channel]) => channel === 'settings:syncBotChannels',
    );
    expect(syncCall?.[1]).toMatchObject({
      integrations: [{ id: 'bot-1', agentId: 'agent-9' }],
    });
  });

  it('清除绑定从 bots.integrations 移除 agentId', async () => {
    const shell = installShell([{ ...botIntegration, agentId: 'agent-old' }]);

    const { result } = renderHook(() => useChannels());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.clearBinding({ channelType: 'telegram', accountId: 'bot-1' });
    });

    const saveCall = shell.invoke.mock.calls.find(([channel]) => channel === 'settings:set');
    const saved = (saveCall?.[1] as { bots: { integrations: Array<Record<string, unknown>> } })
      .bots.integrations[0];
    expect(saved).not.toHaveProperty('agentId');
  });

  it('连接/断开通过 syncBotChannels 启停并持久化 enabled', async () => {
    const shell = installShell([{ ...botIntegration, enabled: false }]);

    const { result } = renderHook(() => useChannels());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.connect({ channelType: 'telegram', accountId: 'bot-1' });
    });
    const connectSave = shell.invoke.mock.calls.find(
      ([channel, payload]) =>
        channel === 'settings:set' &&
        (payload as { bots: { integrations: Array<{ enabled: boolean }> } }).bots
          .integrations[0].enabled === true,
    );
    expect(connectSave).toBeDefined();

    await act(async () => {
      await result.current.disconnect({ channelType: 'telegram', accountId: 'bot-1' });
    });
    const disconnectSave = shell.invoke.mock.calls.find(
      ([channel, payload]) =>
        channel === 'settings:set' &&
        (payload as { bots: { integrations: Array<{ enabled: boolean }> } }).bots
          .integrations[0].enabled === false,
    );
    expect(disconnectSave).toBeDefined();
    expect(
      shell.invoke.mock.calls.filter(([channel]) => channel === 'settings:syncBotChannels'),
    ).toHaveLength(2);
  });

  it('同步失败可见并回滚设置与本地状态', async () => {
    const shell = installShell([{ ...botIntegration, enabled: false }]);
    shell.invoke.mockImplementation(async (channel: string, payload?: unknown) => {
      if (channel === 'settings:get') {
        return shell.settings;
      }
      if (channel === 'settings:set') {
        const patch = (payload ?? {}) as { bots?: { integrations?: unknown[] } };
        if (patch.bots?.integrations) {
          shell.settings.bots.integrations = patch.bots.integrations;
        }
        return { ok: true };
      }
      if (channel === 'settings:syncBotChannels') {
        return { ok: true, skipped: 0, results: [{ id: 'bot-1', ok: false, error: '连接失败' }] };
      }
      if (channel === 'settings:botChannelStatus') {
        return { ok: true, statuses: [{ id: 'bot-1', state: 'stopped' }] };
      }
      if (channel === 'settings:listBotAgents') {
        return { ok: true, agents: [] };
      }
      return { ok: true };
    });

    const { result } = renderHook(() => useChannels());
    await waitFor(() => expect(result.current.loading).toBe(false));

    let response = { success: true } as { success: boolean; error?: string };
    await act(async () => {
      response = await result.current.connect({ channelType: 'telegram', accountId: 'bot-1' });
    });

    expect(response.success).toBe(false);
    expect(response.error).toBe('连接失败');
    // info 最后一次写入为回滚后的原配置
    const setCalls = shell.invoke.mock.calls.filter(([channel]) => channel === 'settings:set');
    const lastPayload = setCalls[setCalls.length - 1]?.[1] as {
      bots: { integrations: Array<{ enabled: boolean }> };
    };
    expect(lastPayload.bots.integrations[0].enabled).toBe(false);
    expect(result.current.channels[0].accounts[0].enabled).toBe(false);
  });

  it('设置保存失败时不执行同步并返回错误', async () => {
    const shell = installShell([{ ...botIntegration, enabled: false }]);
    shell.invoke.mockImplementation(async (channel: string) => {
      if (channel === 'settings:get') {
        return shell.settings;
      }
      if (channel === 'settings:set') {
        return { ok: false, error: '保存失败' };
      }
      if (channel === 'settings:botChannelStatus') {
        return { ok: true, statuses: [] };
      }
      if (channel === 'settings:listBotAgents') {
        return { ok: true, agents: [] };
      }
      return { ok: true };
    });

    const { result } = renderHook(() => useChannels());
    await waitFor(() => expect(result.current.loading).toBe(false));

    let response = { success: true } as { success: boolean; error?: string };
    await act(async () => {
      response = await result.current.connect({ channelType: 'telegram', accountId: 'bot-1' });
    });

    expect(response).toMatchObject({ success: false, error: '保存失败' });
    expect(
      shell.invoke.mock.calls.filter(([channel]) => channel === 'settings:syncBotChannels'),
    ).toHaveLength(0);
  });

  it('channel.status_changed 事件触发状态刷新', async () => {
    const shell = installShell();
    const handlers: Record<string, () => void> = {};
    (window as unknown as {
      electron?: {
        ipcRenderer: {
          on: (channel: string, callback: () => void) => () => void;
        };
      };
    }).electron = {
      ipcRenderer: {
        on: (channel, callback) => {
          handlers[channel] = callback;
          return jest.fn();
        },
      },
    };

    const { result } = renderHook(() => useChannels());
    await waitFor(() => expect(result.current.loading).toBe(false));
    const initialCalls = shell.invoke.mock.calls.filter(([channel]) => channel === 'settings:get')
      .length;

    await act(async () => {
      handlers['channel.status_changed']();
    });

    await waitFor(() =>
      expect(
        shell.invoke.mock.calls.filter(([channel]) => channel === 'settings:get').length,
      ).toBeGreaterThan(initialCalls),
    );
  });

  it('表单读取仍走宿主 ChannelsForm 路由', async () => {
    installShell();

    const { result } = renderHook(() => useChannels());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.getForm({ channelType: 'telegram', accountId: 'bot-1' });
    });

    const config = (useRequest as jest.Mock).mock.calls[0][0] as { url: string };
    expect(config.url).toBe(NodeIPCServerUrl.ChannelsForm);
    expect(mockFormFetcher).toHaveBeenCalledWith({
      data: { channelType: 'telegram', accountId: 'bot-1' },
    });
  });
});
