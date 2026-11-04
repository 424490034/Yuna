/**
 * buildIdeToolSet 运行时验证 — edit_file 的 hashline 协议接线
 *
 * 覆盖：read_file 签发内容标签并登记 seen-lines；段头哈希校验、行锚越界/未展示
 * 拒绝、普通 old_string 兼容路径、连续无变更 no-op 升级，以及编辑后新标签可复用。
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
  registerSnapshotBeforeWrite: jest.fn(async () => ({ ok: true })),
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

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { buildIdeToolSet } from '../ideChatService';

/** 构造临时工作区与文件 */
function makeWorkspace(content: string): string {
  const root = path.resolve(mkdtempSync(path.join(tmpdir(), 'yuna-edit-hashline-')));
  writeFileSync(path.join(root, 'a.ts'), content);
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

/** 从 read_file 输出提取 `[path#TAG]` 段头标签 */
function extractTag(output: string, relPath: string): string {
  const match = new RegExp(`\\[${relPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}#([0-9A-F]{4})\\]`).exec(output);
  expect(match).not.toBeNull();
  return match?.[1] ?? '';
}

describe('buildIdeToolSet — edit_file hashline 接线', () => {
  let workspaceRoot: string;
  let set: Record<string, unknown>;

  beforeAll(async () => {
    process.env.YUAN_AI_TOOLS_MODE = 'legacy';
  });

  beforeEach(async () => {
    workspaceRoot = makeWorkspace('alpha\nbeta\ngamma\n');
    set = (await buildIdeToolSet(workspaceRoot, `thread-edit-${Date.now()}-${Math.random()}`)) as Record<string, unknown>;
  });

  afterEach(() => {
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  afterAll(() => {
    delete process.env.YUAN_AI_TOOLS_MODE;
  });

  it('read_file 输出携带内容标签', async () => {
    const out = await getExecute(set, 'read_file').execute({ relPath: 'a.ts' });
    expect(out).toMatch(/\[a\.ts#[0-9A-F]{4}\]/);
  });

  it('段头 + 行锚命中真实编辑分支', async () => {
    const read = await getExecute(set, 'read_file').execute({ relPath: 'a.ts' });
    const tag = extractTag(read, 'a.ts');
    const out = await getExecute(set, 'edit_file').execute({
      relPath: 'a.ts',
      old_string: `[a.ts#${tag}]\n2|beta`,
      new_string: 'BETA',
    });
    expect(out).toContain('ok: edited a.ts');
    expect(readFileSync(path.join(workspaceRoot, 'a.ts'), 'utf8')).toBe('alpha\nBETA\ngamma\n');
  });

  it('未展示行的锚点拒绝，补读后放行', async () => {
    const read = await getExecute(set, 'read_file').execute({ relPath: 'a.ts', limit: 1 });
    const tag = extractTag(read, 'a.ts');
    const blocked = await getExecute(set, 'edit_file').execute({
      relPath: 'a.ts',
      old_string: `[a.ts#${tag}]\n2|beta`,
      new_string: 'BETA',
    });
    expect(blocked).toContain('was never shown');
    await getExecute(set, 'read_file').execute({ relPath: 'a.ts', offset: 2, limit: 2 });
    const out = await getExecute(set, 'edit_file').execute({
      relPath: 'a.ts',
      old_string: `[a.ts#${tag}]\n2|beta`,
      new_string: 'BETA',
    });
    expect(out).toContain('ok: edited a.ts');
  });

  it('旧段头（读后文件已变）拒绝编辑', async () => {
    const read = await getExecute(set, 'read_file').execute({ relPath: 'a.ts' });
    const tag = extractTag(read, 'a.ts');
    await getExecute(set, 'write_file').execute({ relPath: 'a.ts', content: 'changed\n' });
    const out = await getExecute(set, 'edit_file').execute({
      relPath: 'a.ts',
      old_string: `[a.ts#${tag}]\n1|alpha`,
      new_string: 'ALPHA',
    });
    expect(out).toContain('file changed between read and edit');
  });

  it('无段头的普通 old_string 兼容路径', async () => {
    await getExecute(set, 'read_file').execute({ relPath: 'a.ts' });
    const out = await getExecute(set, 'edit_file').execute({
      relPath: 'a.ts',
      old_string: 'beta',
      new_string: 'BETA',
    });
    expect(out).toContain('ok: edited a.ts');
  });

  it('连续无变更编辑升级为 no-op 错误', async () => {
    await getExecute(set, 'read_file').execute({ relPath: 'a.ts' });
    const edit = getExecute(set, 'edit_file');
    const payload = { relPath: 'a.ts', old_string: 'beta', new_string: 'beta', replace_all: true };
    expect(await edit.execute(payload)).toContain('No changes');
    expect(await edit.execute(payload)).toContain('No changes');
    expect(await edit.execute(payload)).toContain('no-op');
  });

  it('编辑成功返回的新段头可直接用于下一次编辑', async () => {
    const read = await getExecute(set, 'read_file').execute({ relPath: 'a.ts' });
    const tag = extractTag(read, 'a.ts');
    const first = await getExecute(set, 'edit_file').execute({
      relPath: 'a.ts',
      old_string: `[a.ts#${tag}]\n2|beta`,
      new_string: 'BETA',
    });
    const newTag = extractTag(first, 'a.ts');
    const second = await getExecute(set, 'edit_file').execute({
      relPath: 'a.ts',
      old_string: `[a.ts#${newTag}]\n3|gamma`,
      new_string: 'GAMMA',
    });
    expect(second).toContain('ok: edited a.ts');
    expect(readFileSync(path.join(workspaceRoot, 'a.ts'), 'utf8')).toBe('alpha\nBETA\nGAMMA\n');
  });
});
