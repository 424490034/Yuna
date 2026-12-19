/**
 * buildIdeToolSet 定义稳定性集成单测 — 同指纹定义逐字节相等（护 provider 前缀缓存）
 *
 * 覆盖：同参数二次构建键序与定义字节稳定；参考根指纹变更描述刷新且再次稳定；
 * IDE 原生五件套替换内置文件工具；MCP 系工具（mcp__ 前缀 + tool_search）严格贴尾；
 * 超阈值延迟装配时 tool_search 贴尾且 mcp__ 工具全部内联剥离。
 */

// info 共享注册表：ideChatService 模块内单例与测试用例同口径（factory 引用约定 mock 前缀）
const mockActualSubAgentCore = jest.requireActual('../subAgentCore');
const mockSharedRegistry = mockActualSubAgentCore.createSubAgentRegistry();

jest.mock('../subAgentCore', () => ({
  __esModule: true,
  ...mockActualSubAgentCore,
  createSubAgentRegistry: () => mockSharedRegistry,
}));

// info 重依赖链切断：logger / 模型工厂 / token 刷新 / 技能 / MCP / 快照服务
jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  dynamicLogCreate: jest.fn(() => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() })),
}));
jest.mock('../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(),
}));
jest.mock('../providerTokenRefreshService', () => ({
  ensureFreshIdeProviderToken: jest.fn(),
}));
jest.mock('../../../skills/SkillManagerService', () => ({
  getInheritedSkillsForConsumer: jest.fn(async () => []),
}));
jest.mock('../../../mcp/McpClientRuntime', () => ({
  McpClientRuntime: {
    getAllRuntimeInfos: () => ({}),
    // info 连接状态订阅（目录缓存失效接线消费；测试环境空实现返回退订函数）
    onStatusChanged: () => () => undefined,
    callTool: jest.fn(async () => ({
      isError: false,
      content: [{ type: 'text', text: 'ok' }],
    })),
    abortTool: jest.fn(),
    waitForToolListRefresh: jest.fn(async () => undefined),
    listDiscoveredResources: jest.fn(async () => []),
    listDiscoveredResourceTemplates: jest.fn(async () => []),
    readResource: jest.fn(async () => ({ contents: [] })),
  },
}));
jest.mock('../../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: { getAll: jest.fn(async () => []) },
}));
jest.mock('../agentSnapshotService', () => ({
  buildPendingPatchesForThread: jest.fn(() => []),
  captureShellGitState: jest.fn(),
  recordShellWorkspaceSnapshots: jest.fn(),
  registerSnapshotBeforeWrite: jest.fn(),
}));
jest.mock('../usageStatsService', () => ({
  recordAgentLineDelta: jest.fn(),
}));
// info 切断 yunaAppWindow → main.ts → bootstrapUserData 启动链（app.setPath 副作用）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: () => null,
  // info 会话来源判定（Edge 独立浏览器宿主）：默认非 Edge 窗口
  getYunaWindowKindById: () => null,
  resolveYunaWindowHostId: () => 'host-test',
}));

// info MCP 工具注入受控：mock 解析层按用例动态返回服务器/工具清单（默认空）
const mockMcpTools: { current: Array<Record<string, unknown>> } = { current: [] };
const mockMcpServers: { current: Array<{ id: string; name: string }> } = {
  current: [{ id: 's1', name: 'demo' }],
};
jest.mock('../../../core/tools/mcp/resolveAssistantMcpTools', () => ({
  ...jest.requireActual('../../../core/tools/mcp/resolveAssistantMcpTools'),
  resolveAssistantMcpTools: jest.fn(async () => ({
    servers: mockMcpServers.current,
    tools: mockMcpTools.current,
  })),
}));
// info 曝光决策放行（本用例只验证装配顺序与定义稳定性，不涉及授权语义）
jest.mock('../../../mcp/mcpSourcePolicy', () => ({
  ...jest.requireActual('../../../mcp/mcpSourcePolicy'),
  resolveIdeMcpToolExposure: () => ({ inject: true, requiresApproval: false }),
}));
// info native 五件套用固定替身（避免真实 worker 交互；本用例只验证定义稳定性与装配顺序）
jest.mock('../ideNativeTools', () => ({
  ...jest.requireActual('../ideNativeTools'),
  buildIdeNativeToolEntries: jest.fn(async () => ({
    read: { description: 'native read', inputSchema: z.object({}), execute: async () => '' },
    write: { description: 'native write', inputSchema: z.object({}), execute: async () => '' },
    edit: { description: 'native edit', inputSchema: z.object({}), execute: async () => '' },
    grep: { description: 'native grep', inputSchema: z.object({}), execute: async () => '' },
    glob: { description: 'native glob', inputSchema: z.object({}), execute: async () => '' },
  })),
}));

