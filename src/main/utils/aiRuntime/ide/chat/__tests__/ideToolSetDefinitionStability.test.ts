/**
 * buildIdeToolSet 定义稳定性集成单测 — 同指纹定义逐字节相等（护 provider 前缀缓存）
 *
 * 覆盖：同参数二次构建键序与定义字节稳定；参考根指纹变更描述刷新且再次稳定；
 * IDE 原生五件套替换内置文件工具；MCP 系工具（mcp__ 前缀 + tool_search）严格贴尾；
 * 超阈值延迟装配时 tool_search 贴尾且 mcp__ 工具全部内联剥离。
 */

// info 共享注册表：ideChatService 模块内单例与测试用例同源（factory 引用约定 mock 前缀）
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
  McpClientRuntime: { getAllRuntimeInfos: () => ({}) },
}));
jest.mock('../../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: { getAll: jest.fn(async () => []) },
}));
jest.mock('../../lsp/LspService', () => ({
  lspService: { getRunningServers: () => ({}) },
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
  resolveYunaWindowHostId: () => 'host-test',
}));

// info MCP 工具注入受控：mock 解析层按用例动态返回工具清单（默认空）
const mockMcpTools: { current: Array<Record<string, unknown>> } = { current: [] };
jest.mock('../../../core/tools/mcp/resolveAssistantMcpTools', () => ({
  ...jest.requireActual('../../../core/tools/mcp/resolveAssistantMcpTools'),
  resolveAssistantMcpTools: jest.fn(async () => ({
    servers: [{ id: 's1', name: 'demo' }],
    tools: mockMcpTools.current,
  })),
}));
// info 曝光决策放行（本用例只验证装配顺序与定义稳定性，不涉及授权语义）
jest.mock('../../../mcp/mcpSourcePolicy', () => ({
  ...jest.requireActual('../../../mcp/mcpSourcePolicy'),
  resolveIdeMcpToolExposure: () => ({ inject: true, requiresApproval: false }),
}));
// info IDE 原生工具模式锁定为 ide 档：native 五件套替换内置文件工具
jest.mock('../../../../ai/tools/ide/ideToolsConfig', () => ({
  ...jest.requireActual('../../../../ai/tools/ide/ideToolsConfig'),
  getAiToolsMode: () => 'ide',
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

/** 工具定义序列化视图（与请求装配同源：description + jsonSchema 字节） */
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
  });

  it('同指纹二次构建：键序与工具定义逐字节相等', async () => {
    const workspaceRoot = os.tmpdir();
    const first = (await buildIdeToolSet(workspaceRoot)) as Record<string, unknown>;
    const second = (await buildIdeToolSet(workspaceRoot)) as Record<string, unknown>;
    const keys = Object.keys(first);
    expect(Object.keys(second)).toEqual(keys);
    expect(keys.length).toBeGreaterThan(10);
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

  it('MCP 工具超阈值：挂载语义下顶层同样无 mcp__ 且无 tool_search（同轮发现替代延迟装配）', async () => {
    mockMcpTools.current = Array.from({ length: 12 }, (_, i) => ({
      serverId: 's1',
      name: `tool${String(i).padStart(2, '0')}`,
      description: 'T',
      inputSchema: { type: 'object', properties: {} },
    }));
    const set = (await buildIdeToolSet(os.tmpdir())) as Record<string, unknown>;
    const keys = Object.keys(set);
    // info 挂载语义：全部 mcp__ 移出顶层为设备；tool_search 关键词检索被 read xd:// 替代
    expect(keys.some((k) => k.startsWith('mcp__'))).toBe(false);
    expect(keys).not.toContain('tool_search');
  });
});
