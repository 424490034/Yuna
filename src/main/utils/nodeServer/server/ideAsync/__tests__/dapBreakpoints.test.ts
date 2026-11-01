/**
 * 调试断点路由 handler 单测（待应用断点 / 工作区越界 / 跨窗口归属）
 *
 * @jest-environment node
 */

// info mock 会话管理器（断点读写与列表查询均注入）
const mockGetActiveSession = jest.fn();
const mockListSourceBreakpoints = jest.fn();
const mockListPendingBreakpoints = jest.fn();
const mockSetBreakpoint = jest.fn();
const mockRemoveBreakpoint = jest.fn();
jest.mock('../../../../aiRuntime/ide/dap/dapSessionManager', () => ({
  dapSessionManager: {
    getActiveSession: (...args: unknown[]) => mockGetActiveSession(...args),
    listSourceBreakpoints: (...args: unknown[]) => mockListSourceBreakpoints(...args),
    listPendingBreakpoints: (...args: unknown[]) => mockListPendingBreakpoints(...args),
    setBreakpoint: (...args: unknown[]) => mockSetBreakpoint(...args),
    removeBreakpoint: (...args: unknown[]) => mockRemoveBreakpoint(...args),
  },
}));

// info mock 工作区根解析（断点面只消费解析结果）
const mockResolveDapWorkspaceRoot = jest.fn();
jest.mock('../dapAction', () => ({
  resolveDapWorkspaceRoot: (...args: unknown[]) => mockResolveDapWorkspaceRoot(...args),
}));

import { handleDapBreakpoints } from '../dapBreakpoints';
import type { DapSessionSummary } from '../../../../aiRuntime/ide/dap/dapSessionManager';

/** handler 入参类型（测试构造用） */
type BreakpointsProps = Parameters<typeof handleDapBreakpoints>[0];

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
    ...overrides,
  };
}

/** 构造 handler 入参（仅 requestBody.body 被消费） */
function buildProps(body: Record<string, unknown>): BreakpointsProps {
  return { requestBody: { body } } as unknown as BreakpointsProps;
}

/** 断点条目 */
const ITEM = { file: '/w/main.py', line: 12, verified: true };

