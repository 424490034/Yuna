/**
 * buildIdeToolSet 运行时验证 — glob 截断先行（stat 窗口）
 *
 * 覆盖：命中超 GLOB_STAT_WINDOW 的根仅在窗口内做 mtime 排序并附截断提示；
 * 命中不超窗不附提示（常态零感知）；输出头命中数保持全量口径；
 * 多根工作区窗口按根独立（参考根不因主根超窗被挤出，绝对路径寻址可 stat）。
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
import { GLOB_MAX_RESULTS, GLOB_STAT_WINDOW } from '../workspaceToolsCore';

/** 构造临时工作区：big 目录放超窗命中，small 目录放不超窗命中 */
function makeWorkspace(): string {
  const root = path.resolve(mkdtempSync(path.join(tmpdir(), 'yuna-glob-window-')));
  mkdirSync(path.join(root, 'big'));
  mkdirSync(path.join(root, 'small'));
  // info 超窗目录：命中数 = 窗口 + 1（恰好触发截断先行）
  for (let i = 0; i <= GLOB_STAT_WINDOW; i += 1) {
    writeFileSync(path.join(root, 'big', `f${String(i).padStart(4, '0')}.ts`), `export const B${i} = 1;\n`);
  }
  // info 不超窗目录：常态命中（不应附提示）
  for (let i = 0; i < 3; i += 1) {
    writeFileSync(path.join(root, 'small', `s${i}.ts`), `export const S${i} = 1;\n`);
  }
  return root;
}

/** 构造临时参考项目根（主根之外；3 个不超窗命中，晚于主根文件创建） */
function makeReferenceRoot(): string {
  const root = path.resolve(mkdtempSync(path.join(tmpdir(), 'yuna-glob-refroot-')));
  for (let i = 0; i < 3; i += 1) {
    writeFileSync(path.join(root, `f90${i}.ts`), `export const R${i} = 1;\n`);
  }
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

describe('buildIdeToolSet — glob 截断先行（stat 窗口）', () => {
  let workspaceRoot: string;
  let referenceRoot: string;
  let set: Record<string, unknown>;
  let setWithRef: Record<string, unknown>;

  beforeAll(async () => {
    // info 强制 legacy 文件工具模式：本用例验证 IDE 自建 glob（IDE 模式下五件套会被代理工具替换）
    process.env.YUAN_AI_TOOLS_MODE = 'legacy';
    workspaceRoot = makeWorkspace();
    referenceRoot = makeReferenceRoot();
    set = (await buildIdeToolSet(workspaceRoot, 'thread-glob-window')) as Record<string, unknown>;
    // info 形参位次：referenceRoots 为第 12 个（见 buildIdeToolSet 签名），前 10 个可选参数省略
    setWithRef = (await buildIdeToolSet(
      workspaceRoot,
      'thread-glob-window-ref',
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

  it('命中超窗：输出头保持全量计数并附截断先行提示', async () => {
    const out = await getExecute(set, 'glob').execute({ pattern: 'big/*.ts' });
    const total = GLOB_STAT_WINDOW + 1;
    expect(out).toContain(`Found ${total} files (showing first ${GLOB_MAX_RESULTS})`);
    expect(out).toContain(`Note: ${total} files matched`);
    expect(out).toContain(
      `roots with more than ${GLOB_STAT_WINDOW} matches were ranked within the first ${GLOB_STAT_WINDOW}`,
    );
  });

  it('命中不超窗：不附截断提示（常态零感知）', async () => {
    const out = await getExecute(set, 'glob').execute({ pattern: 'small/*.ts' });
    expect(out).toContain('small/s0.ts');
    expect(out).not.toContain('Note:');
  });

  it('窗口外目录文件不混入窗口结果（模式限定目录独立统计）', async () => {
    const out = await getExecute(set, 'glob').execute({ pattern: 'small/*.ts' });
    expect(out).not.toContain('big/');
  });

  it('多根窗口独立：参考根本身在窗口内，命中计入全量且结果回显绝对路径', async () => {
    const out = await getExecute(setWithRef, 'glob').execute({ pattern: '**/f*.ts' });
    // info 主根 401 命中（超窗取前 400）+ 参考根 3 命中（不超窗全量），全量计数 404
    const total = GLOB_STAT_WINDOW + 1 + 3;
    expect(out).toContain(`Found ${total} files (showing first ${GLOB_MAX_RESULTS})`);
    expect(out).toContain(`Note: ${total} files matched`);
    // info 参考根晚于主根创建（mtime 更新）且不被主根超窗挤出：绝对路径出现在结果中
    expect(out).toContain(referenceRoot.replace(/\\/g, '/'));
  });
});
