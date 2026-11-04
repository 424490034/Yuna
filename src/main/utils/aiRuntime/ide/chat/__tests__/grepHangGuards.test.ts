/**
 * grep 工具卡死守卫测试：收尾超时、扫描超时、文件数上限提示。
 * 目的：命中流或 rg 阶段悬挂时，工具必须在预算内返回并显式声明结果不完整。
 */

const mockActualSubAgentCore = jest.requireActual('../subAgentCore');
const mockSharedRegistry = mockActualSubAgentCore.createSubAgentRegistry();

jest.mock('../subAgentCore', () => ({
  __esModule: true,
  ...mockActualSubAgentCore,
  createSubAgentRegistry: () => mockSharedRegistry,
}));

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
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: () => null,
  resolveYunaWindowHostId: () => 'host-test',
}));
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  streamText: jest.fn(),
  generateText: jest.fn(),
}));

const mockSearchIntegrationModule = jest.requireActual('../tools/searchIntegration');
jest.mock('../tools/searchIntegration', () => ({
  ...mockSearchIntegrationModule,
  createBoundedCollector: jest.fn(),
}));

jest.mock('../../../../nodeServer/server/ideAsync/searchRgCore', () => {
  const actual = jest.requireActual('../../../../nodeServer/server/ideAsync/searchRgCore');
  return { ...actual, runRgSearchStreaming: jest.fn() };
});

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { buildIdeToolSet } from '../ideChatService';
import { createBoundedCollector, type BoundedCollector } from '../tools/searchIntegration';
import {
  runRgSearchStreaming,
  type RgSearchRunStats,
} from '../../../../nodeServer/server/ideAsync/searchRgCore';

/** grep 工具执行面 */
interface GrepTool {
  execute: (input: { pattern: string; path?: string }) => Promise<string>;
}

/** 从工具集取指定工具并校验可执行 */
function getTool(set: Record<string, unknown>, name: string): GrepTool {
  const tool = set[name] as GrepTool | undefined;
  if (!tool) {
    throw new Error(`missing tool: ${name}`);
  }
  return tool;
}

/** 构造 rg 运行遥测 */
function makeStats(overrides: Partial<RgSearchRunStats> = {}): RgSearchRunStats {
  return {
    rgPath: 'rg',
    args: [],
    exitCode: 0,
    signal: null,
    firstLineMs: 0,
    elapsedMs: 1,
    linesRead: 0,
    filesScanned: 0,
    filesCapped: false,
    emitted: 0,
    hitCount: 0,
    truncated: false,
    aborted: false,
    ...overrides,
  };
}

/** 永不结算的收集器：模拟在途批次悬挂 */
function hangingCollector<T>(): BoundedCollector<T> {
  return {
    push: () => new Promise<void>(() => undefined),
    pushMany: () => new Promise<void>(() => undefined),
    finish: () => new Promise(() => undefined),
  };
}

/** 等待一个事件循环轮次，让异步路径探测与 rg 调用推进 */
function tick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe('buildIdeToolSet · grep 卡死守卫', () => {
  let workspaceRoot: string;
  let set: Record<string, unknown>;
  const realSetTimeout = global.setTimeout;

  beforeAll(async () => {
    process.env.YUAN_AI_TOOLS_MODE = 'legacy';
    workspaceRoot = path.resolve(mkdtempSync(path.join(tmpdir(), 'yuna-grep-guard-')));
    set = (await buildIdeToolSet(workspaceRoot, 'thread-grep-guard')) as Record<string, unknown>;
  }, 30_000);

  beforeEach(() => {
    jest.mocked(createBoundedCollector).mockImplementation(
      mockSearchIntegrationModule.createBoundedCollector,
    );
    jest.mocked(runRgSearchStreaming).mockResolvedValue({ stats: makeStats() });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  afterAll(() => {
    delete process.env.YUAN_AI_TOOLS_MODE;
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  it('收尾悬挂时 10s 预算触发并返回不完整声明', async () => {
    jest.mocked(createBoundedCollector).mockReturnValue(hangingCollector());
    const captured: Array<() => void> = [];
    jest.spyOn(global, 'setTimeout').mockImplementation(((
      callback: (...args: unknown[]) => void,
      delay?: number,
      ...args: unknown[]
    ) => {
      if (delay === 10_000) {
        captured.push(() => callback(...args));
        return 0 as unknown as NodeJS.Timeout;
      }
      return realSetTimeout(callback, delay, ...args);
    }) as unknown as typeof setTimeout);

    const pending = getTool(set, 'grep').execute({ pattern: 'needle' });
    for (let i = 0; i < 200 && captured.length === 0; i += 1) {
      await tick();
    }
    const fireFinalize = captured[0];
    expect(fireFinalize).toBeDefined();
    fireFinalize?.();

    const out = await pending;
    expect(out).toContain('result delivery timed out after 10s');
    expect(out).toContain('INCOMPLETE');
  });

  it('扫描超时时中止 rg 并返回 30s 不完整声明', async () => {
    const captured: Array<() => void> = [];
    jest.spyOn(global, 'setTimeout').mockImplementation(((
      callback: (...args: unknown[]) => void,
      delay?: number,
      ...args: unknown[]
    ) => {
      if (delay === 30_000) {
        captured.push(() => callback(...args));
        return 0 as unknown as NodeJS.Timeout;
      }
      return realSetTimeout(callback, delay, ...args);
    }) as unknown as typeof setTimeout);
    jest.mocked(runRgSearchStreaming).mockImplementation((_input, _onEvent, signal) =>
      new Promise((resolve) => {
        const finish = (): void => {
          resolve({ stats: makeStats({ aborted: true, exitCode: null, signal: 'SIGTERM' }) });
        };
        if (!signal || signal.aborted) {
          finish();
          return;
        }
        signal.addEventListener('abort', finish, { once: true });
      }),
    );

    const pending = getTool(set, 'grep').execute({ pattern: 'needle' });
    for (let i = 0; i < 200 && captured.length === 0; i += 1) {
      await tick();
    }
    const fireScan = captured[0];
    expect(fireScan).toBeDefined();
    fireScan?.();

    const out = await pending;
    expect(out).toContain('scan timed out after 30s');
    expect(out).toContain('INCOMPLETE');
  });

  it('文件数上限命中时显式提示结果不完整', async () => {
    jest
      .mocked(runRgSearchStreaming)
      .mockResolvedValue({ stats: makeStats({ filesCapped: true, truncated: true }) });

    const out = await getTool(set, 'grep').execute({ pattern: 'needle' });
    expect(out).toContain('scan stopped after');
    expect(out).toContain('INCOMPLETE');
  });
});
