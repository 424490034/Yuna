// info 内置 MCP 按需连接协调器测试
// info 覆盖：idle→connecting→ready、并发首用单飞、失败退避与强制重试、状态重置

import {
  createBuiltinLazyCoordinator,
  type BuiltinLazyConnectOutcome,
} from '../mcpBuiltinLazyCore';

// info 构造可控连接结果
function outcome(ok: boolean, error?: string): BuiltinLazyConnectOutcome {
  return ok ? { ok: true, toolCount: 2 } : { ok: false, error: error ?? '连接失败' };
}

describe('BuiltinLazyCoordinator', () => {
  it('首次使用时从 idle 迁移到 connecting 再到 ready', async () => {
    const connect = jest.fn<Promise<BuiltinLazyConnectOutcome>, [string]>(
      () => Promise.resolve(outcome(true)),
    );
    const coordinator = createBuiltinLazyCoordinator({ connect });

    expect(coordinator.getState('builtin.a').state).toBe('idle');

    const pending = coordinator.ensure('builtin.a');
    expect(coordinator.getState('builtin.a').state).toBe('connecting');

    const result = await pending;
    expect(result.state).toBe('ready');
    expect(result.toolCount).toBe(2);
    expect(coordinator.getState('builtin.a').state).toBe('ready');
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('并发首用只发起一次连接', async () => {
    const deferred: { resolve?: (value: BuiltinLazyConnectOutcome) => void } = {};
    const connect = jest.fn<Promise<BuiltinLazyConnectOutcome>, [string]>(
      () =>
        new Promise<BuiltinLazyConnectOutcome>((resolve) => {
          deferred.resolve = resolve;
        }),
    );
    const coordinator = createBuiltinLazyCoordinator({ connect });

    const first = coordinator.ensure('builtin.a');
    const second = coordinator.ensure('builtin.a');
    expect(connect).toHaveBeenCalledTimes(1);

    deferred.resolve?.(outcome(true));
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult.state).toBe('ready');
    expect(secondResult.state).toBe('ready');
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('连接失败记录 failed 并在退避期内跳过自动重试', async () => {
    let now = 1_000;
    const connect = jest.fn<Promise<BuiltinLazyConnectOutcome>, [string]>(
      () => Promise.resolve(outcome(false, '工厂不可用')),
    );
    const coordinator = createBuiltinLazyCoordinator({
      connect,
      now: () => now,
      failureRetryCooldownMs: 30_000,
    });

    const failed = await coordinator.ensure('builtin.a');
    expect(failed.state).toBe('failed');
    expect(failed.error).toBe('工厂不可用');

    const skipped = await coordinator.ensure('builtin.a');
    expect(skipped.state).toBe('failed');
    expect(connect).toHaveBeenCalledTimes(1);

    now += 30_001;
    await coordinator.ensure('builtin.a');
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it('失败后可强制重试成功', async () => {
    const connect = jest
      .fn<Promise<BuiltinLazyConnectOutcome>, [string]>()
      .mockResolvedValueOnce(outcome(false, '首次失败'))
      .mockResolvedValueOnce(outcome(true));
    const coordinator = createBuiltinLazyCoordinator({ connect });

    const failed = await coordinator.ensure('builtin.a');
    expect(failed.state).toBe('failed');

    const retried = await coordinator.ensure('builtin.a', { force: true });
    expect(retried.state).toBe('ready');
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it('重置后回到 idle 并清空错误', async () => {
    const connect = jest.fn<Promise<BuiltinLazyConnectOutcome>, [string]>(
      () => Promise.resolve(outcome(false, '失败')),
    );
    const coordinator = createBuiltinLazyCoordinator({ connect });

    await coordinator.ensure('builtin.a');
    expect(coordinator.getState('builtin.a').state).toBe('failed');

    coordinator.reset('builtin.a');
    expect(coordinator.getState('builtin.a').state).toBe('idle');
    expect(coordinator.getState('builtin.a').error).toBeUndefined();
  });

  it('有界等待在连接就绪时返回 ready', async () => {
    const connect = jest.fn<Promise<BuiltinLazyConnectOutcome>, [string]>(
      () => Promise.resolve(outcome(true)),
    );
    const coordinator = createBuiltinLazyCoordinator({ connect });

    const result = await coordinator.ensureWithin('builtin.a', 1_000);
    expect(result.state).toBe('ready');
    expect(result.toolCount).toBe(2);
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('有界等待超时显式返回 timeout 且底层单飞连接继续', async () => {
    const deferred: { resolve?: (value: BuiltinLazyConnectOutcome) => void } = {};
    const connect = jest.fn<Promise<BuiltinLazyConnectOutcome>, [string]>(
      () =>
        new Promise<BuiltinLazyConnectOutcome>((resolve) => {
          deferred.resolve = resolve;
        }),
    );
    const coordinator = createBuiltinLazyCoordinator({ connect });

    const timedOut = await coordinator.ensureWithin('builtin.a', 10);
    expect(timedOut.state).toBe('timeout');
    expect(coordinator.getState('builtin.a').state).toBe('connecting');
    expect(connect).toHaveBeenCalledTimes(1);

    // info 超时后并发等待复用同一在途连接
    const first = coordinator.ensureWithin('builtin.a', 1_000);
    const second = coordinator.ensureWithin('builtin.a', 1_000);
    expect(connect).toHaveBeenCalledTimes(1);
    deferred.resolve?.(outcome(true));
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult.state).toBe('ready');
    expect(secondResult.state).toBe('ready');
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('有界等待连接失败时返回 failed 与原因', async () => {
    const connect = jest.fn<Promise<BuiltinLazyConnectOutcome>, [string]>(
      () => Promise.resolve(outcome(false, '工厂不可用')),
    );
    const coordinator = createBuiltinLazyCoordinator({ connect });

    const result = await coordinator.ensureWithin('builtin.a', 1_000);
    expect(result.state).toBe('failed');
    expect(result.error).toBe('工厂不可用');
  });
});
