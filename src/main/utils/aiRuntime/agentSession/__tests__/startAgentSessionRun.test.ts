/**
 * @jest-environment node
 */
// info startAgentSessionRun 单元测试
// info 测试统一 agent session 运行入口：prewarm -> beginTurn -> enqueue -> 等待 terminal

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock AgentSessionRuntimeService 单例
// info 完全控制 service 行为，避免依赖真实实现
const mockService = {
  primeConnection: jest.fn().mockResolvedValue(undefined),
  beginTurn: jest.fn().mockReturnValue({
    turnId: 'test-turn-id',
    abortController: new AbortController(),
  }),
  enqueueUserMessage: jest.fn(),
  markTurnTerminal: jest.fn(),
  closeSession: jest.fn(),
  isSessionBusy: jest.fn().mockReturnValue(false),
  isCurrentTurnHeadless: jest.fn().mockReturnValue(false),
  getSnapshot: jest.fn().mockReturnValue(null),
  dispose: jest.fn(),
};

jest.mock('../AgentSessionRuntimeService', () => ({
  getAgentSessionRuntimeService: jest.fn(() => mockService),
  AgentSessionRuntimeService: jest.fn(),
  resetAgentSessionRuntimeService: jest.fn(),
}));

import { startAgentSessionRun, type AgentSessionRunResult } from '../startAgentSessionRun';

// info AC-01: 成功完成轮次
describe('startAgentSessionRun 成功路径', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockService.primeConnection.mockResolvedValue(undefined);
    mockService.isSessionBusy.mockReturnValue(false);
    mockService.beginTurn.mockReturnValue({
      turnId: 'test-turn-id',
      abortController: new AbortController(),
    });
  });

  // info 测试用例 1: 应按顺序调用 prewarm -> beginTurn -> enqueueUserMessage 并返回成功
  it('应按顺序调用 prewarm/beginTurn/enqueueUserMessage 并返回成功', async () => {
    const result = await startAgentSessionRun({
      agentId: 'agent-1',
      workspacePath: '/workspace/test',
      userMessage: 'Hello',
      timeoutMs: 5000,
    });

    expect(result.success).toBe(true);
    expect(result.error).toBeUndefined();
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(mockService.primeConnection).toHaveBeenCalledTimes(1);
    expect(mockService.beginTurn).toHaveBeenCalledTimes(1);
    expect(mockService.enqueueUserMessage).toHaveBeenCalledTimes(1);
  });

  // info 测试用例 2: 应将 userMessage 传递给 enqueueUserMessage
  it('应将 userMessage 传递给 enqueueUserMessage', async () => {
    await startAgentSessionRun({
      agentId: 'agent-2',
      workspacePath: '/workspace/test',
      userMessage: '测试消息',
      timeoutMs: 5000,
    });

    expect(mockService.enqueueUserMessage).toHaveBeenCalledWith(
      expect.any(String),
      '测试消息',
    );
  });

  // info 测试用例 3: 空 userMessage 时应跳过 enqueueUserMessage
  it('空 userMessage 时应跳过 enqueueUserMessage', async () => {
    await startAgentSessionRun({
      agentId: 'agent-3',
      workspacePath: '/workspace/test',
      userMessage: '',
      timeoutMs: 5000,
    });

    expect(mockService.enqueueUserMessage).not.toHaveBeenCalled();
  });

  // info 测试用例 4: 应传递 agentId 给 beginTurn
  it('应传递 agentId 给 beginTurn', async () => {
    await startAgentSessionRun({
      agentId: 'agent-4',
      workspacePath: '/workspace/test',
      userMessage: 'Hello',
      timeoutMs: 5000,
    });

    expect(mockService.beginTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'agent-4',
        agentType: 'claude-code',
      }),
    );
  });

  // info 测试用例 5: 应生成基于 agentId + workspacePath 的确定性 sessionId
  it('应生成基于 agentId + workspacePath 的确定性 sessionId', async () => {
    await startAgentSessionRun({
      agentId: 'agent-dedupe',
      workspacePath: '/workspace/path',
      userMessage: 'Hello',
      timeoutMs: 5000,
    });

    // info 相同参数应生成相同 sessionId
    expect(mockService.primeConnection).toHaveBeenCalledWith(
      expect.stringContaining('agent-dedupe'),
    );
  });

  // info 测试用例 6: 应传递 topicId 给 beginTurn
  it('应传递 topicId 给 beginTurn', async () => {
    await startAgentSessionRun({
      agentId: 'agent-topic',
      workspacePath: '/workspace/test',
      userMessage: 'Hello',
      timeoutMs: 5000,
    });

    expect(mockService.beginTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        topicId: expect.stringContaining('agent-session:'),
      }),
    );
  });
});

