/**
 * 调试查询路由 handler 单测（会话存在性 / 参数校验 / 适配器清单）
 *
 * @jest-environment node
 */

// info mock 会话管理器（handler 仅触达公开查询方法）
const mockGetActiveSession = jest.fn();
const mockListSessions = jest.fn();
const mockStackTrace = jest.fn();
const mockScopes = jest.fn();
const mockVariables = jest.fn();
const mockVariableTree = jest.fn();
jest.mock('../../../../aiRuntime/ide/dap/dapSessionManager', () => ({
  dapSessionManager: {
    getActiveSession: (...args: unknown[]) => mockGetActiveSession(...args),
    listSessions: (...args: unknown[]) => mockListSessions(...args),
    stackTrace: (...args: unknown[]) => mockStackTrace(...args),
    scopes: (...args: unknown[]) => mockScopes(...args),
    variables: (...args: unknown[]) => mockVariables(...args),
    variableTree: (...args: unknown[]) => mockVariableTree(...args),
  },
}));

// info mock 适配器登记（可用性探测注入固定结果）
const mockListAvailable = jest.fn();
jest.mock('../../../../aiRuntime/ide/dap/dapAdapters', () => ({
  listAvailableDapAdapters: (...args: unknown[]) => mockListAvailable(...args),
}));

import {
handleDapSessionList,
handleDapStack,
handleDapScopes,
handleDapVariables,
} from '../dapQuery';
import { handleDapAdapters } from '../dapAdapterQuery';
import type { DapSessionSummary } from '../../../../aiRuntime/ide/dap/dapSessionManager';

/** 各 handler 的入参类型（测试构造用） */
type SessionListProps = Parameters<typeof handleDapSessionList>[0];
type StackProps = Parameters<typeof handleDapStack>[0];
type ScopesProps = Parameters<typeof handleDapScopes>[0];
type VariablesProps = Parameters<typeof handleDapVariables>[0];
type AdaptersProps = Parameters<typeof handleDapAdapters>[0];

/** 构造会话摘要 */
function buildSummary(overrides: Partial<DapSessionSummary> = {}): DapSessionSummary {
  return {
    id: 'sess-1',
    threadId: 'thread-1',
    adapter: 'debugpy',
    program: '/w/main.py',
    state: 'stopped',
    status: 'stopped',
    cwd: '/w',
    launchedAt: '2026-01-01T00:00:00.000Z',
    lastUsedAt: '2026-01-01T00:00:00.000Z',
    capabilities: {},
    breakpointFiles: 0,
    breakpointCount: 0,
    functionBreakpointCount: 0,
    outputBytes: 0,
    outputTruncated: false,
    exitCode: null,
    needsConfigurationDone: false,
    frameId: 7,
    ...overrides,
  };
}

/** 构造 handler 入参（仅 requestBody.body 被消费） */
function buildProps<P>(body: Record<string, unknown>): P {
  return { requestBody: { body } } as unknown as P;
}

describe('dapQuery 路由 handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetActiveSession.mockReturnValue(buildSummary());
    mockListSessions.mockReturnValue([buildSummary()]);
  });

  it('会话列表：返回全部会话与活跃会话', async () => {
    const result = await handleDapSessionList(buildProps<SessionListProps>({}));
    expect(result.ok).toBe(true);
    expect(result.sessions).toHaveLength(1);
    expect(result.active).toMatchObject({ id: 'sess-1' });
  });

  it('栈查询：无会话返回 dap-session-not-found', async () => {
    mockGetActiveSession.mockReturnValue(null);
    const result = await handleDapStack(buildProps<StackProps>({ threadId: 'thread-x' }));
    expect(result).toMatchObject({ ok: false, error: 'dap-session-not-found' });
  });

  it('栈查询：sessionId 与当前会话不一致返回 dap-session-mismatch', async () => {
    const result = await handleDapStack(buildProps<StackProps>({ sessionId: 'other' }));
    expect(result).toMatchObject({ ok: false, error: 'dap-session-mismatch' });
  });

  it('栈查询：成功返回结构化栈帧', async () => {
    mockStackTrace.mockResolvedValue({ stackFrames: [{ id: 7, name: 'main', line: 12 }] });
    const result = await handleDapStack(buildProps<StackProps>({ levels: 5 }));
    expect(result).toMatchObject({
      ok: true,
      stackFrames: [{ id: 7, name: 'main', line: 12 }],
    });
    expect(mockStackTrace).toHaveBeenCalledWith(1, 0, 5, undefined);
  });

  it('作用域：无 frameId 且无停止帧返回 invalid-params', async () => {
    mockGetActiveSession.mockReturnValue(buildSummary({ frameId: undefined }));
    const result = await handleDapScopes(buildProps<ScopesProps>({}));
    expect(result).toMatchObject({ ok: false, error: 'invalid-params' });
  });

  it('作用域：成功返回结构化作用域', async () => {
    mockScopes.mockResolvedValue({ scopes: [{ name: 'Locals', variablesReference: 5 }] });
    const result = await handleDapScopes(buildProps<ScopesProps>({}));
    expect(result).toMatchObject({
      ok: true,
      scopes: [{ name: 'Locals', variablesReference: 5 }],
    });
    expect(mockScopes).toHaveBeenCalledWith(7, undefined);
  });

  it('变量：携带 variablesReference 走平铺路径', async () => {
    mockVariables.mockResolvedValue({ variables: [{ name: 'x', value: '1' }] });
    const result = await handleDapVariables(buildProps<VariablesProps>({ variablesReference: 5 }));
    expect(result).toMatchObject({ ok: true, variables: [{ name: 'x', value: '1' }] });
  });

  it('变量：携带 frameId 走变量树路径', async () => {
    const tree = { scopes: [{ name: 'Locals', variablesReference: 5 }], nodes: [] };
    mockVariableTree.mockResolvedValue(tree);
    const result = await handleDapVariables(buildProps<VariablesProps>({ frameId: 7, maxDepth: 2 }));
    expect(result).toMatchObject({ ok: true, tree });
    expect(mockVariableTree).toHaveBeenCalledWith(7, 2, undefined);
  });

  it('变量：无引用且无停止帧返回 invalid-params', async () => {
    mockGetActiveSession.mockReturnValue(buildSummary({ frameId: undefined }));
    const result = await handleDapVariables(buildProps<VariablesProps>({}));
    expect(result).toMatchObject({ ok: false, error: 'invalid-params' });
  });

  it('适配器清单：可用性标记与安装提示', async () => {
    mockListAvailable.mockReturnValue([
      {
        adapter: { id: 'debugpy', command: 'python', languages: ['python'] },
        commandPath: 'C:/Python/python.exe',
      },
      {
        adapter: { id: 'dlv', command: 'dlv' },
        commandPath: null,
      },
    ]);
    const result = await handleDapAdapters(buildProps<AdaptersProps>({}));
    expect(result.ok).toBe(true);
    expect(result.availableIds).toEqual(['debugpy']);
    expect(result.adapters[0]).toMatchObject({
      id: 'debugpy',
      available: true,
      installHint: expect.stringContaining('可用'),
    });
    expect(result.adapters[1]).toMatchObject({
      id: 'dlv',
      available: false,
      installHint: expect.stringContaining('不可用'),
    });
  });
});
