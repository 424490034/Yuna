/**
 * 调试执行路由 handler 单测（动作白名单 / 会话校验 / 服务端审批 / 结果信封）
 *
 * @jest-environment node
 */

// info mock 会话管理器（仅触达公开方法）
const mockGetActiveSession = jest.fn();
jest.mock('../../../../aiRuntime/ide/dap/dapSessionManager', () => ({
  dapSessionManager: {
    getActiveSession: (...args: unknown[]) => mockGetActiveSession(...args),
  },
}));

// info mock 调试工具执行器与档位判定
const READONLY = new Set(['output', 'threads', 'stack_trace', 'scopes', 'variables']);
const mockRunDapToolAction = jest.fn();
jest.mock('../../../../aiRuntime/ide/dap/dapToolSession', () => ({
  resolveDebugDeviceApprovalTier: (args: { action?: unknown }) =>
    typeof args.action === 'string' && READONLY.has(args.action) ? 'read' : 'exec',
  runDapToolAction: (...args: unknown[]) => mockRunDapToolAction(...args),
}));

// info mock 审批门三件套（规则判定 / 事件推送 / 设置快照）
const mockResolveToolGateDecision = jest.fn();
const mockPushIdeChatEvent = jest.fn();
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  pushIdeChatEvent: (...args: unknown[]) => mockPushIdeChatEvent(...args),
  readIdeInteractionSettings: () => ({
    confirmWrites: false,
    mistakeLimitEnabled: true,
    mistakeThreshold: 5,
    shellPermissionMode: 'always',
    skipSafeShellCommandsConfirm: true,
    shouldAvoidPermissionPrompts: false,
    toolPermissionRules: [],
    restrictedFolders: [],
  }),
  resolveToolGateDecision: (...args: unknown[]) => mockResolveToolGateDecision(...args),
}));

// info mock 审批卡等待（拒绝/超时由返回 false 模拟）
const mockWaitToolApproval = jest.fn();
jest.mock('../../../../aiRuntime/ide/chat/agentInteractionCore', () => ({
  waitToolApproval: (...args: unknown[]) => mockWaitToolApproval(...args),
}));

// info mock 窗口根与全局工作区根
const mockReadIdeRootForWindow = jest.fn();
jest.mock('../workspaceWindowRoots', () => ({
  readIdeRootForWindow: (...args: unknown[]) => mockReadIdeRootForWindow(...args),
}));
const mockReadIdeWorkspaceRoot = jest.fn();
jest.mock('../workspaceSnapshot', () => ({
  readIdeWorkspaceRoot: (...args: unknown[]) => mockReadIdeWorkspaceRoot(...args),
}));

import { handleDapAction } from '../dapAction';
import type { DapSessionSummary } from '../../../../aiRuntime/ide/dap/dapSessionManager';

/** 各 handler 入参类型（测试构造用） */
type ActionProps = Parameters<typeof handleDapAction>[0];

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
function buildProps(body: Record<string, unknown>): ActionProps {
  return { requestBody: { body } } as unknown as ActionProps;
}

/** 成功信封文本 */
const SUCCESS_ENVELOPE = JSON.stringify({
  text: 'ok-text',
  details: { action: 'threads', success: true },
});

