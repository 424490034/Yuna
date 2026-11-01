/**
 * 调试工具结果结构化信封单测（按 action 断言 text/details 字段）
 *
 * @jest-environment node
 */

// info mock 会话管理器（各 action 仅触达所需方法）
const mockGetActiveSession = jest.fn();
const mockListSessions = jest.fn();
const mockThreads = jest.fn();
const mockStackTrace = jest.fn();
const mockScopes = jest.fn();
const mockVariables = jest.fn();
const mockEvaluate = jest.fn();
const mockGetOutput = jest.fn();
const mockContinue = jest.fn();
const mockLaunch = jest.fn();
const mockSetBreakpoint = jest.fn();
jest.mock('../dapSessionManager', () => ({
  dapSessionManager: {
    getActiveSession: (...args: unknown[]) => mockGetActiveSession(...args),
    listSessions: (...args: unknown[]) => mockListSessions(...args),
    threads: (...args: unknown[]) => mockThreads(...args),
    stackTrace: (...args: unknown[]) => mockStackTrace(...args),
    scopes: (...args: unknown[]) => mockScopes(...args),
    variables: (...args: unknown[]) => mockVariables(...args),
    evaluate: (...args: unknown[]) => mockEvaluate(...args),
    getOutput: (...args: unknown[]) => mockGetOutput(...args),
    continue: (...args: unknown[]) => mockContinue(...args),
    launch: (...args: unknown[]) => mockLaunch(...args),
    setBreakpoint: (...args: unknown[]) => mockSetBreakpoint(...args),
  },
}));

import { runDapToolAction } from '../dapToolSession';
import { buildDapToolResult } from '../dapToolDetails';
import type { DapSessionSummary } from '../dapSessionManager';

/** 解析信封（text + details） */
function parseEnvelope(result: string): { text: string; details: Record<string, unknown> } {
  const parsed: unknown = JSON.parse(result);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('结果不是对象');
  }
  const record = parsed as { text?: unknown; details?: unknown };
  if (typeof record.text !== 'string' || typeof record.details !== 'object' || record.details === null) {
    throw new Error('结果缺少 text/details');
  }
  return { text: record.text, details: record.details as Record<string, unknown> };
}

/** 构造会话摘要（信封快照字段来源） */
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
    breakpointFiles: 1,
    breakpointCount: 2,
    functionBreakpointCount: 0,
    outputBytes: 0,
    outputTruncated: false,
    exitCode: null,
    needsConfigurationDone: false,
    stopReason: 'breakpoint',
    ...overrides,
  };
}

/** 基础入参（workspaceRoot 仅 launch/attach 路径使用） */
function baseInput(action: string): { threadId: string; workspaceRoot: string; action: string } {
  return { threadId: 'thread-1', workspaceRoot: '/w', action };
}

