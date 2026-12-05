/**
 * buildIdeToolSet 上下文笔记工具接线验收：
 * 工具注册、审批档位、宿主读写与切段请求透传。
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
  getYunaWindowKindById: () => null,
  resolveYunaWindowHostId: () => 'host-test',
}));
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  streamText: jest.fn(),
  generateText: jest.fn(),
}));

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { buildIdeToolSet, type IdeInteractionContext } from '../ideChatService';
import {
  registerContextNotesHost,
  type ContextNotesHost,
  type ContextNotesReadResponse,
  type ContextNotesWriteResponse,
  type NewContextResponse,
} from '../contextNotesHost';

/** 构造主线工具交互上下文 */
function makeInteraction(): IdeInteractionContext {
  return {
    yunaWinId: 'win-context-notes',
    threadId: 'thread-context-notes',
    signal: new AbortController().signal,
    confirmWrites: false,
    mistakeLimitEnabled: false,
    mistakeThreshold: 3,
    safety: {
      confirmWrites: false,
      mistakeLimitEnabled: false,
      mistakeThreshold: 3,
      shellPermissionMode: 'always',
      skipSafeShellCommandsConfirm: false,
      shouldAvoidPermissionPrompts: false,
      toolPermissionRules: [],
    },
  };
}

describe('buildIdeToolSet 上下文笔记工具', () => {
  let workspaceRoot = '';
  const readMock = jest.fn(async (): Promise<ContextNotesReadResponse> => ({
    ok: true,
    view: {
      currentSegmentId: 'root',
      current: { entryId: 'n1', text: '测试笔记', segmentId: 'root' },
      archived: [{ entryId: 'n0', text: '旧段笔记', segmentId: 'old' }],
    },
  }));
  const writeMock = jest.fn(async (request: { threadId: string; text: string }): Promise<ContextNotesWriteResponse> => {
    void request;
    return { ok: true, entryId: 'n2', segmentId: 'root' };
  });
  const newContextMock = jest.fn(async (): Promise<NewContextResponse> => ({ ok: true }));

  beforeAll(() => {
    workspaceRoot = path.resolve(mkdtempSync(path.join(tmpdir(), 'yuna-context-notes-tool-')));
    const host: ContextNotesHost = {
      read: readMock,
      write: writeMock,
      requestNewContext: newContextMock,
    };
    registerContextNotesHost(host);
  });

  afterAll(() => {
    registerContextNotesHost(null);
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  it('注册工具并声明 essential 分层与读写审批档位', async () => {
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-context-notes',
      makeInteraction(),
    )) as Record<string, unknown>;
    const notes = set['context_notes'] as {
      loadMode?: string;
      description?: string;
      approvalTier: (args: Record<string, unknown>) => string;
    };
    const newContext = set['new_context'] as {
      loadMode?: string;
      approvalTier: (args: Record<string, unknown>) => string;
    };
    expect(notes).toBeDefined();
    expect(newContext).toBeDefined();
    expect(notes.loadMode).toBe('essential');
    expect(newContext.loadMode).toBe('essential');
    expect(notes.approvalTier({})).toBe('read');
    expect(notes.approvalTier({ text: '写笔记' })).toBe('write');
    expect(newContext.approvalTier({})).toBe('write');
    // info 描述须传达上下文笔记维护纪律：紧凑索引、替换过期条目、轮转前落盘
    const description = notes.description ?? '';
    expect(description).toContain('紧凑索引');
    expect(description).toContain('替换过期条目');
    expect(description).toContain('上下文轮转或压缩前');
    // info 描述不得出现品牌或溯源痕迹
    expect(description).not.toMatch(/OMP|oh-my-pi|Oh My Pi|cherry|clawx|omp:\/\/|~\/\.omp/i);
    expect(description).not.toMatch(/对齐|参照|同步自|移植自|照搬|摘自|对标|基准|原版|参考实现/);
  }, 30_000);

  it('工具执行经宿主完成读写并透传切段请求', async () => {
    const set = (await buildIdeToolSet(
      workspaceRoot,
      'thread-context-notes',
      makeInteraction(),
    )) as Record<string, unknown>;
    const notes = set['context_notes'] as {
      execute: (input: { text?: string }) => Promise<string>;
    };
    const newContext = set['new_context'] as {
      execute: (input: Record<string, never>) => Promise<string>;
    };

    const written = await notes.execute({ text: '新笔记' });
    expect(written).toContain('已保存');
    expect(writeMock).toHaveBeenCalledWith({ threadId: 'thread-context-notes', text: '新笔记' });

    const read = await notes.execute({});
    expect(read).toContain('测试笔记');
    expect(read).toContain('旧段笔记');

    const requested = await newContext.execute({});
    expect(requested).toContain('已受理');
    expect(newContextMock).toHaveBeenCalledWith({ threadId: 'thread-context-notes' });
  }, 30_000);
});
