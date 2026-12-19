/**
 * grep 混合目标链路测试：`;` 列表中内部 URL 与本地路径逐个检索。
 *
 * 内部 URL 经 enumerate 展开，本地路径经 rg 管道；两者命中都要出现在结果中。
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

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
  McpClientRuntime: { getAllRuntimeInfos: () => ({}), onStatusChanged: () => () => undefined },
}));
jest.mock('../../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: { getAll: jest.fn(async () => []) },
}));
jest.mock('../agentSnapshotService', () => ({
  buildPendingPatchesForThread: jest.fn(),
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
// info 本地 rg 管道以受控实现替换：记录入参并产出固定命中
jest.mock('../../../../nodeServer/server/ideAsync/searchRgCore', () => ({
  ...jest.requireActual('../../../../nodeServer/server/ideAsync/searchRgCore'),
  runRgSearchStreaming: jest.fn(),
}));
// info IDE worker 客户端以受控实现替换：原生 grep 代理的本地检索走该调用
const mockToolCall = jest.fn();
jest.mock('../../../../ai/tools/ide/IdeToolWorkerClient', () => ({
  ...jest.requireActual('../../../../ai/tools/ide/IdeToolWorkerClient'),
  getIdeToolWorkerClient: () => ({ call: mockToolCall }),
}));

import { buildIdeToolSet } from '../ideChatService';
import * as ideNativeTools from '../ideNativeTools';
import { IdeUrlRouter } from '../ideUrlRouterCore';
import type { InternalUrl, ProtocolHandler, ResolveContext } from '../ideUrlRouterTypes';
import {
  runRgSearchStreaming,
  type RgSearchRunStats,
  type RgStreamOnEvent,
  type RgStreamRunResult,
} from '../../../../nodeServer/server/ideAsync/searchRgCore';

/** 受控 rg 运行 mock */
const runRgMock = runRgSearchStreaming as jest.MockedFunction<typeof runRgSearchStreaming>;

/** 构造最小 rg 运行统计 */
function createRunStats(): RgSearchRunStats {
  return {
    rgPath: 'mock-rg',
    args: [],
    exitCode: 0,
    signal: null,
    firstLineMs: 0,
    elapsedMs: 0,
    linesRead: 1,
    filesScanned: 1,
    filesCapped: false,
    emitted: 1,
    hitCount: 1,
    truncated: false,
    aborted: false,
  };
}

/** 构造可枚举的虚拟内部 URL handler */
function makeDemoHandler(): ProtocolHandler {
  return {
    scheme: 'demourl',
    spec: { backing: 'virtual', selectors: 'none', immutable: true },
    resolve: async (url: InternalUrl, _context?: ResolveContext) => ({
      url: String(url),
      content: '',
      contentType: 'text/plain' as const,
    }),
    enumerate: async () => [
      { url: 'demourl://1', content: 'needle from url' },
      { url: 'demourl://2', content: 'other content' },
    ],
  };
}

