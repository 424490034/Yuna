// info KnowledgeLockManager 单元测试

import { KnowledgeLockManager } from '../KnowledgeLockManager';

describe('KnowledgeLockManager', () => {
  let lockManager: KnowledgeLockManager;

  beforeEach(() => {
    lockManager = new KnowledgeLockManager();
  });

  afterEach(() => {
    lockManager.destroy();
  });

  // info 应在锁内执行任务
  it('should execute task within lock', async () => {
    const result = await lockManager.withBaseMutationLock('base-1', async () => {
      return 'task-result';
    });
    expect(result).toBe('task-result');
  });

  // info 同一 base 的多个任务应串行执行
  it('should serialize tasks for the same base', async () => {
    const executionOrder: number[] = [];

    const task1 = lockManager.withBaseMutationLock('base-1', async () => {
      await new Promise((r) => setTimeout(r, 50));
      executionOrder.push(1);
    });

    const task2 = lockManager.withBaseMutationLock('base-1', async () => {
      executionOrder.push(2);
    });

    await Promise.all([task1, task2]);
    expect(executionOrder).toEqual([1, 2]);
  });

  // info 不同 base 的任务应并行执行
  it('should allow parallel execution for different bases', async () => {
    const executionOrder: number[] = [];

    const task1 = lockManager.withBaseMutationLock('base-1', async () => {
      await new Promise((r) => setTimeout(r, 50));
      executionOrder.push(1);
    });

    const task2 = lockManager.withBaseMutationLock('base-2', async () => {
      executionOrder.push(2);
    });

    await Promise.all([task1, task2]);
    // info 任务 2 不需要等待锁，应在任务 1 之前完成
    expect(executionOrder[0]).toBe(2);
    expect(executionOrder[1]).toBe(1);
  });

  // info 释放锁后应允许后续任务执行
  it('should allow subsequent tasks after lock release', async () => {
    await lockManager.withBaseMutationLock('base-1', async () => {
      // info 占用锁
    });

    const result = await lockManager.withBaseMutationLock('base-1', async () => {
      return 'second-task';
    });
    expect(result).toBe('second-task');
  });

  // info 任务抛出异常时应释放锁
  it('should release lock even if task throws', async () => {
    await expect(
      lockManager.withBaseMutationLock('base-1', async () => {
        throw new Error('task-error');
      }),
    ).rejects.toThrow('task-error');

    // info 锁应已释放，后续任务可执行
    const result = await lockManager.withBaseMutationLock('base-1', async () => {
      return 'after-error';
    });
    expect(result).toBe('after-error');
  });

  // info 初始活跃锁数量应为 0
  it('should start with zero active locks', () => {
    expect(lockManager.activeLockCount).toBe(0);
  });

  // info 锁使用后应增加活跃锁计数
  it('should track active lock count', async () => {
    await lockManager.withBaseMutationLock('base-1', async () => {
      expect(lockManager.activeLockCount).toBe(1);
    });
  });

  // info 销毁后不应有活跃锁
  it('should clear all locks on destroy', () => {
    lockManager.destroy();
    expect(lockManager.activeLockCount).toBe(0);
  });
});