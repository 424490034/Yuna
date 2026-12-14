/**
 * autoResumeFenceCore 单测：中止闸门置位 / 解除 / 空 id 语义
 */

import { createAutoResumeFence } from '../autoResumeFenceCore';

describe('autoResumeFenceCore', () => {
  it('置位后可查询并读到原因', () => {
    const fence = createAutoResumeFence();
    fence.set('t1', '用户中止', 1000);
    expect(fence.isFenced('t1')).toBe(true);
    expect(fence.reasonOf('t1')).toBe('用户中止');
  });

  it('解除返回是否原本置位', () => {
    const fence = createAutoResumeFence();
    fence.set('t1', '用户中止');
    expect(fence.clear('t1')).toBe(true);
    expect(fence.isFenced('t1')).toBe(false);
    expect(fence.clear('t1')).toBe(false);
  });

  it('线程间互不影响', () => {
    const fence = createAutoResumeFence();
    fence.set('t1', '用户中止');
    expect(fence.isFenced('t2')).toBe(false);
  });

  it('空 id 一律 no-op', () => {
    const fence = createAutoResumeFence();
    fence.set('   ', '用户中止');
    expect(fence.isFenced('')).toBe(false);
    expect(fence.clear('')).toBe(false);
    expect(fence.reasonOf('')).toBeNull();
  });

  it('clearAll 清空全部', () => {
    const fence = createAutoResumeFence();
    fence.set('t1', 'a');
    fence.set('t2', 'b');
    fence.clearAll();
    expect(fence.isFenced('t1')).toBe(false);
    expect(fence.isFenced('t2')).toBe(false);
  });
});
