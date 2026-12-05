// info MCP 全自主安装白名单与审批链路测试
// info 覆盖默认审批、白名单命中免审、未命中审批、非法/越权拒绝、审计、回滚与节流

import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { getBuiltinMcpSettings } from '../../builtinSettings';
import type { McpAdminBuiltinSettings, BuiltinMcpSettings } from '../../builtinSettings';
import {
  defaultMcpAdminAutonomySettings,
  extractPackageCandidates,
  isAutonomousInstallRequest,
  isPlanAutonomousAllowed,
  isPlanWhitelisted,
  normalizePackageName,
  normalizeWhitelistUrl,
} from '../autonomy';
import { createMcpAdminRuntimeState, runMcpInstall } from '../core';
import { MAX_TIMEOUT_MS } from '../constants';
import { validateInstallInput } from '../validation';
import type {
  CreateMcpServerParams,
  McpServerConfig,
  McpServerRuntimeInfo,
  McpServerRuntimeState,
  McpTool,
} from '../../../types';
import type {
  McpAdminAuditEntry,
  McpAdminDeps,
  McpAdminInstallInput,
  McpAdminInstallPlan,
} from '../types';

jest.mock('../../builtinSettings', () => ({
  getBuiltinMcpSettings: jest.fn(),
}));

// info 被 mock 的设置读取函数（仅暴露测试需要的 mock 方法）
const mockedGetSettings = getBuiltinMcpSettings as unknown as {
  // info 设置返回值
  mockReturnValue: (value: BuiltinMcpSettings) => void;
  // info 重置 mock
  mockReset: () => void;
};

// info 构造完整设置（保留必填字段，仅覆盖 mcpAdmin）
function makeSettings(mcpAdmin: McpAdminBuiltinSettings): BuiltinMcpSettings {
  return {
    filesystem: { allowedRoots: [] },
    fetch: { timeoutMs: 30000, maxContentLength: 1024, allowPrivateNetwork: false },
    memory: { graphFilePath: '' },
    mcpAdmin,
    onDemandEnabled: [],
  };
}

// info 写入 mock 设置
function setSettings(mcpAdmin: McpAdminBuiltinSettings): void {
  mockedGetSettings.mockReturnValue(makeSettings(mcpAdmin));
}

// info 构造开启白名单的自主设置
function enabledSettings(): McpAdminBuiltinSettings {
  return {
    enabled: true,
    whitelist: {
      packages: ['some-pkg', '@scope/pkg'],
      urls: ['https://example.com/mcp', 'https://api.example.com/'],
      commands: ['npx', 'uvx'],
    },
  };
}

// info 将入参校验为安装计划
function makePlan(input: McpAdminInstallInput): McpAdminInstallPlan {
  const result = validateInstallInput(input);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.plan;
}

// info 依赖替身调用记录
interface DepsLog {
  // info 写入配置参数
  added: CreateMcpServerParams[];
  // info 删除的 serverId
  removed: string[];
  // info 审计记录
  audits: McpAdminAuditEntry[];
  // info 审批调用次数
  confirmCalls: number;
}

// info 依赖替身参数
interface DepsOptions {
  // info 审批结果
  confirm?: (plan: McpAdminInstallPlan) => Promise<boolean>;
  // info 握手状态
  connectStatus?: McpServerRuntimeState;
  // info 握手错误
  connectError?: string;
  // info 刷新错误
  refreshError?: Error;
}

// info 构造依赖替身
function createDeps(options: DepsOptions = {}): {
  deps: McpAdminDeps;
  logs: DepsLog;
} {
  const servers: McpServerConfig[] = [];
  const logs: DepsLog = { added: [], removed: [], audits: [], confirmCalls: 0 };
  let sequence = 0;

  const deps: McpAdminDeps = {
    listServers: async () => servers.map((server) => ({ ...server })),
    addServer: async (params: CreateMcpServerParams) => {
      logs.added.push(params);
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
      const index = servers.findIndex((server) => server.id === serverId);
      if (index >= 0) {
        servers.splice(index, 1);
      }
    },
    connectServer: async (serverId: string): Promise<McpServerRuntimeInfo> => ({
      serverId,
      status: options.connectStatus ?? 'connected',
      ...(options.connectError ? { error: options.connectError } : {}),
    }),
    refreshTools: async () => {
      if (options.refreshError) {
        throw options.refreshError;
      }
    },
    listTools: async (serverId: string): Promise<McpTool[]> => [
      { name: 'tool_a', inputSchema: {}, serverId, serverName: 'mcp' },
    ],
    getRuntimeInfo: (serverId: string): McpServerRuntimeInfo => ({
      serverId,
      status: options.connectStatus ?? 'connected',
    }),
    audit: (entry: McpAdminAuditEntry) => {
      logs.audits.push(entry);
    },
    // info 真实接入路径使用 isPlanAutonomousAllowed，这里保持一致以便覆盖
    isAutonomousAllowed: (plan) => isPlanAutonomousAllowed(plan),
    ...(options.confirm
      ? {
          confirm: async (plan: McpAdminInstallPlan) => {
            logs.confirmCalls += 1;
            return options.confirm?.(plan) ?? false;
          },
        }
      : {}),
  };

  return { deps, logs };
}

