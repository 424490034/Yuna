/**
 * buildIdeToolSet 运行时验证 — grep/glob 检索机制接线
 *
 * 覆盖：grep 命中经有界批式流回传且输出格式不变；glob 字面路径无命中给出模糊候选，
 * 通配模式不产建议；无命中文案保持既有口径。
 */

// info 共享注册表：ideChatService 模块内单例与测试用例同源（factory 引用约定 mock 前缀）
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
import { BoundedMatchStream } from '../tools/boundedStream';

/** 构造检索用临时工作区 */
function makeWorkspace(): string {
  const root = path.resolve(mkdtempSync(path.join(tmpdir(), 'yuna-search-wire-')));
  mkdirSync(path.join(root, 'src'));
  writeFileSync(path.join(root, 'src', 'application.ts'), 'const needle = 1;\nexport const value = 2;\n');
  writeFileSync(path.join(root, 'src', 'other.ts'), 'export const other = 3;\n');
  writeFileSync(path.join(root, 'src', 'context.ts'), 'before line\nconst needle = 1;\nafter line\n');
  return root;
}

/** 类型收窄：从工具集取出可执行工具 */
function getExecute(set: Record<string, unknown>, name: string): {
  execute: (input: unknown) => Promise<string>;
} {
  const tool = set[name] as { execute: (input: unknown) => Promise<string> } | undefined;
  expect(tool).toBeDefined();
  return tool as never;
}

describe('buildIdeToolSet — grep/glob 检索接线', () => {
  let workspaceRoot: string;
  let set: Record<string, unknown>;
  let pushSpy: jest.SpyInstance;

  beforeAll(async () => {
    process.env.YUAN_AI_TOOLS_MODE = 'legacy';
    workspaceRoot = makeWorkspace();
    set = (await buildIdeToolSet(workspaceRoot, 'thread-search-wire')) as Record<string, unknown>;
  }, 30_000);

  beforeEach(() => {
    pushSpy = jest.spyOn(BoundedMatchStream.prototype, 'push');
  });

  afterEach(() => {
    pushSpy.mockRestore();
  });

  afterAll(() => {
    delete process.env.YUAN_AI_TOOLS_MODE;
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  it('grep 命中经有界批式流回传，命中格式不变', async () => {
    const out = await getExecute(set, 'grep').execute({ pattern: 'needle', path: 'src/application.ts' });
    expect(out).toContain('*1|const needle = 1;');
    expect(pushSpy).toHaveBeenCalled();
  });

  it('grep 上下文参数返回命中前后行', async () => {
    const out = await getExecute(set, 'grep').execute({
      pattern: 'needle',
      path: 'src/context.ts',
      before: 1,
      after: 1,
    });
    expect(out).toContain('before line');
    expect(out).toContain('after line');
  });

  it('grep 无命中文案保持既有口径', async () => {
    const out = await getExecute(set, 'grep').execute({ pattern: 'not-present', path: 'src' });
    expect(out).toContain('No matches found');
  });

  it('glob 字面路径无命中给出模糊候选建议', async () => {
    const out = await getExecute(set, 'glob').execute({ pattern: 'src/appliction.ts' });
    expect(out).toContain('No files matched');
    expect(out).toContain('Did you mean');
    expect(out).toContain('src/application.ts');
  });

  it('glob 通配模式无命中不产建议', async () => {
    const out = await getExecute(set, 'glob').execute({ pattern: 'src/*.missing' });
    expect(out).toContain('No files matched');
    expect(out).not.toContain('Did you mean');
  });
});
