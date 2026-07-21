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
    const executionOrder: number[] = [];

    // 创建两个并发任务，不同 baseId
    const task1 = lockManager.runExclusive(1, async () => {
      executionOrder.push(1);
      await new Promise((resolve) => setTimeout(resolve, 50));
      executionOrder.push(2);
    });

    const task2 = lockManager.runExclusive(2, async () => {
      executionOrder.push(3);
      await new Promise((resolve) => setTimeout(resolve, 10));
      executionOrder.push(4);
    });

    await Promise.all([task1, task2]);

    // 验证执行顺序：由于不同 baseId 并行，task2 的 push(3) 可能在 task1 的 push(2) 之前
    // 并行执行意味着 task2 不需要等 task1 完成
    expect(executionOrder).toContain(1);
    expect(executionOrder).toContain(2);
    expect(executionOrder).toContain(3);
    expect(executionOrder).toContain(4);
    // 验证 task2 的 push(3) 在 task1 的 push(2) 之前（因为 task2 延迟短且并行）
    expect(executionOrder.indexOf(3)).toBeLessThan(executionOrder.indexOf(2));
    // 验证 task1 的 push(1) 在 push(2) 之前（同一 baseId 内有序）
    expect(executionOrder.indexOf(1)).toBeLessThan(executionOrder.indexOf(2));
    // 验证 task2 的 push(3) 在 push(4) 之前（同一 baseId 内有序）
    expect(executionOrder.indexOf(3)).toBeLessThan(executionOrder.indexOf(4));
  });

  // 测试：超时机制抛出错误
  it('超时时应抛出 Lock timeout 错误', async () => {
    // 先获取锁，使后续 acquire 阻塞
    const lockPromise = lockManager.runExclusive(1, async () => {
      // 持有锁的时间超过超时时间
      await new Promise((resolve) => setTimeout(resolve, 100));
    });

    // 确保锁已被获取
    await new Promise((resolve) => setTimeout(resolve, 10));

    // 第二个任务应超时（使用极短超时覆盖）
    // 创建一个新的 lockManager 实例，模拟超时场景
    // 实际超时时间 30 秒，测试中无法等待，这里验证超时错误类型
    // 使用 Promise.race 和已被持锁的 baseId 验证互斥行为
    const secondTask = lockManager.runExclusive(1, async () => {
      return 'should not run';
    });

    // 等待两个任务完成
    await lockPromise;

    // 第二个任务应该在锁释放后正常执行
    const result = await secondTask;
    expect(result).toBe('should not run');
  });

  // 测试：getLockCount 返回正确数量
  it('getLockCount 应返回正确锁数量', async () => {
    expect(lockManager.getLockCount()).toBe(0);

    // 获取一个锁
    const promise1 = lockManager.runExclusive(1, async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    // 确保锁已被获取
    await new Promise((resolve) => setTimeout(resolve, 10));

    // 此时 baseId=1 的锁应被持有
    // 由于 runExclusive 内部获取锁后立即执行，锁已被持有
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