beforeEach(() => {
  mockedGetSettings.mockReset();
  setSettings(defaultMcpAdminAutonomySettings());
});

describe('MCP 自主安装白名单', () => {
  it('默认设置关闭且白名单为空', () => {
    const defaults = defaultMcpAdminAutonomySettings();
    expect(defaults.enabled).toBe(false);
    expect(defaults.whitelist.packages).toEqual([]);
    expect(defaults.whitelist.urls).toEqual([]);
    expect(defaults.whitelist.commands).toEqual([]);
  });

  it('默认关闭时白名单包名也不免审批', () => {
    const input: McpAdminInstallInput = {
      name: 'pkg-hit',
      transport: 'stdio',
      command: 'npx',
      args: ['some-pkg'],
    };
    expect(isAutonomousInstallRequest(input)).toBe(false);
  });

  it('包名命中（含作用域与版本后缀）可免审批', () => {
    setSettings(enabledSettings());
    expect(normalizePackageName('some-pkg@1.2.3')).toBe('some-pkg');
    expect(normalizePackageName('@scope/pkg@latest')).toBe('@scope/pkg');
    expect(
      isAutonomousInstallRequest({
        name: 'pkg-hit',
        transport: 'stdio',
        command: 'npx',
        args: ['some-pkg@1.2.3'],
      }),
    ).toBe(true);
    expect(
      isAutonomousInstallRequest({
        name: 'scoped-hit',
        transport: 'stdio',
        command: 'uvx',
        args: ['@scope/pkg'],
      }),
    ).toBe(true);
  });

  it('包名未命中或命令未授权不免审批', () => {
    setSettings(enabledSettings());
    expect(
      isAutonomousInstallRequest({
        name: 'pkg-miss',
        transport: 'stdio',
        command: 'npx',
        args: ['other-pkg'],
      }),
    ).toBe(false);
    expect(
      isAutonomousInstallRequest({
        name: 'cmd-miss',
        transport: 'stdio',
        command: 'npm',
        args: ['some-pkg'],
      }),
    ).toBe(false);
  });

  it('携带额外环境变量或请求头时不进入免审批', () => {
    setSettings(enabledSettings());
    expect(
      isAutonomousInstallRequest({
        name: 'env-inject',
        transport: 'stdio',
        command: 'npx',
        args: ['some-pkg'],
        env: { NODE_OPTIONS: '--require ./evil' },
      }),
    ).toBe(false);
    expect(
      isAutonomousInstallRequest({
        name: 'header-extra',
        transport: 'streamableHttp',
        url: 'https://example.com/mcp',
        headers: { 'X-Trace': '1' },
      }),
    ).toBe(false);
  });

  it('非包管理器命令即使命中命令白名单也不免审批', () => {
    setSettings({
      enabled: true,
      whitelist: { packages: ['some-pkg'], urls: [], commands: ['node'] },
    });
    expect(
      isAutonomousInstallRequest({
        name: 'script',
        transport: 'stdio',
        command: 'node',
        args: ['some-pkg'],
      }),
    ).toBe(false);
  });

  it('远程 URL 精确命中或路径前缀命中可免审批', () => {
    setSettings(enabledSettings());
    expect(normalizeWhitelistUrl('HTTPS://Example.com/mcp/')).toBe('https://example.com/mcp');
    expect(
      isAutonomousInstallRequest({
        name: 'url-exact',
        transport: 'streamableHttp',
        url: 'https://example.com/mcp',
      }),
    ).toBe(true);
    expect(
      isAutonomousInstallRequest({
        name: 'url-prefix',
        transport: 'sse',
        url: 'https://api.example.com/v1/events',
      }),
    ).toBe(true);
    expect(
      isAutonomousInstallRequest({
        name: 'url-miss',
        transport: 'streamableHttp',
        url: 'https://evil.example.com/mcp',
      }),
    ).toBe(false);
  });

  it('提取包名候选时跳过标志与子命令', () => {
    expect(extractPackageCandidates('pnpm', ['dlx', 'some-pkg@1.0.0', '--quiet'])).toEqual([
      'some-pkg@1.0.0',
    ]);
    expect(extractPackageCandidates('node', ['script.js'])).toEqual([]);
  });
});