describe('dapAction 路由 handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetActiveSession.mockReturnValue(buildSummary());
    mockReadIdeRootForWindow.mockReturnValue('/w');
    mockReadIdeWorkspaceRoot.mockReturnValue('/w');
    mockResolveToolGateDecision.mockReturnValue({ action: 'pass' });
    mockWaitToolApproval.mockResolvedValue(true);
    mockRunDapToolAction.mockResolvedValue(SUCCESS_ENVELOPE);
  });

  it('未知动作返回 invalid-params 且不执行', async () => {
    const result = await handleDapAction(buildProps({ action: 'rm_rf', yunaWinId: 'win-1' }));
    expect(result).toMatchObject({ ok: false, error: 'invalid-params' });
    expect(mockRunDapToolAction).not.toHaveBeenCalled();
  });

  it('只读动作免审批并解析 text/details 信封', async () => {
    const result = await handleDapAction(
      buildProps({ action: 'threads', threadId: 'thread-1', yunaWinId: 'win-1' }),
    );
    expect(result).toMatchObject({
      ok: true,
      result: { text: 'ok-text', details: { action: 'threads', success: true } },
    });
    expect(mockWaitToolApproval).not.toHaveBeenCalled();
    expect(mockRunDapToolAction).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: 'thread-1',
        workspaceRoot: '/w',
        action: 'threads',
        processApproved: true,
      }),
    );
  });

  it('执行类动作经规则放行后执行', async () => {
    const result = await handleDapAction(
      buildProps({ action: 'continue', threadId: 'thread-1', yunaWinId: 'win-1' }),
    );
    expect(result.ok).toBe(true);
    expect(mockWaitToolApproval).not.toHaveBeenCalled();
    expect(mockRunDapToolAction).toHaveBeenCalledTimes(1);
  });

  it('执行类动作等待审批：放行后执行并推送审批卡载荷', async () => {
    mockResolveToolGateDecision.mockReturnValue({ action: 'ask', reason: '需要确认' });
    const pending = handleDapAction(
      buildProps({ action: 'launch', threadId: 'thread-1', yunaWinId: 'win-1' }),
    );
    // info 取出等待器 emit 并模拟审批卡下发
    await Promise.resolve();
    const waitArgs = mockWaitToolApproval.mock.calls[0][0] as {
      emit: (req: Record<string, unknown>) => void;
    };
    waitArgs.emit({ approvalId: 'a1', toolName: 'debug', command: 'debug launch' });
    const result = await pending;
    expect(result.ok).toBe(true);
    expect(mockPushIdeChatEvent).toHaveBeenCalledWith(
      'win-1',
      expect.objectContaining({
        type: 'tool_approval_request',
        threadId: 'thread-1',
        toolName: 'debug',
        command: 'debug launch',
        approvalId: 'a1',
      }),
    );
  });

  it('用户拒绝审批返回 dap-approval-denied 且不执行', async () => {
    mockResolveToolGateDecision.mockReturnValue({ action: 'ask', reason: '需要确认' });
    mockWaitToolApproval.mockResolvedValue(false);
    const result = await handleDapAction(
      buildProps({ action: 'launch', threadId: 'thread-1', yunaWinId: 'win-1' }),
    );
    expect(result).toMatchObject({ ok: false, error: 'dap-approval-denied' });
    expect(mockRunDapToolAction).not.toHaveBeenCalled();
  });

  it('规则拒绝直接返回 dap-approval-denied', async () => {
    mockResolveToolGateDecision.mockReturnValue({ action: 'reject', reason: '禁止' });
    const result = await handleDapAction(
      buildProps({ action: 'terminate', threadId: 'thread-1', yunaWinId: 'win-1' }),
    );
    expect(result).toMatchObject({ ok: false, error: 'dap-approval-denied' });
    expect(mockWaitToolApproval).not.toHaveBeenCalled();
    expect(mockRunDapToolAction).not.toHaveBeenCalled();
  });

  it('执行类动作缺少 yunaWinId 时无审批通道，fail-closed', async () => {
    const result = await handleDapAction(
      buildProps({ action: 'launch', threadId: 'thread-1' }),
    );
    expect(result).toMatchObject({ ok: false, error: 'dap-approval-denied' });
    expect(mockRunDapToolAction).not.toHaveBeenCalled();
  });

  it('非 launch/attach 动作无会话返回 dap-session-not-found', async () => {
    mockGetActiveSession.mockReturnValue(null);
    const result = await handleDapAction(
      buildProps({ action: 'continue', threadId: 'thread-x', yunaWinId: 'win-1' }),
    );
    expect(result).toMatchObject({ ok: false, error: 'dap-session-not-found' });
  });

  it('sessionId 交叉校验不一致返回 dap-session-mismatch', async () => {
    const result = await handleDapAction(
      buildProps({ action: 'continue', sessionId: 'other', yunaWinId: 'win-1' }),
    );
    expect(result).toMatchObject({ ok: false, error: 'dap-session-mismatch' });
  });

  it('工作区根无法解析返回 invalid-params', async () => {
    mockReadIdeRootForWindow.mockReturnValue(null);
    const result = await handleDapAction(
      buildProps({ action: 'threads', yunaWinId: 'win-x' }),
    );
    expect(result).toMatchObject({ ok: false, error: 'invalid-params' });
  });

  it('工具错误信封归一为 dap-action-failed', async () => {
    mockRunDapToolAction.mockResolvedValue(
      JSON.stringify({ text: 'error: boom', details: { action: 'threads', success: false } }),
    );
    const result = await handleDapAction(
      buildProps({ action: 'threads', threadId: 'thread-1', yunaWinId: 'win-1' }),
    );
    expect(result).toMatchObject({ ok: false, error: 'dap-action-failed', message: 'error: boom' });
  });

  it('参数白名单透传并忽略客户端 processApproved/workspaceRoot', async () => {
    await handleDapAction(
      buildProps({
        action: 'threads',
        threadId: 'thread-1',
        yunaWinId: 'win-1',
        params: {
          line: 12,
          hit_condition: '> 3',
          processApproved: false,
          workspaceRoot: '/evil',
        },
      }),
    );
    const input = mockRunDapToolAction.mock.calls[0][0] as Record<string, unknown>;
    expect(input).toMatchObject({
      line: 12,
      hitCondition: '> 3',
      processApproved: true,
      workspaceRoot: '/w',
    });
    expect(input.workspaceRoot).not.toBe('/evil');
  });

  it('反向请求审批注入：waitToolApproval 以 action+summary 作为命令', async () => {
    mockResolveToolGateDecision.mockReturnValue({ action: 'ask' });
    await handleDapAction(
      buildProps({ action: 'launch', threadId: 'thread-1', yunaWinId: 'win-1' }),
    );
    const input = mockRunDapToolAction.mock.calls[0][0] as {
      approveReverseRequest: (req: { action: string; summary: string }) => Promise<boolean>;
    };
    const approved = await input.approveReverseRequest({
      action: 'runInTerminal',
      summary: 'python main.py',
    });
    expect(approved).toBe(true);
    expect(mockWaitToolApproval).toHaveBeenLastCalledWith(
      expect.objectContaining({ command: 'runInTerminal python main.py', toolName: 'debug' }),
    );
  });
});
