/**
 * buildIdeToolSet 运行时验证 — list_dir / send_input 工具注册与行为
 *
 * 覆盖：工具注册门控（threadId+workspaceRoot）/ list_dir 真实目录列举与路径安全 /
 * send_input 排队受理、终态拒绝、interrupt 抢占中止 / explore 白名单同步
 */

// info 共享注册表：ideChatService 模块内单例与测试用例同口径（factory 引用约定 mock 前缀）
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

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { buildIdeToolSet } from '../ideChatService';
import { writeIdeXdevEnabled } from '../ideXdevSettingsCore';
import { EXPLORE_TOOL_NAMES } from '../../subagents/delegationCore';

/** 构造临时工作区（含子目录/文件/空目录，用后清理） */
function makeFixtureWorkspace(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'yuna-toolset-'));
  mkdirSync(path.join(root, 'src'));
  mkdirSync(path.join(root, 'docs'));
  mkdirSync(path.join(root, 'empty-dir'));
  writeFileSync(path.join(root, 'package.json'), '{}');
  writeFileSync(path.join(root, 'README.md'), '# t');
  writeFileSync(path.join(root, 'src', 'index.ts'), 'export {};');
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

describe('buildIdeToolSet — list_dir / send_input 运行时行为', () => {
  let workspaceRoot: string;
  let set: Record<string, unknown>;

  // info 该 hook 走真实 fs I/O 并装配完整工具集（含知识库只读工具集初始化），
  // info 全量并行跑时耗时逼近 jest 默认 5s hook 上限，故显式放宽
  beforeAll(async () => {
    // info 关闭 xdev 挂载，list_dir/send_input 保持在顶层工具面
    writeIdeXdevEnabled(false);
    workspaceRoot = makeFixtureWorkspace();
    set = (await buildIdeToolSet(workspaceRoot, 'thread-test')) as Record<string, unknown>;
  }, 30_000);

  afterAll(() => {
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  it('threadId+workspaceRoot 齐备时注册 list_dir 与 send_input', () => {
    expect(set['list_dir']).toBeDefined();
    expect(set['send_input']).toBeDefined();
  });

  it('list_dir 默认列根：目录优先排序，[dir]/[file] 标记', async () => {
    const out = await getExecute(set, 'list_dir').execute({});
    const lines = out.split('\n');
    // info 首行为分页摘要（total/returned/offset），内容行从第二行开始
    const contentLines = lines.slice(1);
    // info 目录在前且按 localeCompare 排序：docs < empty-dir < src，目录带尾斜杠
    expect(contentLines[0]).toBe('[dir]  docs/');
    expect(contentLines[1]).toBe('[dir]  empty-dir/');
    expect(contentLines[2]).toBe('[dir]  src/');
    // info 文件行按 localeCompare 排序（大小写不敏感：package.json < README.md）
    const fileLines = lines.filter((l) => l.startsWith('[file]'));
    expect(fileLines).toEqual(['[file] package.json', '[file] README.md']);
  });

  it('list_dir 相对子路径：仅单层条目', async () => {
    const out = await getExecute(set, 'list_dir').execute({ relPath: 'src' });
    expect(out).toContain('[file] index.ts');
  });

  it('list_dir 空目录返回占位文案', async () => {
    const out = await getExecute(set, 'list_dir').execute({ relPath: 'empty-dir' });
    expect(out).toBe('(empty directory)');
  });

  it('list_dir 越界路径拒绝（工作区白名单）', async () => {
    const outside = await getExecute(set, 'list_dir').execute({ relPath: '../' });
    expect(outside).toContain('error: path is outside the workspace');
    // info 反斜杠与绝对路径注入同样拦截
    const abs = await getExecute(set, 'list_dir').execute({
      relPath: path.join(tmpdir(), 'yuna-toolset-anything'),
    });
    expect(abs).toContain('error: path is outside the workspace');
  });

  it('list_dir 不存在目录返回 ENOENT 文案', async () => {
    const out = await getExecute(set, 'list_dir').execute({ relPath: 'no-such-dir' });
    expect(out).toBe('error: directory not found (no-such-dir)');
  });

  it('EXPLORE_TOOL_NAMES 同步包含 list_dir（explore 子代理可用）', () => {
    expect(EXPLORE_TOOL_NAMES).toContain('list_dir');
  });

  it('send_input 目标不存在返回 error', async () => {
    const out = await getExecute(set, 'send_input').execute({
      target: 'ta-99999',
      message: 'hi',
    });
    expect(out).toContain('error: task not found');
  });

  it('send_input running 任务受理排队并返回 ok', async () => {
    const task = mockSharedRegistry.create('thread-test', '长任务', {
      controller: new AbortController(),
    });
    const out = await getExecute(set, 'send_input').execute({
      target: task.id,
      message: '补充指令',
    });
    expect(out).toBe(`ok: message queued for ${task.id} (continues after current round)`);
    // info 队列真实写入（drain 一次性消费验证）
    expect(mockSharedRegistry.drainQueuedInputs(task.id)).toEqual(['补充指令']);
    mockSharedRegistry.finish(task.id, 'completed', 'done');
  });

  it('send_input 终态任务拒绝并指引 resume_agent', async () => {
    const task = mockSharedRegistry.create('thread-test', '已完成任务');
    mockSharedRegistry.finish(task.id, 'completed', 'done');
    const out = await getExecute(set, 'send_input').execute({
      target: task.id,
      message: '再来',
    });
    expect(out).toContain('error:');
    expect(out).toContain('resume_agent');
  });

  it('send_input interrupt=true 立即中止当前轮', async () => {
    const controller = new AbortController();
    const task = mockSharedRegistry.create('thread-test', '需抢占任务', { controller });
    const out = await getExecute(set, 'send_input').execute({
      target: task.id,
      message: '纠偏指令',
      interrupt: true,
    });
    expect(out).toBe(`ok: message queued for ${task.id} (interrupted current run)`);
    // info 抢占语义：任务 runtime controller 已中止，后台轮循环识别「中断+队列非空」续跑
    expect(controller.signal.aborted).toBe(true);
    expect(mockSharedRegistry.get(task.id)?.status).toBe('running');
    mockSharedRegistry.drainQueuedInputs(task.id);
  });
});