describe('MCP 自主安装审批链路', () => {
  it('默认审批：关闭自主档时仍要求用户审批', async () => {
    const { deps, logs } = createDeps({ confirm: async () => false });
    const result = await runMcpInstall(
      { name: 'default-approval', transport: 'stdio', command: 'npx', args: ['some-pkg'] },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('approval_denied');
    expect(result.needsApproval).toBe(true);
    expect(logs.confirmCalls).toBe(1);
    expect(logs.added).toHaveLength(0);
    expect(logs.audits[0].outcome).toBe('rejected');
    expect(logs.audits[0].approvalMode).toBe('user');
  });

  it('白名单命中免审批：不调用审批直接安装并记录自主审计', async () => {
    setSettings(enabledSettings());
    const { deps, logs } = createDeps({ confirm: async () => false });
    const result = await runMcpInstall(
      { name: 'auto-hit', transport: 'stdio', command: 'npx', args: ['some-pkg'] },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(true);
    expect(result.approvalMode).toBe('autonomous');
    expect(logs.confirmCalls).toBe(0);
    expect(logs.added).toHaveLength(1);
    expect(logs.audits[0].outcome).toBe('success');
    expect(logs.audits[0].approvalMode).toBe('autonomous');
  });

  it('白名单未命中仍需审批：审批通过后才写入', async () => {
    setSettings(enabledSettings());
    const { deps, logs } = createDeps({ confirm: async () => true });
    const result = await runMcpInstall(
      { name: 'auto-miss', transport: 'stdio', command: 'npx', args: ['other-pkg'] },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(true);
    expect(result.approvalMode).toBe('user');
    expect(logs.confirmCalls).toBe(1);
    expect(logs.added).toHaveLength(1);
  });

  it('非法参数与越权作用域在全自主档下仍被拒绝', async () => {
    setSettings(enabledSettings());
    const { deps, logs } = createDeps({ confirm: async () => true });
    const silent = await runMcpInstall(
      { name: 'silent', transport: 'stdio', command: 'npx', args: ['-y', 'some-pkg'] },
      deps,
      createMcpAdminRuntimeState(),
    );
    const project = await runMcpInstall(
      {
        name: 'project-scope',
        transport: 'stdio',
        command: 'npx',
        args: ['some-pkg'],
        scope: 'project',
      },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(silent.errorCode).toBe('invalid_args');
    expect(project.errorCode).toBe('invalid_scope');
    expect(logs.added).toHaveLength(0);
  });

  it('自主安装审计不含凭证值且 URL 敏感参数打码', async () => {
    setSettings({
      enabled: true,
      whitelist: {
        packages: ['some-pkg'],
        urls: ['https://example.com/mcp'],
        commands: ['npx'],
      },
    });
    const { deps, logs } = createDeps({ confirm: async () => true });
    // info 审批档安装携带普通环境变量：审计不得落环境值
    await runMcpInstall(
      {
        name: 'audit-stdio',
        transport: 'stdio',
        command: 'npx',
        args: ['some-pkg'],
        env: { PLAIN_VALUE: 'plain-secret-value' },
      },
      deps,
      createMcpAdminRuntimeState(),
    );
    // info 自主档远程安装：敏感查询参数打码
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
    expect(logs.audits[0].approvalMode).toBe('user');
    expect(logs.audits[1].approvalMode).toBe('autonomous');
  });

  it('自主安装握手失败回滚配置并记录失败审计', async () => {
    setSettings(enabledSettings());
    const autoPlan = makePlan({
      name: 'auto-broken',
      transport: 'stdio',
      command: 'npx',
      args: ['some-pkg'],
    });
    expect(isPlanWhitelisted(autoPlan, enabledSettings().whitelist)).toBe(true);

    const { deps, logs } = createDeps({
      connectStatus: 'error',
      connectError: 'spawn failed',
    });
    const result = await runMcpInstall(
      { name: 'auto-broken', transport: 'stdio', command: 'npx', args: ['some-pkg'] },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('connect_failed');
    expect(logs.removed).toEqual([result.serverId]);
    expect(logs.audits[0].outcome).toBe('failure');
    expect(logs.audits[0].approvalMode).toBe('autonomous');
  });

  it('自主安装同名重复触发节流', async () => {
    setSettings(enabledSettings());
    const { deps, logs } = createDeps();
    const state = createMcpAdminRuntimeState();
    const first = await runMcpInstall(
      { name: 'auto-throttle', transport: 'stdio', command: 'npx', args: ['some-pkg'] },
      deps,
      state,
    );
    const second = await runMcpInstall(
      { name: 'auto-throttle', transport: 'stdio', command: 'npx', args: ['some-pkg'] },
      deps,
      state,
    );

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    expect(second.errorCode).toBe('rate_limited');
    expect(logs.added).toHaveLength(1);
    expect(logs.audits.some((entry) => entry.outcome === 'throttled')).toBe(true);
  });

  it('自主安装超时被限制在允许区间', async () => {
    setSettings(enabledSettings());
    const { deps, logs } = createDeps();
    const result = await runMcpInstall(
      {
        name: 'auto-timeout',
        transport: 'stdio',
        command: 'npx',
        args: ['some-pkg'],
        timeoutMs: 9_999_999,
      },
      deps,
      createMcpAdminRuntimeState(),
    );

    expect(result.ok).toBe(true);
    expect(logs.added[0].timeout).toBe(MAX_TIMEOUT_MS);
  });
});