describe('dapBreakpoints 路由 handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockResolveDapWorkspaceRoot.mockReturnValue('/w');
    mockGetActiveSession.mockReturnValue(buildSummary());
    mockListSourceBreakpoints.mockReturnValue([ITEM]);
    mockListPendingBreakpoints.mockReturnValue([{ file: '/w/main.py', line: 12 }]);
    mockSetBreakpoint.mockResolvedValue({ breakpoints: [ITEM] });
    mockRemoveBreakpoint.mockResolvedValue(undefined);
  });

  it('未知 op 返回 invalid-params', async () => {
    const result = await handleDapBreakpoints(buildProps({ op: 'toggle' }));
    expect(result).toMatchObject({ ok: false, error: 'invalid-params' });
  });

  it('无法解析工作区根返回 invalid-params', async () => {
    mockResolveDapWorkspaceRoot.mockReturnValue(null);
    const result = await handleDapBreakpoints(
      buildProps({ op: 'list', threadId: 'thread-1', yunaWinId: 'win-x' }),
    );
    expect(result).toMatchObject({ ok: false, error: 'invalid-params' });
  });

  it('有会话时 list 读取会话断点表', async () => {
    const result = await handleDapBreakpoints(
      buildProps({ op: 'list', threadId: 'thread-1', file: 'main.py', yunaWinId: 'win-1' }),
    );
    expect(result).toMatchObject({ ok: true, breakpoints: [ITEM] });
    expect(result).not.toHaveProperty('pending');
    expect(mockListSourceBreakpoints).toHaveBeenCalledWith(
      'thread-1',
      expect.stringContaining('main.py'),
    );
    expect(mockListPendingBreakpoints).not.toHaveBeenCalled();
  });

  it('无会话时 list 读取待应用断点并标记 pending', async () => {
    mockGetActiveSession.mockReturnValue(null);
    const result = await handleDapBreakpoints(
      buildProps({ op: 'list', threadId: 'thread-1', yunaWinId: 'win-1' }),
    );
    expect(result).toMatchObject({ ok: true, pending: true });
    expect(mockListPendingBreakpoints).toHaveBeenCalledWith('thread-1', undefined);
  });

  it('无会话时 set 写入待应用断点并返回该项', async () => {
    mockGetActiveSession.mockReturnValue(null);
    const result = await handleDapBreakpoints(
      buildProps({
        op: 'set',
        threadId: 'thread-1',
        file: 'main.py',
        line: 12,
        condition: 'x > 1',
        yunaWinId: 'win-1',
      }),
    );
    expect(result).toMatchObject({ ok: true, pending: true });
    expect(mockSetBreakpoint).toHaveBeenCalledWith(
      expect.stringContaining('main.py'),
      12,
      'x > 1',
      undefined,
      'thread-1',
    );
  });

  it('文件越出工作区返回 invalid-params 且不写入', async () => {
    const result = await handleDapBreakpoints(
      buildProps({
        op: 'set',
        threadId: 'thread-1',
        file: '../outside.py',
        line: 3,
        yunaWinId: 'win-1',
      }),
    );
    expect(result).toMatchObject({ ok: false, error: 'invalid-params' });
    expect(mockSetBreakpoint).not.toHaveBeenCalled();
  });

  it('有会话但文件不属于会话工作区（跨窗口）返回 invalid-params', async () => {
    mockGetActiveSession.mockReturnValue(buildSummary({ cwd: '/other' }));
    const result = await handleDapBreakpoints(
      buildProps({
        op: 'set',
        threadId: 'thread-1',
        file: 'main.py',
        line: 3,
        yunaWinId: 'win-1',
      }),
    );
    expect(result).toMatchObject({ ok: false, error: 'invalid-params' });
    expect(mockSetBreakpoint).not.toHaveBeenCalled();
  });

  it('remove 调用管理器移除并返回剩余断点', async () => {
    mockListSourceBreakpoints.mockReturnValue([]);
    const result = await handleDapBreakpoints(
      buildProps({
        op: 'remove',
        threadId: 'thread-1',
        file: 'main.py',
        line: 12,
        yunaWinId: 'win-1',
      }),
    );
    expect(result).toMatchObject({ ok: true, breakpoints: [] });
    expect(mockRemoveBreakpoint).toHaveBeenCalledWith(
      expect.stringContaining('main.py'),
      12,
      'thread-1',
    );
  });

  it('set/remove 缺少 file 返回 invalid-params', async () => {
    const result = await handleDapBreakpoints(
      buildProps({ op: 'set', threadId: 'thread-1', line: 3, yunaWinId: 'win-1' }),
    );
    expect(result).toMatchObject({ ok: false, error: 'invalid-params' });
  });

  it('line 非法返回 invalid-params 且不写入', async () => {
    const result = await handleDapBreakpoints(
      buildProps({ op: 'set', threadId: 'thread-1', file: 'main.py', line: 0, yunaWinId: 'win-1' }),
    );
    expect(result).toMatchObject({ ok: false, error: 'invalid-params' });
    expect(mockSetBreakpoint).not.toHaveBeenCalled();
  });

  it('管理器抛错归一为 dap-breakpoints-failed', async () => {
    mockSetBreakpoint.mockRejectedValue(new Error('适配器拒绝'));
    const result = await handleDapBreakpoints(
      buildProps({
        op: 'set',
        threadId: 'thread-1',
        file: 'main.py',
        line: 3,
        yunaWinId: 'win-1',
      }),
    );
    expect(result).toMatchObject({ ok: false, error: 'dap-breakpoints-failed', message: '适配器拒绝' });
  });
});
