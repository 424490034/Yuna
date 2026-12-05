/**
 * @jest-environment node
 */
// info McpClientRuntime 运行时挂载生命周期测试：登记 / 冲突 / 覆盖 / 连接 / 卸载

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock('../ServerLogBuffer', () => ({
  mcpServerLogBuffer: {
    append: jest.fn(),
    get: jest.fn().mockReturnValue([]),
    clearAll: jest.fn(),
    remove: jest.fn(),
  },
}));

jest.mock('../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    getById: jest.fn().mockResolvedValue(null),
    getAll: jest.fn().mockResolvedValue([]),
    updateConfig: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('@modelcontextprotocol/sdk/client/index.js', () => ({
  Client: jest.fn().mockImplementation(() => ({
    connect: jest.fn().mockResolvedValue(undefined),
    listTools: jest.fn().mockResolvedValue({ tools: [] }),
    listResources: jest.fn().mockResolvedValue({ resources: [] }),
    listPrompts: jest.fn().mockResolvedValue({ prompts: [] }),
    getServerVersion: jest.fn().mockReturnValue({ version: '1.0.0' }),
    ping: jest.fn().mockResolvedValue({}),
    close: jest.fn().mockResolvedValue(undefined),
    setNotificationHandler: jest.fn(),
  })),
}));

jest.mock('../transport/index', () => ({
  createTransport: jest.fn(),
  getTransportCandidates: jest.fn().mockReturnValue(null),
  isTransportFallbackError: jest.fn().mockReturnValue(false),
  runTransportFallback: jest.fn(async (
    _candidates: unknown,
    attempt: (type: string | undefined) => Promise<unknown>,
  ) => attempt(undefined)),
}));

import { McpClientRuntime } from '../McpClientRuntime';
import { createTransport } from '../transport/index';
import type { McpServerConfig } from '../types';

// info 构造挂载配置
function makeConfig(id: string, name: string): McpServerConfig {
  return {
    id,
    name,
    transport: 'stdio',
    command: 'node',
    args: [],
    env: {},
    autoStart: false,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: false,
    createdAt: 0,
    updatedAt: 0,
  };
}

describe('McpClientRuntime 运行时挂载', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (createTransport as jest.Mock).mockResolvedValue({});
  });

  afterEach(async () => {
    for (const record of McpClientRuntime.listMountedServers()) {
      await McpClientRuntime.disconnect(record.serverId);
      McpClientRuntime.unmountServer(record.serverId);
      McpClientRuntime.removeRuntimeEntry(record.serverId);
    }
  });

  it('挂载后 list/describe 可见，连接走挂载配置而非持久配置', async () => {
    const result = McpClientRuntime.mountServer(makeConfig('m1', 'one'), {
      existingConfigIds: new Set(),
    });
    expect(result.ok).toBe(true);
    expect(McpClientRuntime.getMountedConfig('m1')?.name).toBe('one');
    expect(McpClientRuntime.getServerOrigin('m1')).toBe('mounted');
    expect(McpClientRuntime.listMountedServers().map((item) => item.serverId)).toEqual(['m1']);

    const info = await McpClientRuntime.connect('m1');
    expect(info.status).toBe('connected');
    const call = (createTransport as jest.Mock).mock.calls[0][0] as {
      config: McpServerConfig;
    };
    expect(call.config).toMatchObject({ id: 'm1', command: 'node' });
  });

  it('配置定义同名时拒绝挂载，replace 允许覆盖', () => {
    expect(
      McpClientRuntime.mountServer(makeConfig('m1', 'one'), {
        existingConfigIds: new Set(['m1']),
      }),
    ).toEqual({ ok: false, error: 'config-conflict' });

    expect(
      McpClientRuntime.mountServer(makeConfig('m1', 'one'), {
        existingConfigIds: new Set(),
      }).ok,
    ).toBe(true);
    expect(
      McpClientRuntime.mountServer(makeConfig('m1', 'two'), {
        existingConfigIds: new Set(),
        replace: true,
      }).ok,
    ).toBe(true);
    expect(McpClientRuntime.getMountedConfig('m1')?.name).toBe('two');
  });

  it('卸载移除挂载并清理显式 scope 与运行时条目', async () => {
    McpClientRuntime.mountServer(makeConfig('m1', 'one'), {
      existingConfigIds: new Set(),
      oauthScope: 'read write',
    });
    expect(McpClientRuntime.getExplicitOAuthScope('m1')).toBe('read write');

    McpClientRuntime.unmountServer('m1');
    McpClientRuntime.removeRuntimeEntry('m1');
    expect(McpClientRuntime.getMountedConfig('m1')).toBeUndefined();
    expect(McpClientRuntime.getExplicitOAuthScope('m1')).toBeUndefined();
    expect(McpClientRuntime.unmountServer('m1')).toBeUndefined();
  });

  it('reload reconcile 丢弃与配置同名的挂载', () => {
    McpClientRuntime.mountServer(makeConfig('m1', 'one'), { existingConfigIds: new Set() });
    McpClientRuntime.mountServer(makeConfig('m2', 'two'), { existingConfigIds: new Set() });
    const dropped = McpClientRuntime.reconcileMountedServers(new Set(['m1']));
    expect(dropped.map((item) => item.serverId)).toEqual(['m1']);
    expect(McpClientRuntime.listMountedServers().map((item) => item.serverId)).toEqual(['m2']);
  });
});
