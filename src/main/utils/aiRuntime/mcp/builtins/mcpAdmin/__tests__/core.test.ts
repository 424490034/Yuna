// info MCP 管理工具核心单测
// info 通过注入 McpAdminDeps 替身验证安装/卸载/回滚/节流/审批/凭证脱敏链路

import { describe, it, expect } from '@jest/globals';
import { BUILTIN_SEED } from '../../seed';
import type {
  CreateMcpServerParams,
  McpServerConfig,
  McpServerRuntimeInfo,
  McpServerRuntimeState,
  McpTool,
} from '../../../types';
import { createMcpAdminRuntimeState, runMcpInstall, runMcpUninstall } from '../core';
import type {
  McpAdminAuditEntry,
  McpAdminDeps,
  McpAdminInstallPlan,
} from '../types';

// info 依赖替身调用记录
interface DepsCallLog {
  // info 写入配置参数
  added: CreateMcpServerParams[];
  // info 删除的 serverId
  removed: string[];
  // info 握手的 serverId
  connected: string[];
  // info 工具刷新次数
  refreshCount: number;
  // info 审计记录
  audits: McpAdminAuditEntry[];
}

// info 构造完整 server 配置
function makeConfig(
  id: string,
  name: string,
  overrides: Partial<McpServerConfig> = {},
): McpServerConfig {
  return {
    id,
    name,
    transport: 'stdio',
    command: 'npx',
    args: ['pkg'],
    autoStart: true,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: false,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: false,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

// info 构造工具列表
function makeTools(serverId: string, count: number): McpTool[] {
  return Array.from({ length: count }, (_item, index) => ({
    name: `tool_${index}`,
    inputSchema: {},
    serverId,
    serverName: 'mcp',
  }));
}

// info 依赖替身配置
interface DepsOptions {
  // info 预置 server 列表
  servers?: McpServerConfig[];
  // info 握手状态
  connectStatus?: McpServerRuntimeState;
  // info 握手错误
  connectError?: string;
  // info 写入配置错误
  addError?: Error;
  // info 删除配置错误
  removeError?: Error;
  // info 刷新错误
  refreshError?: Error;
  // info 工具数量
  toolCount?: number;
  // info 审批结果注入
  confirm?: (plan: McpAdminInstallPlan) => Promise<boolean>;
}

// info 构造依赖替身与调用记录
function createDeps(options: DepsOptions = {}): {
  deps: McpAdminDeps;
  logs: DepsCallLog;
  servers: McpServerConfig[];
} {
  const servers = [...(options.servers ?? [])];
  const logs: DepsCallLog = {
    added: [],
    removed: [],
    connected: [],
    refreshCount: 0,
    audits: [],
  };
  let sequence = 0;

  const deps: McpAdminDeps = {
    listServers: async () => servers.map((server) => ({ ...server })),
    addServer: async (params: CreateMcpServerParams) => {
      logs.added.push(params);
      if (options.addError) {
        throw options.addError;
      }
      sequence += 1;
      const created: McpServerConfig = {
        ...params,
        id: `srv-${sequence}`,
        createdAt: 0,
        updatedAt: 0,
      };
      servers.push(created);
      return created;
    },
    removeServer: async (serverId: string) => {
      logs.removed.push(serverId);
      if (options.removeError) {
        throw options.removeError;
      }
      const index = servers.findIndex((server) => server.id === serverId);
      if (index >= 0) {
        servers.splice(index, 1);
      }
    },
    connectServer: async (serverId: string): Promise<McpServerRuntimeInfo> => {
      logs.connected.push(serverId);
      return {
        serverId,
        status: options.connectStatus ?? 'connected',
        ...(options.connectError ? { error: options.connectError } : {}),
      };
    },
    refreshTools: async () => {
      logs.refreshCount += 1;
      if (options.refreshError) {
        throw options.refreshError;
      }
    },
    listTools: async (serverId: string) => makeTools(serverId, options.toolCount ?? 2),
    getRuntimeInfo: (serverId: string): McpServerRuntimeInfo => ({
      serverId,
      status: options.connectStatus ?? 'connected',
    }),
    audit: (entry: McpAdminAuditEntry) => {
      logs.audits.push(entry);
    },
    ...(options.confirm ? { confirm: options.confirm } : {}),
  };

  return { deps, logs, servers };
}

describe('McpAdmin 安装审批档', () => {
  it('合法 stdio 安装：写配置 → 握手 → 刷新工具', async () => {
    const { deps, logs } = createDeps({ toolCount: 3 });
    const result = await runMcpInstall(
      { name: 'my-mcp', transport: 'stdio', command: 'npx', args: ['pkg'] },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(true);
    expect(result.status).toBe('connected');
    expect(result.toolCount).toBe(3);
    expect(logs.added).toHaveLength(1);
    expect(logs.added[0]).toMatchObject({
      name: 'my-mcp',
      transport: 'stdio',
      command: 'npx',
      autoApproveTools: [],
      isTrusted: false,
      source: 'agent',
    });
    expect(logs.connected).toHaveLength(1);
    expect(logs.refreshCount).toBe(1);
    expect(logs.audits[0].outcome).toBe('success');
  });

  it('同名同构安装幂等返回既有 serverId，不重复写入', async () => {
    const { deps, logs } = createDeps({
      servers: [makeConfig('existing', 'my-mcp', { command: 'npx', args: ['pkg'] })],
      toolCount: 1,
    });
    const result = await runMcpInstall(
      { name: 'my-mcp', transport: 'stdio', command: 'npx', args: ['pkg'] },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(true);
    expect(result.serverId).toBe('existing');
    expect(logs.added).toHaveLength(0);
    expect(logs.audits[0].outcome).toBe('idempotent');
  });

  it('重复名称但配置不同：返回 name_conflict 且不写配置', async () => {
    const { deps, logs } = createDeps({
      servers: [makeConfig('existing', 'my-mcp', { command: 'uvx', args: ['other'] })],
    });
    const result = await runMcpInstall(
      { name: 'my-mcp', transport: 'stdio', command: 'npx', args: ['pkg'] },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('name_conflict');
    expect(logs.added).toHaveLength(0);
    expect(logs.audits[0].outcome).toBe('failure');
  });

  it('非法 transport 拒绝', async () => {
    const { deps, logs } = createDeps();
    const result = await runMcpInstall(
      { name: 'bad', transport: 'inMemory' },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('invalid_transport');
    expect(logs.added).toHaveLength(0);
  });

  it('非法 command（路径/白名单外）拒绝', async () => {
    const { deps, logs } = createDeps();
    const pathResult = await runMcpInstall(
      { name: 'bad-cmd', transport: 'stdio', command: './evil.sh' },
      deps,
      createMcpAdminRuntimeState(),
    );
    const allowResult = await runMcpInstall(
      { name: 'bad-cmd2', transport: 'stdio', command: 'bash', args: ['-c', 'echo'] },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(pathResult.errorCode).toBe('invalid_command');
    expect(allowResult.errorCode).toBe('invalid_command');
    expect(logs.added).toHaveLength(0);
  });

  it('禁止 -y/--yes 静默确认参数', async () => {
    const { deps, logs } = createDeps();
    const result = await runMcpInstall(
      { name: 'silent', transport: 'stdio', command: 'npx', args: ['-y', 'pkg'] },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('invalid_args');
    expect(logs.added).toHaveLength(0);
  });

  it('启动握手失败回滚配置并返回可读错误', async () => {
    const { deps, logs } = createDeps({
      connectStatus: 'error',
      connectError: 'spawn failed',
    });
    const result = await runMcpInstall(
      { name: 'broken', transport: 'stdio', command: 'npx', args: ['pkg'] },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('connect_failed');
    expect(result.error).toContain('spawn failed');
    expect(result.serverId).toBeDefined();
    expect(logs.removed).toEqual([result.serverId]);
    expect(logs.refreshCount).toBe(0);
  });

  it('工具刷新失败回滚配置', async () => {
    const { deps, logs } = createDeps({ refreshError: new Error('refresh failed') });
    const result = await runMcpInstall(
      { name: 'refresh-broken', transport: 'stdio', command: 'npx', args: ['pkg'] },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('connect_failed');
    expect(logs.removed).toHaveLength(1);
  });

  it('autoStart=false 只写配置不握手', async () => {
    const { deps, logs } = createDeps();
    const result = await runMcpInstall(
      { name: 'lazy', transport: 'stdio', command: 'npx', args: ['pkg'], autoStart: false },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(true);
    expect(result.status).toBe('disconnected');
    expect(logs.added).toHaveLength(1);
    expect(logs.connected).toHaveLength(0);
    expect(logs.refreshCount).toBe(0);
  });

  it('审批拒绝：不写配置且标记 needsApproval', async () => {
    const { deps, logs } = createDeps({ confirm: async () => false });
    const result = await runMcpInstall(
      { name: 'denied', transport: 'stdio', command: 'npx', args: ['pkg'] },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('approval_denied');
    expect(result.needsApproval).toBe(true);
    expect(logs.added).toHaveLength(0);
    expect(logs.audits[0].outcome).toBe('rejected');
  });

  it('同名重复安装触发节流', async () => {
    const { deps, logs } = createDeps();
    const state = createMcpAdminRuntimeState();
    const first = await runMcpInstall(
      { name: 'throttle', transport: 'stdio', command: 'npx', args: ['pkg'] },
      deps,
      state,
    );
    const second = await runMcpInstall(
      { name: 'throttle', transport: 'stdio', command: 'npx', args: ['pkg'] },
      deps,
      state,
    );

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    expect(second.errorCode).toBe('rate_limited');
    expect(logs.added).toHaveLength(1);
    expect(logs.audits.some((entry) => entry.outcome === 'throttled')).toBe(true);
  });

  it('header/env 携带凭证被拒绝', async () => {
    const { deps, logs } = createDeps();
    const headerResult = await runMcpInstall(
      {
        name: 'remote-secret',
        transport: 'sse',
        url: 'https://example.com/mcp',
        headers: { Authorization: 'Bearer secret-value' },
      },
      deps,
      createMcpAdminRuntimeState(),
    );
    const envResult = await runMcpInstall(
      {
        name: 'local-secret',
        transport: 'stdio',
        command: 'npx',
        args: ['pkg'],
        env: { GITHUB_TOKEN: 'env-secret-value' },
      },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(headerResult.errorCode).toBe('credentials_not_accepted');
    expect(envResult.errorCode).toBe('credentials_not_accepted');
    expect(JSON.stringify(logs.audits)).not.toContain('secret-value');
    expect(JSON.stringify(logs.audits)).not.toContain('env-secret-value');
    expect(logs.added).toHaveLength(0);
  });

  it('审计日志不含环境变量值与敏感查询参数', async () => {
    const { deps, logs } = createDeps();
    await runMcpInstall(
      {
        name: 'audit-safe',
        transport: 'stdio',
        command: 'npx',
        args: ['pkg'],
        env: { PLAIN_VALUE: 'plain-secret-value' },
      },
      deps,
      createMcpAdminRuntimeState(),
    );
    await runMcpInstall(
      {
        name: 'audit-url',
        transport: 'streamableHttp',
        url: 'https://example.com/mcp?token=url-secret-value',
      },
      deps,
      createMcpAdminRuntimeState(),
    );

    const serialized = JSON.stringify(logs.audits);
    expect(serialized).not.toContain('plain-secret-value');
    expect(serialized).not.toContain('url-secret-value');
    expect(serialized).toContain('***');
  });
});

describe('McpAdmin 卸载', () => {
  it('卸载普通 server 成功', async () => {
    const { deps, logs } = createDeps({
      servers: [makeConfig('manual-1', 'manual-server', { isBuiltin: false, source: 'manual' })],
    });
    const result = await runMcpUninstall(
      { name: 'manual-server' },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(true);
    expect(result.serverId).toBe('manual-1');
    expect(logs.removed).toEqual(['manual-1']);
    expect(logs.audits[0].outcome).toBe('success');
  });

  it('内置 server 不可卸载', async () => {
    const { deps, logs } = createDeps({
      servers: [makeConfig('builtin.memory', 'memory', { isBuiltin: true, source: 'builtin' })],
    });
    const result = await runMcpUninstall(
      { serverId: 'builtin.memory' },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('protected_server');
    expect(logs.removed).toHaveLength(0);
  });
});

describe('McpAdmin 内置注册', () => {
  it('mcp-admin 以审批档注册（autoApproveTools 为空）', () => {
    const row = BUILTIN_SEED.find((item) => item.builtinId === 'builtin.mcp-admin');
    expect(row).toBeDefined();
    expect(row?.name).toBe('mcp-admin');
    expect(row?.autoApproveTools).toEqual([]);
    expect(row?.autoStart).toBeUndefined();
  });
});
