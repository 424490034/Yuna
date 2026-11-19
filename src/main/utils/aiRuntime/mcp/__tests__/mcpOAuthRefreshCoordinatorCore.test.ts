/**
 * @jest-environment node
 */
// info MCP OAuth 共享刷新协调单元测试：合并、取消观察、全部取消中止、截止取消、晚到 rejection 观察
import { McpOAuthRefreshCoordinator } from '../mcpOAuthRefreshCoordinatorCore';

/** 手动控制的等待门 */
function createGate(): { promise: Promise<void>; open: () => void } {
  let open: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

/** 等待微任务与定时器排队 */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('MCP OAuth 共享刷新协调', () => {
  it('同一键并发刷新只执行一次并共享结果', async () => {
    const coordinator = new McpOAuthRefreshCoordinator();
    const gate = createGate();
    const task = jest.fn(async () => {
      await gate.promise;
      return 'ok';
    });
    const first = coordinator.run({ key: 'server-a', task });
    const second = coordinator.run({ key: 'server-a', task });
    gate.open();
    await expect(Promise.all([first, second])).resolves.toEqual(['ok', 'ok']);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('不同键互不合并', async () => {
    const coordinator = new McpOAuthRefreshCoordinator();
    const task = jest.fn(async (signal: AbortSignal) => signal.aborted);
    await Promise.all([
      coordinator.run({ key: 'server-a', task }),
      coordinator.run({ key: 'server-b', task }),
    ]);
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('单个观察者取消不影响其他观察者与共享刷新', async () => {
    const coordinator = new McpOAuthRefreshCoordinator();
    const gate = createGate();
    let taskSignal: AbortSignal | undefined;
    const task = async (signal: AbortSignal): Promise<string> => {
      taskSignal = signal;
      await gate.promise;
      return 'ok';
    };
    const cancelled = new AbortController();
    const first = coordinator.run({ key: 'server-a', task, signal: cancelled.signal });
    const second = coordinator.run({ key: 'server-a', task });
    cancelled.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(taskSignal?.aborted).toBe(false);
    gate.open();
    await expect(second).resolves.toBe('ok');
  });

  it('全部观察者取消后中止共享刷新，且晚到 rejection 被观察', async () => {
    const coordinator = new McpOAuthRefreshCoordinator();
    let taskSignal: AbortSignal | undefined;
    const task = (signal: AbortSignal): Promise<string> => {
      taskSignal = signal;
      return new Promise<string>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    };
    const cancelled = new AbortController();
    const pending = coordinator.run({ key: 'server-a', task, signal: cancelled.signal });
    cancelled.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(taskSignal?.aborted).toBe(true);
    // info 底层任务拒绝已被协调器观察，此轮事件循环不应出现未处理拒绝
    await flush();
  });

  it('超过截止时间中止刷新并返回超时错误', async () => {
    const coordinator = new McpOAuthRefreshCoordinator();
    let taskSignal: AbortSignal | undefined;
    const task = (signal: AbortSignal): Promise<string> => {
      taskSignal = signal;
      return new Promise<string>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    };
    await expect(
      coordinator.run({ key: 'server-a', task, deadlineMs: 10 }),
    ).rejects.toMatchObject({ name: 'McpOAuthRefreshTimeoutError' });
    expect(taskSignal?.aborted).toBe(true);
    await flush();
  });

  it('已取消的调用不创建也不接管共享刷新', async () => {
    const coordinator = new McpOAuthRefreshCoordinator();
    const task = jest.fn(async () => 'ok');
    const cancelled = new AbortController();
    cancelled.abort();
    await expect(
      coordinator.run({ key: 'server-a', task, signal: cancelled.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(task).not.toHaveBeenCalled();
  });

  it('已取消的调用不接管他人发起的共享刷新', async () => {
    const coordinator = new McpOAuthRefreshCoordinator();
    const gate = createGate();
    let sharedSignal: AbortSignal | undefined;
    const task = (signal: AbortSignal): Promise<string> => {
      sharedSignal = signal;
      return gate.promise.then(() => 'ok');
    };
    const owner = coordinator.run({ key: 'server-a', task });
    const cancelled = new AbortController();
    cancelled.abort();
    await expect(
      coordinator.run({ key: 'server-a', task, signal: cancelled.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(sharedSignal?.aborted).toBe(false);
    gate.open();
    await expect(owner).resolves.toBe('ok');
  });

  it('取消后底层任务晚到拒绝不产生未处理拒绝', async () => {
    const coordinator = new McpOAuthRefreshCoordinator();
    const unhandled: unknown[] = [];
    const listener = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', listener);
    try {
      const task = (signal: AbortSignal): Promise<string> =>
        new Promise<string>((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
      const cancelled = new AbortController();
      const pending = coordinator.run({ key: 'server-a', task, signal: cancelled.signal });
      cancelled.abort();
      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      await flush();
      await flush();
      expect(unhandled).toHaveLength(0);
    } finally {
      process.off('unhandledRejection', listener);
    }
  });
});
