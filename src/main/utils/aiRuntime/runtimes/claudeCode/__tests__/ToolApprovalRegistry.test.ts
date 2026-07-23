/**
 * @jest-environment node
 */
// info ToolApprovalRegistry 单元测试
// info 测试 register/dispatch/abort/clear 生命周期

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 直接导入类定义（而非单例），便于隔离测试
import { toolApprovalRegistry } from '../ToolApprovalRegistry';

// info AC-01: register + dispatch 基本流程
describe('ToolApprovalRegistry register/dispatch', () => {
  // info 测试用例 1: register 后 dispatch approve 解析 Promise
  it('register 后 dispatch(approved=true) resolve allow', async () => {
    const registry = new (toolApprovalRegistry.constructor as new () => typeof toolApprovalRegistry)();

    const promise = new Promise((resolve) => {
      registry.register({
        approvalId: 'test-1',
        sessionId: 'session-1',
        toolCallId: 'call-1',
        toolName: 'Write',
        originalInput: { file_path: '/test' },
        resolve,
      });
    });

    const dispatched = registry.dispatch('test-1', { approved: true });
    expect(dispatched).toBe(true);

    const result = await promise;
    expect(result).toEqual({
      behavior: 'allow',
      updatedInput: { file_path: '/test' },
    });
  });

  // info 测试用例 2: dispatch deny 带 reason
  it('dispatch(approved=false) resolve deny with reason', async () => {
    const registry = new (toolApprovalRegistry.constructor as new () => typeof toolApprovalRegistry)();

    const promise = new Promise((resolve) => {
      registry.register({
        approvalId: 'test-2',
        sessionId: 'session-1',
        toolCallId: 'call-2',
        toolName: 'Bash',
        originalInput: {},
        resolve,
      });
    });

    registry.dispatch('test-2', { approved: false, reason: '用户拒绝' });

    const result = await promise;
    expect(result).toEqual({
      behavior: 'deny',
      message: '用户拒绝',
    });
  });

  // info 测试用例 3: dispatch 未知 ID 返回 false
  it('dispatch 未知 ID 返回 false', () => {
    const registry = new (toolApprovalRegistry.constructor as new () => typeof toolApprovalRegistry)();

    const result = registry.dispatch('unknown-id', { approved: true });
    expect(result).toBe(false);
  });

  // info 测试用例 4: 重复注册同 ID 被拒绝
  it('重复注册同 ID 返回 deny', async () => {
    const registry = new (toolApprovalRegistry.constructor as new () => typeof toolApprovalRegistry)();

    const resolve1 = jest.fn();
    const resolve2 = jest.fn();

    registry.register({
      approvalId: 'dup-1',
      sessionId: 's1',
      toolCallId: 'c1',
      toolName: 'Read',
      originalInput: {},
      resolve: resolve1,
    });

    registry.register({
      approvalId: 'dup-1',
      sessionId: 's1',
      toolCallId: 'c1',
      toolName: 'Read',
      originalInput: {},
      resolve: resolve2,
    });

    // info 第二次注册应立即 resolve deny
    expect(resolve2).toHaveBeenCalledWith({
      behavior: 'deny',
      message: 'Duplicate approval registration',
    });
    // info 第一次注册未被解析
    expect(resolve1).not.toHaveBeenCalled();
  });
});

// info AC-02: abort 会话级中止
describe('ToolApprovalRegistry abort', () => {
  // info 测试用例 1: abort 按 sessionId 批量 deny
  it('abort 按 sessionId 批量中止', async () => {
    const registry = new (toolApprovalRegistry.constructor as new () => typeof toolApprovalRegistry)();

    const promises: Promise<unknown>[] = [];
    for (let i = 0; i < 3; i++) {
      promises.push(
        new Promise((resolve) => {
          registry.register({
            approvalId: `abort-${i}`,
            sessionId: 'session-abort',
            toolCallId: `call-${i}`,
            toolName: 'Write',
            originalInput: {},
            resolve,
          });
        }),
      );
    }

    // info 注册一个不同 session 的审批（不应被中止）
    const _otherPromise = new Promise((resolve) => {
      registry.register({
        approvalId: 'other-1',
        sessionId: 'session-other',
        toolCallId: 'call-other',
        toolName: 'Read',
        originalInput: {},
        resolve,
      });
    });

    const abortedCount = registry.abort('session-abort', 'test-abort');
    expect(abortedCount).toBe(3);

    // info 验证所有同 session 的审批被 deny
    const results = await Promise.all(promises);
    for (const result of results) {
      expect(result).toEqual({
        behavior: 'deny',
        message: 'test-abort',
      });
    }

    // info 不同 session 的审批应仍然 pending
    expect(registry.size()).toBe(1);
  });
});

// info AC-03: clear 全量清理
describe('ToolApprovalRegistry clear', () => {
  // info 测试用例 1: clear 清空所有 pending
  it('clear 清空所有 pending 审批', async () => {
    const registry = new (toolApprovalRegistry.constructor as new () => typeof toolApprovalRegistry)();

    const promises: Promise<unknown>[] = [];
    for (let i = 0; i < 5; i++) {
      promises.push(
        new Promise((resolve) => {
          registry.register({
            approvalId: `clear-${i}`,
            sessionId: `session-${i}`,
            toolCallId: `call-${i}`,
            toolName: 'Write',
            originalInput: {},
            resolve,
          });
        }),
      );
    }

    const clearedCount = registry.clear('shutdown');
    expect(clearedCount).toBe(5);
    expect(registry.size()).toBe(0);

    const results = await Promise.all(promises);
    for (const result of results) {
      expect(result).toEqual({
        behavior: 'deny',
        message: 'shutdown',
      });
    }
  });

  // info 测试用例 2: 空注册表 clear 返回 0
  it('空注册表 clear 返回 0', () => {
    const registry = new (toolApprovalRegistry.constructor as new () => typeof toolApprovalRegistry)();

    const result = registry.clear();
    expect(result).toBe(0);
  });
});

// info AC-04: AbortSignal 集成
describe('ToolApprovalRegistry AbortSignal 集成', () => {
  // info 测试用例 1: signal 已 aborted 时注册立即 deny
  it('signal 已 aborted 时注册立即 deny', async () => {
    const registry = new (toolApprovalRegistry.constructor as new () => typeof toolApprovalRegistry)();
    const abortController = new AbortController();
    abortController.abort();

    const promise = new Promise((resolve) => {
      registry.register({
        approvalId: 'pre-aborted',
        sessionId: 's1',
        toolCallId: 'c1',
        toolName: 'Write',
        originalInput: {},
        resolve,
        signal: abortController.signal,
      });
    });

    const result = await promise;
    expect(result).toEqual({
      behavior: 'deny',
      message: 'Tool request was cancelled before approval',
    });
  });

  // info 测试用例 2: signal 运行时 abort 触发 deny
  it('signal 运行时 abort 触发 deny', async () => {
    const registry = new (toolApprovalRegistry.constructor as new () => typeof toolApprovalRegistry)();
    const abortController = new AbortController();

    const promise = new Promise((resolve) => {
      registry.register({
        approvalId: 'runtime-abort',
        sessionId: 's1',
        toolCallId: 'c1',
        toolName: 'Write',
        originalInput: {},
        resolve,
        signal: abortController.signal,
      });
    });

    // info 运行时触发 abort
    abortController.abort();

    const result = await promise;
    expect(result).toEqual({
      behavior: 'deny',
      message: 'aborted',
    });

    // info abort 后注册表应清空
    expect(registry.size()).toBe(0);
  });
});
