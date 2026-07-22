// info KnowledgeLockManager 单元测试
// info 测试：正常执行、同 baseId 互斥、不同 baseId 并行、超时机制
import { KnowledgeLockManager } from '../KnowledgeLockManager';

describe('KnowledgeLockManager', () => {
  let lockManager: KnowledgeLockManager;

  beforeEach(() => {
    // 每个测试用例前获取新的单例实例并清空
    lockManager = KnowledgeLockManager.getInstance();
    lockManager.clear();
  });

  // 测试：runExclusive 正常执行返回结果
  it('应正常执行并返回结果', async () => {
    const result = await lockManager.runExclusive(1, async () => {
      return 'hello';
    });
    expect(result).toBe('hello');
  });

  // 测试：同一 baseId 并发执行时互斥
  it('同一 baseId 应串行执行', async () => {
    const executionOrder: number[] = [];

    // 创建两个并发任务，同一 baseId
    const task1 = lockManager.runExclusive(1, async () => {
      executionOrder.push(1);
      // 模拟异步操作
      await new Promise((resolve) => setTimeout(resolve, 50));
      executionOrder.push(2);
    });

    const task2 = lockManager.runExclusive(1, async () => {
      executionOrder.push(3);
      await new Promise((resolve) => setTimeout(resolve, 10));
      executionOrder.push(4);
    });

    await Promise.all([task1, task2]);

    // 验证执行顺序：task1 的 push 应在 task2 的 push 之前完整执行
    // 由于互斥锁，task1 完成后 task2 才能开始
    expect(executionOrder).toEqual([1, 2, 3, 4]);
  });

  // 测试：不同 baseId 可并行执行
  it('不同 baseId 应并行执行', async () => {
    // 使用共享状态变量跟踪并行度，避免依赖时序假设
    let task1Running = false;
    let task2RanWhileTask1Running = false;

    const task1 = lockManager.runExclusive(1, async () => {
      task1Running = true;
      // 等待一段时间确保 task2 有机会执行
      await new Promise((resolve) => setTimeout(resolve, 50));
      task1Running = false;
    });

    const task2 = lockManager.runExclusive(2, async () => {
      // 如果 task1 正在运行，说明两个任务并行执行
      if (task1Running) {
        task2RanWhileTask1Running = true;
      }
    });

    await Promise.all([task1, task2]);

    // 验证 task2 在 task1 运行期间被执行（并行）
    expect(task2RanWhileTask1Running).toBe(true);
  });

  // 测试：超时机制抛出错误
  it('超时时应抛出 Lock timeout 错误', async () => {
    // 先获取锁，使后续 acquire 阻塞
    const lockPromise = lockManager.runExclusive(1, async () => {
      // 持有锁 500ms，足够让超时测试触发
      await new Promise((resolve) => setTimeout(resolve, 500));
    });

    // 确保锁已被获取
    await new Promise((resolve) => setTimeout(resolve, 10));

    // 第二个任务使用 50ms 极短超时，应超时抛出异常
    await expect(
      lockManager.runExclusive(
        1,
        async () => {
          return 'should not run';
        },
        50, // 50ms 超时
      ),
    ).rejects.toThrow('timeout while waiting for mutex to become available');

    // 等待第一个任务完成
    await lockPromise;
  });

  // 测试：getLockCount 返回正确数量
  it('getLockCount 应返回正确锁数量', async () => {
    expect(lockManager.getLockCount()).toBe(0);

    // 获取一个锁
    const promise1 = lockManager.runExclusive(1, async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    // 轮询等待锁被获取（替代固定 setTimeout 的时序假设）
    await waitForLockCount(lockManager, 1);

    // 此时锁应被持有
    expect(lockManager.getLockCount()).toBe(1);

    await promise1;

    // 锁释放后，count 应为 0
    expect(lockManager.getLockCount()).toBe(0);
  });

  // 测试：clear 应清空所有锁
  it('clear 应清空所有锁', async () => {
    await lockManager.runExclusive(1, async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    // 使用后仍有 Mutex 实例在 Map 中，但 isLocked() 为 false
    // 注意：getLockCount 在锁释放后为 0
    lockManager.clear();

    // clear 后，重新使用应正常工作
    const result = await lockManager.runExclusive(1, async () => {
      return 'after clear';
    });
    expect(result).toBe('after clear');
  });
});

/**
 * 轮询等待 getLockCount 达到预期值
 * @param manager 锁管理器实例
 * @param expectedCount 期望的锁数量
 * @param timeout 超时时间（毫秒），默认 1000ms
 */
async function waitForLockCount(
  manager: KnowledgeLockManager,
  expectedCount: number,
  timeout = 1000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (manager.getLockCount() === expectedCount) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`等待锁数量 ${expectedCount} 超时`);
}