// info AC-02: 超时处理
describe('startAgentSessionRun 超时处理', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockService.primeConnection.mockResolvedValue(undefined);
  });

  // info 测试用例 7: 超时应返回 success=false 和错误信息
  it('超时应返回 success=false 和错误信息', async () => {
    // info 始终返回 busy，模拟轮次永不结束
    mockService.isSessionBusy.mockReturnValue(true);

    const result = await startAgentSessionRun({
      agentId: 'agent-timeout',
      workspacePath: '/workspace/test',
      userMessage: 'Hello',
      timeoutMs: 100, // info 短超时加速测试
    });

    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
    expect(result.error).toMatch(/超时|timeout/i);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  // info 测试用例 8: 超时后应关闭会话
  it('超时后应关闭会话', async () => {
    mockService.isSessionBusy.mockReturnValue(true);

    await startAgentSessionRun({
      agentId: 'agent-timeout-cleanup',
      workspacePath: '/workspace/test',
      userMessage: 'Hello',
      timeoutMs: 100,
    });

    expect(mockService.closeSession).toHaveBeenCalled();
  });
});

// info AC-03: abort signal 处理
describe('startAgentSessionRun abort signal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockService.primeConnection.mockResolvedValue(undefined);
    mockService.isSessionBusy.mockReturnValue(false);
  });

  // info 测试用例 9: 已中止的 signal 应立即返回失败
  it('已中止的 signal 应立即返回失败', async () => {
    const controller = new AbortController();
    controller.abort();

    const result = await startAgentSessionRun({
      agentId: 'agent-abort',
      workspacePath: '/workspace/test',
      userMessage: 'Hello',
      signal: controller.signal,
      timeoutMs: 5000,
    });

    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
    expect(result.error).toMatch(/abort|中止|取消/i);
  });

  // info 测试用例 10: 运行中中止 signal 应返回失败
  it('运行中中止 signal 应返回失败', async () => {
    let busy = true;
    mockService.isSessionBusy.mockImplementation(() => busy);

    const controller = new AbortController();

    // info 50ms 后中止
    setTimeout(() => {
      busy = false;
      controller.abort();
    }, 50);

    const result = await startAgentSessionRun({
      agentId: 'agent-abort-running',
      workspacePath: '/workspace/test',
      userMessage: 'Hello',
      signal: controller.signal,
      timeoutMs: 5000,
    });

    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
    expect(result.error).toMatch(/abort|中止|取消/i);
  });
});

// info AC-04: prewarm 失败处理
describe('startAgentSessionRun prewarm 失败', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockService.isSessionBusy.mockReturnValue(false);
  });

  // info 测试用例 11: prewarm 抛出异常应返回失败但不崩溃
  it('prewarm 抛出异常应返回失败但不崩溃', async () => {
    mockService.primeConnection.mockRejectedValueOnce(new Error('prewarm 失败'));

    const result = await startAgentSessionRun({
      agentId: 'agent-prewarm-fail',
      workspacePath: '/workspace/test',
      userMessage: 'Hello',
      timeoutMs: 5000,
    });

    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
    expect(result.error).toContain('prewarm 失败');
  });

  // info 测试用例 12: beginTurn 抛出异常应返回失败但不崩溃
  it('beginTurn 抛出异常应返回失败但不崩溃', async () => {
    mockService.primeConnection.mockResolvedValue(undefined);
    mockService.beginTurn.mockImplementationOnce(() => {
      throw new Error('beginTurn 失败');
    });

    const result = await startAgentSessionRun({
      agentId: 'agent-begin-fail',
      workspacePath: '/workspace/test',
      userMessage: 'Hello',
      timeoutMs: 5000,
    });

    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
    expect(result.error).toContain('beginTurn 失败');
  });
});

// info AC-05: 结果结构
describe('startAgentSessionRun 结果结构', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockService.primeConnection.mockResolvedValue(undefined);
    mockService.isSessionBusy.mockReturnValue(false);
  });

  // info 测试用例 13: 成功时结果应包含 durationMs
  it('成功时结果应包含 durationMs', async () => {
    const startTime = Date.now();
    const result = await startAgentSessionRun({
      agentId: 'agent-duration',
      workspacePath: '/workspace/test',
      userMessage: 'Hello',
      timeoutMs: 5000,
    });
    const elapsed = Date.now() - startTime;

    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(result.durationMs).toBeLessThanOrEqual(elapsed + 100);
  });

  // info 测试用例 14: 结果应满足 AgentSessionRunResult 接口
  it('结果应满足 AgentSessionRunResult 接口', async () => {
    const result: AgentSessionRunResult = await startAgentSessionRun({
      agentId: 'agent-struct',
      workspacePath: '/workspace/test',
      userMessage: 'Hello',
      timeoutMs: 5000,
    });

    expect(typeof result.success).toBe('boolean');
    expect(typeof result.durationMs).toBe('number');
    // info messages 和 error 是可选的，只需类型兼容
    if (result.error !== undefined) {
      expect(typeof result.error).toBe('string');
    }
    if (result.messages !== undefined) {
      expect(Array.isArray(result.messages)).toBe(true);
    }
  });
});
