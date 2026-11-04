/**
 * buildIdeToolSet — 智能体配置接线集成测试
 *
 * 覆盖：无智能体配置时工具面保持原样；plan 权限模式收敛为只读（写类/命令/MCP 全部移除）。
 */

// info 共享注册表：ideChatService 模块内单例与测试用例同源
const mockActualSubAgentCore = jest.requireActual('../subAgentCore');
const mockSharedRegistry = mockActualSubAgentCore.createSubAgentRegistry();

jest.mock('../subAgentCore', () => ({
  __esModule: true,
  ...mockActualSubAgentCore,
  createSubAgentRegistry: () => mockSharedRegistry,
}));

// info 重依赖链切断：logger / 模型工厂 / token 刷新 / 技能 / MCP / LSP / 快照服务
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
  McpClientRuntime: { getAllRuntimeInfos: () => ({}), onStatusChanged: () => () => undefined },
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
// info ai SDK 保留真实 tool/stepCountIs（工具面为被测对象），仅切断流式入口
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  streamText: jest.fn(),
  generateText: jest.fn(),
}));

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { buildIdeToolSet } from '../ideChatService';

/** 构造接线测试用临时工作区 */
function makeWorkspace(): string {
  const root = path.resolve(mkdtempSync(path.join(tmpdir(), 'yuna-agent-profile-')));
  mkdirSync(path.join(root, 'src'));
  writeFileSync(path.join(root, 'src', 'index.ts'), 'export const value = 1;\n');
  return root;
}

describe('buildIdeToolSet — 智能体配置接线', () => {
  let workspaceRoot: string;

  beforeAll(() => {
    process.env.YUAN_AI_TOOLS_MODE = 'legacy';
    workspaceRoot = makeWorkspace();
  });

  afterAll(() => {
    delete process.env.YUAN_AI_TOOLS_MODE;
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  it('无智能体配置时工具面保持原样（默认行为不变）', async () => {
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-agent-baseline',
    )) as Record<string, unknown>;
    expect(set.read_file).toBeDefined();
    expect(set.run_command).toBeDefined();
    expect(set.write_file).toBeDefined();
  }, 30_000);

  it('plan 权限模式收敛为只读：写类/命令/MCP 工具移除', async () => {
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-agent-plan',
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
      undefined,
      undefined,
      { disabledTools: [], mcps: ['git'], permissionMode: 'plan', envVars: {} },
    )) as Record<string, unknown>;
    expect(set.read_file).toBeDefined();
    expect(set.run_command).toBeUndefined();
    expect(set.write_file).toBeUndefined();
    expect(set.edit_file).toBeUndefined();
    expect(set.tool_search).toBeUndefined();
    expect(set['mcp__git__status']).toBeUndefined();
  }, 30_000);
});
