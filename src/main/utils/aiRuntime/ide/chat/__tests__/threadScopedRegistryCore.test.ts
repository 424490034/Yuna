/**
 * 线程级容量受限注册表测试 — FIFO 淘汰、线程删除回收与容量兜底。
 */

import { createThreadScopedRegistry } from '../threadScopedRegistryCore';

describe('createThreadScopedRegistry 线程级容量受限注册表', () => {
  it('超过容量时按写入顺序 FIFO 淘汰最早线程', () => {
    const registry = createThreadScopedRegistry<number>(2);
    registry.set('thread-a', 1);
    registry.set('thread-b', 2);
    registry.set('thread-c', 3);

    expect(registry.size).toBe(2);
    expect(registry.has('thread-a')).toBe(false);
    expect(registry.get('thread-b')).toBe(2);
    expect(registry.get('thread-c')).toBe(3);
  });

  it('重复写入同一线程刷新位置且容量不增长', () => {
    const registry = createThreadScopedRegistry<number>(2);
    registry.set('thread-a', 1);
    registry.set('thread-b', 2);
    registry.set('thread-a', 11);
    registry.set('thread-c', 3);

    // info thread-a 因刷新进入队尾，最旧的 thread-b 被淘汰
    expect(registry.get('thread-a')).toBe(11);
    expect(registry.has('thread-b')).toBe(false);
    expect(registry.size).toBe(2);
  });

  it('线程删除后条目与容量计数同步回收', () => {
    const registry = createThreadScopedRegistry<true>(10);
    registry.set('thread-a', true);
    registry.set('thread-b', true);

    registry.delete('thread-a');

    expect(registry.has('thread-a')).toBe(false);
    expect(registry.has('thread-b')).toBe(true);
    expect(registry.size).toBe(1);
  });

  it('清空后条目与容量计数归零', () => {
    const registry = createThreadScopedRegistry<number>(10);
    registry.set('thread-a', 1);
    registry.set('thread-b', 2);

    registry.clear();

    expect(registry.size).toBe(0);
    expect(registry.has('thread-a')).toBe(false);
    expect(registry.get('thread-b')).toBeUndefined();
  });

  it('非法容量回退为至少 1，保证注册表有界', () => {
    const registry = createThreadScopedRegistry<number>(0);
    registry.set('thread-a', 1);
    registry.set('thread-b', 2);

    expect(registry.size).toBe(1);
    expect(registry.has('thread-b')).toBe(true);
  });
});