describe('grep 混合目标列表', () => {
  let workspaceRoot = '';

  beforeEach(() => {
    IdeUrlRouter.resetForTests();
    IdeUrlRouter.instance().register(makeDemoHandler());
    runRgMock.mockReset();
    mockToolCall.mockReset();
    workspaceRoot = mkdtempSync(path.join(tmpdir(), 'yuna-grep-mixed-'));
  });

  afterEach(() => {
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  it('内部 URL 与本地路径都产出命中', async () => {
    writeFileSync(path.join(workspaceRoot, 'notes.txt'), 'needle local\n', 'utf8');
    runRgMock.mockImplementation(
      async (params, onEvent: RgStreamOnEvent): Promise<RgStreamRunResult> => {
        // info 本地路径目标必须进入 rg 参数（未被内部 URL 整串吞掉）
        expect(params.pathGlobs).toContain('notes.txt');
        onEvent({
          type: 'match',
          match: {
            filePath: path.join(workspaceRoot, 'notes.txt'),
            line: 1,
            endLine: 1,
            preview: 'needle local',
            ranges: [{ start: 0, end: 6 }],
          },
        });
        return { stats: createRunStats() };
      },
    );
    mockToolCall.mockImplementation(async (input: { params: Record<string, unknown> }) => {
      // info 原生 grep 代理的本地检索参数只含本地目标
      expect(input.params.path).toContain('notes.txt');
      return { content: [{ type: 'text', text: 'notes.txt\n*1|needle local' }] };
    });
    const set = (await buildIdeToolSet(workspaceRoot, 'thread-grep-mixed')) as Record<string, unknown>;
    const grep = set.grep as { execute: (input: unknown) => Promise<string> };
    const output = await grep.execute({ pattern: 'needle', path: 'demourl://1;notes.txt' });
    // info 两个目标都参与检索：URL 文档命中 + 本地文件命中
    expect(output).toContain('demourl://1');
    expect(output).toContain('needle from url');
    expect(output).toContain('notes.txt');
    expect(output).toContain('needle local');
  });

  it('无扩展名文件被点名时按文本模式检索', async () => {
    writeFileSync(path.join(workspaceRoot, 'rustc'), '\u0000needle\n', 'utf8');
    runRgMock.mockImplementation(
      async (params, onEvent: RgStreamOnEvent): Promise<RgStreamRunResult> => {
        // info 无扩展名但真实存在的文件：按文件锚定并启用文本模式，而非退化为目录扫描
        expect(params.textMode).toBe(true);
        expect(params.pathGlobs).toContain('rustc');
        onEvent({
          type: 'match',
          match: {
            filePath: path.join(workspaceRoot, 'rustc'),
            line: 1,
            endLine: 1,
            preview: 'needle',
            ranges: [{ start: 0, end: 6 }],
          },
        });
        return { stats: createRunStats() };
      },
    );
    // info 原生注册失败：保留自建 grep 执行器
    const nativeSpy = jest
      .spyOn(ideNativeTools, 'buildIdeNativeToolEntries')
      .mockRejectedValueOnce(new Error('native down'));
    try {
      const set = (await buildIdeToolSet(workspaceRoot, 'thread-grep-rustc')) as Record<string, unknown>;
      const grep = set.grep as { execute: (input: unknown) => Promise<string> };
      const output = await grep.execute({ pattern: 'needle', path: 'rustc' });
      // info 单文件 scope 不渲染文件头，命中正文可见即证明该文件被检索
      expect(output).toContain('needle');
    } finally {
      nativeSpy.mockRestore();
    }
  });

  it('原生工具注册失败时自建 grep 也分别检索', async () => {
    writeFileSync(path.join(workspaceRoot, 'notes.txt'), 'needle local\n', 'utf8');
    runRgMock.mockImplementation(
      async (params, onEvent: RgStreamOnEvent): Promise<RgStreamRunResult> => {
        expect(params.pathGlobs).toContain('notes.txt');
        onEvent({
          type: 'match',
          match: {
            filePath: path.join(workspaceRoot, 'notes.txt'),
            line: 1,
            endLine: 1,
            preview: 'needle local',
            ranges: [{ start: 0, end: 6 }],
          },
        });
        return { stats: createRunStats() };
      },
    );
    // info 原生注册失败：保留自建 grep 执行器
    const nativeSpy = jest
      .spyOn(ideNativeTools, 'buildIdeNativeToolEntries')
      .mockRejectedValueOnce(new Error('native down'));
    try {
      const set = (await buildIdeToolSet(workspaceRoot, 'thread-grep-self')) as Record<string, unknown>;
      const grep = set.grep as { execute: (input: unknown) => Promise<string> };
      const output = await grep.execute({ pattern: 'needle', path: 'demourl://1;notes.txt' });
      expect(output).toContain('demourl://1');
      expect(output).toContain('needle from url');
      expect(output).toContain('needle local');
      // info 本地目标已进入 rg 参数（单文件 scope 不渲染文件头）
      expect(runRgMock).toHaveBeenCalledTimes(1);
    } finally {
      nativeSpy.mockRestore();
    }
  });
});
