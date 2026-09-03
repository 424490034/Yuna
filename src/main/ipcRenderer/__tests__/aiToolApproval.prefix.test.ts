/**
 * @jest-environment node
 */
// info aiToolApproval 前缀兼容测试（edge → 统一流迁移）
// info 覆盖：waiter 唤醒 topicId 三体系匹配（精确 / edge:<id> / agent-session:<id>）与全 miss 回落

// info mock electron（ipcMain.handle 捕获 handler）
const handleHandlers = new Map<string, unknown>();

jest.mock('electron', () => ({
  ipcMain: {
    // info eventNames 返回已注册通道（幂等注册检查用）
    eventNames: jest.fn(() => []),
    // info 捕获 handler 供测试直调
    handle: jest.fn((channel: string, handler: unknown) => {
      handleHandlers.set(channel, handler);
    }),
  },
}));

// info mock logger
jest.mock('../../utils/logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock approvalWaiter（notifyApprovalComplete 可控行为）
const mockNotify = jest.fn();

jest.mock('../../utils/aiRuntime/core/tools/approvalWaiter', () => ({
  notifyApprovalComplete: (...args: unknown[]) => mockNotify(...(args as [])),
}));

import {
  registerAIToolApprovalHandler,
  setApprovalRegistry,
  AI_TOOL_APPROVAL_RESPOND,
} from '../aiToolApproval';

// info 捕获并调用 handler
function invokeHandler(payload: unknown): Promise<{ ok: boolean }> {
  const handler = handleHandlers.get(AI_TOOL_APPROVAL_RESPOND) as (
    event: unknown,
    payload: unknown,
  ) => Promise<{ ok: boolean }>;
  return handler(null, payload);
}

describe('aiToolApproval waiter topicId 前缀兼容', () => {
  beforeEach(() => {
    handleHandlers.clear();
    mockNotify.mockReset();
    // info 注入空 registry（路径 1 默认 miss，便于断言回落）
    setApprovalRegistry({
      dispatch: jest.fn(() => false),
    });
    registerAIToolApprovalHandler();
  });

  // 测试用例: 精确匹配命中 → 仅调一次精确、短路返回
  it('精确匹配命中时短路返回', async () => {
    mockNotify.mockImplementation(
      (topicId: unknown) => topicId === 'edge:c1' || topicId === 'c1',
    );

    const result = await invokeHandler({
      approvalId: 'ap-1',
      approved: true,
      topicId: 'c1',
    });

    expect(result).toEqual({ ok: true });
    // info 精确 'c1' 命中即短路，不再尝试变体
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({ approved: true }),
    );
  });

  // 测试用例: 前缀回退 — 渲染端裸 chatId 'c1'，waiter key 为 'edge:c1'（统一流 Edge waiter）
  it('精确 miss 后回退 edge: 前缀变体命中', async () => {
    mockNotify.mockImplementation((topicId: unknown) => topicId === 'edge:c1');

    const result = await invokeHandler({
      approvalId: 'ap-2',
      approved: true,
      topicId: 'c1',
    });

    expect(result).toEqual({ ok: true });
    // info 尝试顺序：c1 → edge:c1（命中即停，不再试 agent-session:）
    expect(mockNotify.mock.calls.map((call) => call[0])).toEqual([
      'c1',
      'edge:c1',
    ]);
  });

  // 测试用例: agent-session: 前缀变体（预留对称）
  it('回退 agent-session: 前缀变体命中', async () => {
    mockNotify.mockImplementation(
      (topicId: unknown) => topicId === 'agent-session:s1',
    );

    const result = await invokeHandler({
      approvalId: 'ap-3',
      approved: false,
      topicId: 's1',
    });

    expect(result).toEqual({ ok: true });
    expect(mockNotify.mock.calls.map((call) => call[0])).toEqual([
      's1',
      'edge:s1',
      'agent-session:s1',
    ]);
  });

  // 测试用例: 全 miss 回落路径 1（approvalRegistry.dispatch，agent-session 语义保持）
  it('waiter 全 miss 时回落 approvalRegistry.dispatch', async () => {
    const dispatchSpy = jest.fn(() => true);
    setApprovalRegistry({ dispatch: dispatchSpy });
    mockNotify.mockReturnValue(false);

    const result = await invokeHandler({
      approvalId: 'ap-4',
      approved: true,
      topicId: 'session-x',
    });

    expect(result).toEqual({ ok: true });
    // info waiter 三试皆 miss
    expect(mockNotify).toHaveBeenCalledTimes(3);
    // info 路径 1 按 approvalId dispatch（agent-session 审批语义保持）
    expect(dispatchSpy).toHaveBeenCalledWith(
      'ap-4',
      expect.objectContaining({ approved: true }),
    );
  });
});
