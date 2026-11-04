/**
 * buildIdeToolSet 运行时验证 — read_file 的 JSON 查询分流接线
 *
 * 覆盖：`path?q=<filter>` 走查询而不整文件回注；查询失败明确报错；
 * 非 JSON 内容带查询串被拒（不静默返回空）；无查询串的普通读取保持行号分页口径。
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
  getYunaWindowKindById: () => null,
  resolveYunaWindowHostId: () => 'host-test',
}));

// info ai SDK 保留真实 tool/stepCountIs，仅切断流式入口
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  streamText: jest.fn(),
  generateText: jest.fn(),
}));

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { buildIdeToolSet } from '../ideChatService';

/** 构造含 JSON 文档与文本文件的临时工作区 */
function makeWorkspace(): string {
  const root = path.resolve(mkdtempSync(path.join(tmpdir(), 'yuna-json-read-')));
  writeFileSync(
    path.join(root, 'data.json'),
    JSON.stringify(
      {
        items: [
          { id: 1, status: 'ok', name: 'alpha' },
          { id: 2, status: 'fail', name: 'beta' },
          { id: 3, status: 'ok', name: 'gamma' },
        ],
        meta: { total: 3 },
      },
      null,
      2,
    ),
  );
  writeFileSync(path.join(root, 'rows.jsonl'), ['{"id":1}', '{"id":2}'].join('\n'));
  writeFileSync(path.join(root, 'notes.txt'), 'plain text\nsecond line\n');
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

describe('buildIdeToolSet — read_file JSON 查询分流', () => {
  let workspaceRoot: string;
  let set: Record<string, unknown>;

  beforeAll(async () => {
    process.env.YUAN_AI_TOOLS_MODE = 'legacy';
    workspaceRoot = makeWorkspace();
    set = (await buildIdeToolSet(workspaceRoot, 'thread-json-read')) as Record<string, unknown>;
  }, 30_000);

  afterAll(() => {
    delete process.env.YUAN_AI_TOOLS_MODE;
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  it('?q= 过滤器只回注命中值，不再整文件带行号', async () => {
    const out = await getExecute(set, 'read_file').execute({ relPath: 'data.json?q=.meta.total' });
    expect(out).toContain('[data.json?q=.meta.total]');
    expect(out).toContain('3');
    // info 查询结果不带行号前缀（与整文件分页读取区分）
    expect(out).not.toMatch(/^\s+1\|/m);
  });

  it('?q= 支持数组展开与 select 过滤', async () => {
    const out = await getExecute(set, 'read_file').execute({
      relPath: 'data.json?q=.items[] | select(.status == "ok") | .name&raw=true',
    });
    expect(out.split('\n').filter((line) => line === 'alpha' || line === 'gamma')).toEqual([
      'alpha',
      'gamma',
    ]);
  });

  it('&limit/&offset 分页并给出续读提示', async () => {
    const out = await getExecute(set, 'read_file').execute({
      relPath: 'data.json?q=.items[].id&limit=1&offset=1',
    });
    expect(out).toContain('2');
    expect(out).toContain('to continue');
  });

  it('尾随 :N-M 行选择器作用在查询输出上', async () => {
    const out = await getExecute(set, 'read_file').execute({
      relPath: 'data.json?q=.items[].name&raw=true:2-2',
    });
    expect(out).toContain('beta');
    expect(out).not.toContain('alpha');
    expect(out).toContain('line selector :2-2 applied');
  });

  it('jsonl 逐行解析为多文档', async () => {
    const out = await getExecute(set, 'read_file').execute({ relPath: 'rows.jsonl?q=.id' });
    expect(out.split('\n').filter((line) => line.trim() === '1' || line.trim() === '2')).toHaveLength(2);
  });

  it('不支持的过滤器明确报错，不退化成整文件读取', async () => {
    const out = await getExecute(set, 'read_file').execute({ relPath: 'data.json?q=.items | map(.id)' });
    expect(out).toContain('error: unsupported JSON filter');
    expect(out).not.toContain('"status"');
  });

  it('非 JSON 内容带 ?q= 被拒，不静默返回空', async () => {
    const out = await getExecute(set, 'read_file').execute({ relPath: 'notes.txt?q=.a' });
    expect(out).toContain('does not look like JSON');
  });

  it('无查询串的普通读取仍带行号分页', async () => {
    const out = await getExecute(set, 'read_file').execute({ relPath: 'notes.txt' });
    expect(out).toContain('plain text');
    expect(out).toMatch(/\s+1\|plain text/);
  });

  it('查询串不影响工作区白名单校验（越界仍报错）', async () => {
    const out = await getExecute(set, 'read_file').execute({ relPath: '../outside.json?q=.' });
    expect(out).toContain('path is outside the workspace');
  });
});
