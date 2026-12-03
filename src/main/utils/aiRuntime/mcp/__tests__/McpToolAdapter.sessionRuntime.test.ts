/**
 * @jest-environment node
 */
// info McpToolAdapter 会话运行时注入测试：roots / elicitation 队列 / 媒体落盘透传到数据面

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { McpServerConfig, McpTool } from '../types';
import type { ToolEntry } from '../../core/tools/types';
import {
  configureMcpToolRuntimeProvider,
  resetMcpToolRuntimeProviderForTest,
} from '../mcpToolSessionRuntime';

// info 运行时依赖 mock
const mockGetTools = jest.fn();
const mockGetEphemeralConfig = jest.fn();
const mockCallTool = jest.fn();
const mockGetRuntimeInfo = jest.fn();
const mockGetById = jest.fn();
const mockGetAll = jest.fn();
const mockIsCapabilitySourceEnabledNow = jest.fn();

jest.mock('ai', () => ({
  tool: (definition: unknown) => definition,
  jsonSchema: (schema: unknown) => schema,
}));

jest.mock('../McpClientRuntime', () => ({
  McpClientRuntime: {
    getTools: (...args: unknown[]) => mockGetTools(...args),
    getEphemeralConfig: (...args: unknown[]) => mockGetEphemeralConfig(...args),
    callTool: (...args: unknown[]) => mockCallTool(...args),
    getRuntimeInfo: (...args: unknown[]) => mockGetRuntimeInfo(...args),
    abortTool: jest.fn(),
  },
}));

jest.mock('../dataPlane', () => ({
  mcpDataPlane: {
    listTools: (...args: unknown[]) => mockGetTools(...args),
    callTool: (...args: unknown[]) => mockCallTool(...args),
    resolve: () => ({ target: 'legacy' }),
  },
}));

jest.mock('../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    getById: (...args: unknown[]) => mockGetById(...args),
    getAll: (...args: unknown[]) => mockGetAll(...args),
  },
}));

jest.mock('../../ide/ecosystem/capabilitySourcesService', () => ({
  isCapabilitySourceEnabledNow: (...args: unknown[]) => mockIsCapabilitySourceEnabledNow(...args),
}));

jest.mock('../mcpSourcePolicy', () => ({
  isMcpToolForcePromptBySource: () => false,
}));

jest.mock('../../core/tools', () => ({
  getToolRegistry: () => mockRegistry,
}));

jest.mock('../mcpBuiltinLazyService', () => ({
  ensureBuiltinServerReadyWithin: jest.fn(),
  ensureEnabledBuiltinServers: jest.fn(async () => ({ ready: [], failed: [], timedOut: [] })),
  MCP_BUILTIN_TOOL_READY_TIMEOUT_MS: 30_000,
}));

// info 可捕获注册条目的注册表
interface RegistryMock {
  entries: ToolEntry[];
  register: (entry: ToolEntry) => void;
  getByName: (name: string) => ToolEntry | undefined;
  getAll: () => ToolEntry[];
  deregister: jest.Mock;
}

// info 注册表实例
const mockRegistry: RegistryMock = {
  entries: [],
  register: (entry) => {
    mockRegistry.entries.push(entry);
  },
  getByName: (name) => mockRegistry.entries.find((entry) => entry.name === name),
  getAll: () => mockRegistry.entries,
  deregister: jest.fn(),
};

// info 构造 server 配置
function buildConfig(): McpServerConfig {
  return {
    id: 'user.one',
    name: 'one',
    transport: 'stdio',
    command: 'node',
    args: [],
    env: {},
    autoStart: true,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: false,
    createdAt: 1,
    updatedAt: 1,
  };
}

// info 构造工具描述
function buildTool(): McpTool {
  return {
    name: 'echo',
    description: '回声',
    inputSchema: { type: 'object', properties: {} },
    serverId: 'user.one',
    serverName: 'one',
  };
}

// info 取出工具 execute
function executeOf(entry: ToolEntry): (input: unknown, options: unknown) => Promise<unknown> {
  return (entry.tool as unknown as {
    execute: (input: unknown, options: unknown) => Promise<unknown>;
  }).execute;
}

describe('McpToolAdapter 会话运行时注入', () => {
  let artifactsDir: string;

  beforeEach(() => {
    mockRegistry.entries.length = 0;
    artifactsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-mcp-artifacts-'));
    jest.clearAllMocks();
    mockGetEphemeralConfig.mockReturnValue(undefined);
    mockGetById.mockResolvedValue(buildConfig());
    mockGetAll.mockResolvedValue([buildConfig()]);
    mockGetTools.mockReturnValue([buildTool()]);
    mockIsCapabilitySourceEnabledNow.mockReturnValue(true);
    mockCallTool.mockResolvedValue({ content: [{ type: 'text', text: 'ok' }], isError: false });
  });

  afterEach(() => {
    resetMcpToolRuntimeProviderForTest();
    fs.rmSync(artifactsDir, { recursive: true, force: true });
  });

  it('注入 roots、elicitation 处理器与媒体落盘目录', async () => {
    const elicit = jest.fn(async () => ({ action: 'accept' as const, content: {} }));
    configureMcpToolRuntimeProvider(() => ({
      sessionId: 'sess-1',
      cwd: '/ws',
      roots: [{ uri: 'file:///ws' }],
      artifactsDir,
      elicit,
    }));

    const { registerMcpTools } = await import('../McpToolAdapter');
    const reg = await registerMcpTools('user.one');
    const entry = mockRegistry.getByName(reg[0]!);
    expect(entry).toBeTruthy();

    await executeOf(entry!)({}, { toolCallId: 'call-1' });

    const call = mockCallTool.mock.calls[0];
    const options = call[3] as {
      resolveInput: { roots: () => Array<{ uri: string }>; elicit: typeof elicit };
      mediaSink: { saveMedia: (input: { data: string; mimeType?: string }) => Promise<{ savedPath?: string }> };
    };
    const context = call[4] as { sessionId: string; cwd?: string };
    expect(options.resolveInput.roots()).toEqual([{ uri: 'file:///ws' }]);
    expect(options.resolveInput.elicit).toBe(elicit);
    expect(context).toEqual({ sessionId: 'sess-1', cwd: '/ws' });

    const saved = await options.mediaSink.saveMedia({ data: 'aGk=', mimeType: 'audio/mpeg' });
    expect(saved.savedPath).toBeTruthy();
    expect(fs.existsSync(saved.savedPath as string)).toBe(true);
  });

  it('提供者未给 roots/elicit 时不注入 resolveInput，不静默伪造 roots', async () => {
    configureMcpToolRuntimeProvider(() => ({ sessionId: 'sess-2' }));

    const { registerMcpTools } = await import('../McpToolAdapter');
    const reg = await registerMcpTools('user.one');
    const entry = mockRegistry.getByName(reg[0]!);
    await executeOf(entry!)({}, { toolCallId: 'call-2' });

    const options = mockCallTool.mock.calls[0][3] as Record<string, unknown>;
    expect(options.resolveInput).toBeUndefined();
    const context = mockCallTool.mock.calls[0][4] as { sessionId: string };
    expect(context.sessionId).toBe('sess-2');
  });
});