import os from 'node:os';

import { asSchema } from 'ai';
import { z } from 'zod';

import { buildIdeToolSet } from '../ideChatService';
import { createMcpToolName } from '../../../core/tools/mcp/mcpTools';
import { dispatchXdevTool } from '../ideXdevCore';
import {
  buildXdevDocsSection,
  clearThreadXdevRuntime,
  getThreadXdevRuntime,
} from '../ideXdevRuntimeCore';
import { writeIdeXdevEnabled } from '../ideXdevSettingsCore';

/** 工具定义序列化视图（与请求装配同域：description + jsonSchema 字节） */
function defSignature(tool: unknown): string {
  const entry = tool as { description?: unknown; inputSchema?: unknown };
  return JSON.stringify({
    description: entry.description ?? '',
    schema: asSchema(entry.inputSchema as never).jsonSchema,
  });
}

describe('buildIdeToolSet 定义稳定性', () => {
  beforeEach(() => {
    mockMcpTools.current = [];
    mockMcpServers.current = [{ id: 's1', name: 'demo' }];
    // info 固定挂载语义：避免用户设置/前序用例影响顶层工具面
    writeIdeXdevEnabled(true);
  });

  afterEach(() => {
    clearThreadXdevRuntime('thread-agent-xdev');
  });

  it('同指纹二次构建：键序与工具定义逐字节相等', async () => {
    const workspaceRoot = os.tmpdir();
    const first = (await buildIdeToolSet(workspaceRoot)) as Record<string, unknown>;
    const second = (await buildIdeToolSet(workspaceRoot)) as Record<string, unknown>;
    const keys = Object.keys(first);
    expect(Object.keys(second)).toEqual(keys);
    expect(keys.length).toBeGreaterThan(5);
    for (const name of keys) {
      expect(defSignature(second[name])).toBe(defSignature(first[name]));
    }
  });

  it('参考根指纹变更：工具集描述随指纹刷新且再次稳定', async () => {
    const workspaceRoot = os.tmpdir();
    const base = (await buildIdeToolSet(workspaceRoot)) as Record<string, { description?: string }>;
    const refRoots = ['D:/ref-one'];
    const withRefs = (await buildIdeToolSet(
      workspaceRoot,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      refRoots,
    )) as Record<string, { description?: string }>;
    expect(String(withRefs.list_dir.description)).toContain('D:/ref-one');
    expect(String(base.list_dir.description)).not.toContain('D:/ref-one');
    // info 新指纹二次构建同样稳定
    const withRefsAgain = (await buildIdeToolSet(
      workspaceRoot,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      refRoots,
    )) as Record<string, unknown>;
    expect(Object.keys(withRefsAgain)).toEqual(Object.keys(withRefs));
    for (const name of Object.keys(withRefs)) {
      expect(defSignature(withRefsAgain[name])).toBe(defSignature(withRefs[name]));
    }
  });

  it('IDE 原生五件套替换内置文件工具且全部在位', async () => {
    const set = (await buildIdeToolSet(os.tmpdir())) as Record<string, unknown>;
    for (const name of ['read', 'write', 'edit', 'grep', 'glob']) {
      expect(set[name]).toBeDefined();
    }
    for (const name of ['read_file', 'write_file', 'edit_file']) {
      expect(set[name]).toBeUndefined();
    }
  });

  it('MCP 工具挂载为设备：顶层无 mcp__（xd:// 承载，前缀缓存稳定）', async () => {
    mockMcpTools.current = [
      {
        serverId: 's1',
        name: 'alpha',
        description: 'A',
        inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
      },
      {
        serverId: 's1',
        name: 'beta',
        description: 'B',
        inputSchema: { type: 'object', properties: {} },
      },
    ];
    const set = (await buildIdeToolSet(os.tmpdir())) as Record<string, unknown>;
    const keys = Object.keys(set);
    // info xdev 默认开启：MCP 工具 discoverable 恒挂载为设备，顶层工具数组无 mcp__ 键
    expect(keys.some((k) => k.startsWith('mcp__'))).toBe(false);
    // info 顶层豁免与传输工具仍在位（read/write essential）
    expect(set.read).toBeDefined();
    expect(set.write).toBeDefined();
  });

  it('Agent 策略在 xd 挂载前生效：禁用工具与非白名单 MCP 不可见/不可执行', async () => {
    writeIdeXdevEnabled(true);
    mockMcpServers.current = [
      { id: 'git', name: 'git' },
      { id: 'jira', name: 'jira' },
    ];
    mockMcpTools.current = [
      {
        serverId: 'git',
        name: 'status',
        description: 'Git status',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        serverId: 'jira',
        name: 'issue',
        description: 'Jira issue',
        inputSchema: { type: 'object', properties: {} },
      },
    ];

    const gitToolName = createMcpToolName('git', 'status');
    const jiraToolName = createMcpToolName('jira', 'issue');
    const set = (await buildIdeToolSet(
      os.tmpdir(),
      'thread-agent-xdev',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { disabledTools: ['write'], mcps: ['git'] },
    )) as Record<string, unknown>;

    // info 顶层与 xd 设备池均无被禁/非白名单工具
    expect(set.write).toBeUndefined();
    expect(set[jiraToolName]).toBeUndefined();
    const runtime = getThreadXdevRuntime('thread-agent-xdev');
    expect(runtime).toBeTruthy();
    expect(runtime?.state.tools.has('write')).toBe(false);
    expect(runtime?.state.isActive('write')).toBe(false);
    expect(runtime?.state.tools.has(jiraToolName)).toBe(false);
    expect(runtime?.state.mountedNames.has(jiraToolName)).toBe(false);
    // info 提示词只广告白名单 MCP
    const docsSection = runtime ? buildXdevDocsSection(runtime) : '';
    expect(docsSection).toContain(gitToolName);
    expect(docsSection).not.toContain('jira');

    // info xd:// 执行面：被禁工具与非白名单 MCP 失败，白名单内可用
    const blockedWrite = await dispatchXdevTool(runtime!.state, 'write', '{}');
    expect(blockedWrite.result.isError).toBe(true);
    const blockedJira = await dispatchXdevTool(runtime!.state, jiraToolName, '{}');
    expect(blockedJira.result.isError).toBe(true);
    const allowedGit = await dispatchXdevTool(runtime!.state, gitToolName, '{}');
    expect(allowedGit.result.isError).not.toBe(true);
    expect(allowedGit.result.text).toContain('ok');
  });

  it('MCP 工具超阈值：顶层无 mcp__，全部经 xd:// 设备承载', async () => {
    mockMcpTools.current = Array.from({ length: 12 }, (_, i) => ({
      serverId: 's1',
      name: `tool${String(i).padStart(2, '0')}`,
      description: 'T',
      inputSchema: { type: 'object', properties: {} },
    }));
    const set = (await buildIdeToolSet(os.tmpdir(), 'thread-mcp-defer')) as Record<string, unknown>;
    const keys = Object.keys(set);
    // info MCP 恒 discoverable 统一 xd:// 设备承载：顶层无 mcp__（发现经设备目录，无 tool_search 关键词检索）
    expect(keys.some((k) => k.startsWith('mcp__'))).toBe(false);
    expect(keys).not.toContain('tool_search');
    // info 全部挂载为设备（mountedNames 含 MCP 12 个 + 其余 discoverable 内置工具）
    // info 注册名按 server 显示名 demo 铸造（createMcpToolName('demo', ...)）
    const runtime = getThreadXdevRuntime('thread-mcp-defer');
    expect(runtime).toBeTruthy();
    for (let i = 0; i < 12; i++) {
      expect(
        runtime?.state.mountedNames.has(createMcpToolName('demo', `tool${String(i).padStart(2, '0')}`)),
      ).toBe(true);
    }
  });
});
