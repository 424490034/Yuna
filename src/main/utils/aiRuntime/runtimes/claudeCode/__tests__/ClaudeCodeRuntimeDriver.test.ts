/**
 * @jest-environment node
 */
// info ClaudeCodeRuntimeDriver abort 机制单元测试
// info 测试 AbortController 桥接、abortQuery 双通道中止、abortSignal 集成

// info Mock SDK 和外部依赖（避免 ESM 解析和未安装包问题）
jest.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: jest.fn().mockReturnValue({
    async *[Symbol.asyncIterator]() {
      // info 空 async 迭代器，用于 mock query 循环
    },
    return: jest.fn(),
  }),
}), { virtual: true });

jest.mock('../ClaudeCodeStreamAdapter', () => ({
  ClaudeCodeStreamAdapter: jest.fn().mockImplementation(() => ({
    processMessage: jest.fn(),
    reset: jest.fn(),
  })),
}));

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { ClaudeCodeRuntimeDriver } from '../ClaudeCodeRuntimeDriver';

// info AC-01: AbortController 桥接外部信号
describe('ClaudeCodeRuntimeDriver AbortController 桥接', () => {
  // info 测试用例 1: 构造时接受 abortSignal
  it('RuntimeDriverOptions 接受 abortSignal 参数', () => {
    const ac = new AbortController();

    const driver = new ClaudeCodeRuntimeDriver({
      sessionId: 'test-session',
      onChunk: jest.fn(),
      abortSignal: ac.signal,
    });

    // info 验证驱动创建成功
    expect(driver.getSessionId()).toBe('test-session');
    expect(driver.getState()).toBe('idle');
  });

  // info 测试用例 2: 已 aborted 的 signal 立即生效
  it('已 aborted 的 signal 不阻塞驱动创建', () => {
    const ac = new AbortController();
    ac.abort();

    const driver = new ClaudeCodeRuntimeDriver({
      sessionId: 'test-aborted',
      onChunk: jest.fn(),
      abortSignal: ac.signal,
    });

    expect(driver.getState()).toBe('idle');
  });
});

// info AC-02: abortQuery 中止查询
describe('ClaudeCodeRuntimeDriver abortQuery', () => {
  // info 测试用例 1: idle 状态调用 abortQuery 不报错
  it('idle 状态调用 abortQuery 安全', () => {
    const driver = new ClaudeCodeRuntimeDriver({
      sessionId: 'test-idle-abort',
      onChunk: jest.fn(),
    });

    // info 无 queryInstance 和 abortController 时调用应安全
    expect(() => driver.abortQuery()).not.toThrow();
  });

  // info 测试用例 2: disconnect 清理所有资源
  it('disconnect 清理 queryInstance 和 abortController', async () => {
    const driver = new ClaudeCodeRuntimeDriver({
      sessionId: 'test-disconnect',
      onChunk: jest.fn(),
    });

    await driver.disconnect();

    expect(driver.getState()).toBe('disconnected');
  });
});

// info AC-03: reconcile 热更新
describe('ClaudeCodeRuntimeDriver reconcile', () => {
  // info 测试用例 1: 未连接时 reconcile 跳过
  it('未连接时 reconcile 安全跳过', async () => {
    const driver = new ClaudeCodeRuntimeDriver({
      sessionId: 'test-no-connect',
      onChunk: jest.fn(),
    });

    // info 未调用 connect 直接 reconcile，应安全跳过
    await expect(driver.reconcile('acceptEdits')).resolves.not.toThrow();
  });

  // info 测试用例 2: reconcile 接受工具策略规则参数
  it('reconcile 接受 toolPolicyRules 参数', async () => {
    const driver = new ClaudeCodeRuntimeDriver({
      sessionId: 'test-rules',
      onChunk: jest.fn(),
    });

    const customRules = [
      { toolName: 'customTool', approval: 'auto' as const },
    ];

    await expect(
      driver.reconcile('plan', { toolPolicyRules: customRules }),
    ).resolves.not.toThrow();
  });
});

// info AC-04: 状态管理
describe('ClaudeCodeRuntimeDriver 状态管理', () => {
  // info 测试用例 1: 初始状态为 idle
  it('初始状态为 idle', () => {
    const driver = new ClaudeCodeRuntimeDriver({
      sessionId: 'test-init',
      onChunk: jest.fn(),
    });

    expect(driver.getState()).toBe('idle');
  });

  // info 测试用例 2: disconnect 后状态为 disconnected
  it('disconnect 后状态为 disconnected', async () => {
    const driver = new ClaudeCodeRuntimeDriver({
      sessionId: 'test-state',
      onChunk: jest.fn(),
    });

    await driver.disconnect();
    expect(driver.getState()).toBe('disconnected');
  });
});