describe('dapToolSession 结构化信封', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetActiveSession.mockReturnValue(buildSummary());
  });

  it('sessions：details 携带会话列表与快照', async () => {
    const summary = buildSummary();
    mockListSessions.mockReturnValue([summary]);
    const { text, details } = parseEnvelope(
      await runDapToolAction({ ...baseInput('sessions') }),
    );
    expect(details.action).toBe('sessions');
    expect(details.success).toBe(true);
    expect(details.sessions).toEqual([summary]);
    expect(details.snapshot).toMatchObject({ id: 'sess-1', adapter: 'debugpy', status: 'stopped' });
    expect(text).toContain('sess-1');
  });

  it('threads：details.threads 为线程数组', async () => {
    mockThreads.mockResolvedValue({ threads: [{ id: 1, name: 'main' }] });
    const { details } = parseEnvelope(await runDapToolAction({ ...baseInput('threads') }));
    expect(details.threads).toEqual([{ id: 1, name: 'main' }]);
  });

  it('stack_trace：details.stackFrames 为栈帧数组', async () => {
    mockStackTrace.mockResolvedValue({
      stackFrames: [{ id: 7, name: 'main', line: 12, column: 3 }],
    });
    const { details } = parseEnvelope(await runDapToolAction({ ...baseInput('stack_trace') }));
    expect(details.stackFrames).toEqual([{ id: 7, name: 'main', line: 12, column: 3 }]);
    expect(details.snapshot).toMatchObject({ stopReason: 'breakpoint' });
  });

  it('scopes：details.scopes 为作用域数组', async () => {
    mockGetActiveSession.mockReturnValue(buildSummary({ frameId: 7 }));
    mockScopes.mockResolvedValue({ scopes: [{ name: 'Locals', variablesReference: 5 }] });
    const { details } = parseEnvelope(await runDapToolAction({ ...baseInput('scopes') }));
    expect(details.scopes).toEqual([{ name: 'Locals', variablesReference: 5 }]);
    expect(mockScopes).toHaveBeenCalledWith(7, 'thread-1');
  });

  it('variables：details.variables 为变量数组', async () => {
    mockVariables.mockResolvedValue({ variables: [{ name: 'x', value: '1' }] });
    const { details } = parseEnvelope(
      await runDapToolAction({ ...baseInput('variables'), variableRef: 5 }),
    );
    expect(details.variables).toEqual([{ name: 'x', value: '1' }]);
  });

  it('evaluate：details.evaluation 携带表达式与结果', async () => {
    mockEvaluate.mockResolvedValue({ result: '42', type: 'int' });
    const { details } = parseEnvelope(
      await runDapToolAction({ ...baseInput('evaluate'), expression: '1+1' }),
    );
    expect(details.evaluation).toMatchObject({ expression: '1+1', result: '42', type: 'int' });
  });

  it('continue：details 携带 state 与 timedOut', async () => {
    mockContinue.mockResolvedValue({ state: 'stopped', timedOut: false, stopReason: 'breakpoint' });
    const { text, details } = parseEnvelope(await runDapToolAction({ ...baseInput('continue') }));
    expect(details.state).toBe('stopped');
    expect(details.timedOut).toBe(false);
    expect(text).toContain('stopped');
  });

  it('output：text 为原始输出，details.output 同步承载', async () => {
    mockGetOutput.mockReturnValue({ text: 'hello log', truncated: false });
    const { text, details } = parseEnvelope(await runDapToolAction({ ...baseInput('output') }));
    expect(text).toBe('hello log');
    expect(details.output).toBe('hello log');
  });

  it('launch：details.snapshot 为启动后会话摘要', async () => {
    const summary = buildSummary({ state: 'running', status: 'running' });
    mockLaunch.mockResolvedValue(summary);
    const { details } = parseEnvelope(
      await runDapToolAction({
        ...baseInput('launch'),
        program: 'main.py',
        processApproved: true,
      }),
    );
    expect(details.snapshot).toMatchObject({ id: 'sess-1', status: 'running' });
  });

  it('set_breakpoint：details.breakpoints 补齐 file/line', async () => {
    mockSetBreakpoint.mockResolvedValue({ breakpoints: [{ verified: true }] });
    const { details } = parseEnvelope(
      await runDapToolAction({ ...baseInput('set_breakpoint'), file: 'main.py', line: 12 }),
    );
    expect(details.breakpoints).toEqual([{ verified: true, file: 'main.py', line: 12 }]);
  });

  it('参数校验失败：success=false 且 text 保留错误说明', async () => {
    const { text, details } = parseEnvelope(
      await runDapToolAction({ ...baseInput('variables') }),
    );
    expect(details.action).toBe('variables');
    expect(details.success).toBe(false);
    expect(text).toContain('error: variables');
  });

  it('信封超限时保留 action/success/snapshot 并打截断标记', () => {
    const huge = 'x'.repeat(20_000);
    const envelope = buildDapToolResult('table-text', {
      action: 'variables',
      success: true,
      snapshot: { id: 'sess-1', adapter: 'debugpy' },
      variables: [{ name: 'big', value: huge }],
    });
    const { details } = parseEnvelope(envelope);
    expect(details.action).toBe('variables');
    expect(details.success).toBe(true);
    expect(details.snapshot).toEqual({ id: 'sess-1', adapter: 'debugpy' });
    expect(details.truncated).toBe(true);
    expect(details.variables).toBeUndefined();
  });
});
