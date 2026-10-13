/**
 * buildIdeToolSet 运行时验证 — 多根工作区 grep 对参考项目根的寻址
 *
 * 覆盖：参考项目候选条目为「根绝对路径 + / + 相对」形态时，grep 必须按绝对路径
 * 读取真实文件（回归：曾用 path.join(workspaceRoot, rel) 拼接，绝对段被吞进主根前缀
 * → fs.stat 全失败 → 静默 No matches found，参考项目整树假阴性）。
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

// info ai SDK 保留真实 tool/stepCountIs（工具面为被测对象），仅切断流式入口
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  streamText: jest.fn(),
  generateText: jest.fn(),
}));

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { buildIdeToolSet } from '../ideChatService';

// info jest 环境下 os.tmpdir() 可能返回相对路径，参考根必须是绝对路径才与实际调用形态一致
/** 构造临时工作区主根（仅放一个主根文件，用于回归对照） */
function makeMainWorkspace(): string {
  const root = path.resolve(mkdtempSync(path.join(tmpdir(), 'yuna-mainroot-')));
  writeFileSync(path.join(root, 'main.ts'), 'export const MAIN_ONLY = 1;\n');
  return root;
}

/** 构造临时参考项目根（在主根之外，模拟外部参考项目根形态） */
function makeReferenceRoot(): string {
  const root = path.resolve(mkdtempSync(path.join(tmpdir(), 'yuna-refroot-')));
  mkdirSync(path.join(root, 'pkg'));
  mkdirSync(path.join(root, 'empty'));
  writeFileSync(path.join(root, 'pkg', 'target.ts'), 'export const REF_MARKER = 42;\n');
  return root;
}

/** 类型收窄：从工具集取出可执行工具（inputSchema/execute 形状） */
function getExecute(set: Record<string, unknown>, name: string): {
  execute: (input: unknown, options?: unknown) => Promise<string>;
} {
  const tool = set[name] as { execute: (input: unknown, options?: unknown) => Promise<string> } | undefined;
  expect(tool).toBeDefined();
  expect(typeof tool?.execute).toBe('function');
  return tool as never;
}

describe('buildIdeToolSet — 多根工作区 grep 参考项目根寻址', () => {
  let workspaceRoot: string;
  let referenceRoot: string;
  let set: Record<string, unknown>;

  beforeAll(async () => {
    // info 强制 legacy 文件工具模式：本用例验证 IDE 自建 grep 的多根寻址（omp 模式下五件套会被代理工具替换）
    process.env.YUAN_AI_TOOLS_MODE = 'legacy';
    workspaceRoot = makeMainWorkspace();
    referenceRoot = makeReferenceRoot();
    // info 形参位次：referenceRoots 为第 12 个（见 buildIdeToolSet 签名），前 9 个可选参数省略
    set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-test',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      [referenceRoot],
    )) as Record<string, unknown>;
  }, 30_000);

  afterAll(() => {
    delete process.env.YUAN_AI_TOOLS_MODE;
    rmSync(workspaceRoot, { recursive: true, force: true });
    rmSync(referenceRoot, { recursive: true, force: true });
  });

  it('grep 以参考根绝对路径 scope：命中其内文件并回显绝对路径', async () => {
    const out = await getExecute(set, 'grep').execute({
      pattern: 'REF_MARKER',
      path: referenceRoot,
    });
    // info 回归断言：修复前 fs.stat 拼错路径全部失败 → 「No matches found」假阴性
    expect(out).not.toContain('No matches found');
    expect(out).toContain('target.ts');
    // info 参考候选以绝对路径形态回显（工具描述承诺「results carry absolute paths」）
    expect(out).toContain(referenceRoot.replace(/\\/g, '/'));
  });

  it('grep 无 path 限定：参考根候选同样被真实读取（非仅 scope 限定路径）', async () => {
    const out = await getExecute(set, 'grep').execute({ pattern: 'REF_MARKER' });
    expect(out).not.toContain('No matches found');
    expect(out).toContain('target.ts');
  });

  it('grep content 模式对参考根文件给出 path:line: text 行级命中', async () => {
    const out = await getExecute(set, 'grep').execute({
      pattern: 'REF_MARKER',
      path: referenceRoot,
      output_mode: 'content',
    });
    expect(out).toContain('target.ts:1:');
    expect(out).toContain('REF_MARKER');
  });

  it('主根自身检索不受影响（回归对照）', async () => {
    const out = await getExecute(set, 'grep').execute({
      pattern: 'MAIN_ONLY',
      path: workspaceRoot,
    });
    expect(out).toContain('main.ts');
  });

  it('主根与参考根候选互不串扰：主根模式不命中参考文件', async () => {
    const mainOnly = await getExecute(set, 'grep').execute({ pattern: 'MAIN_ONLY' });
    expect(mainOnly).toContain('main.ts');
    expect(mainOnly).not.toContain('target.ts');
  });
});
