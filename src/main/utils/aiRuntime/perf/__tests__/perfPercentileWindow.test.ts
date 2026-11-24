/**
 * 有界分位窗口测试：nearest-rank 分位、环形淘汰、非法样本过滤与非法容量
 */

import {
  DEFAULT_PERCENTILE_WINDOW_CAPACITY,
  PerfPercentileWindow,
  computePercentile,
} from '../perfPercentileWindow';

describe('computePercentile', () => {
  it('空集合返回 0', () => {
    expect(computePercentile([], 0.95)).toBe(0);
  });

  it('按 nearest-rank 取 P95 边界', () => {
    const twenty = Array.from({ length: 20 }, (_, index) => index + 1);
    const hundred = Array.from({ length: 100 }, (_, index) => index + 1);
    expect(computePercentile(twenty, 0.95)).toBe(19);
    expect(computePercentile(hundred, 0.95)).toBe(95);
    expect(computePercentile(hundred, 0.5)).toBe(50);
    expect(computePercentile(hundred, 0)).toBe(1);
    expect(computePercentile(hundred, 1)).toBe(100);
  });

  it('不修改原始样本顺序', () => {
    const values = [5, 1, 4, 2, 3];
    expect(computePercentile(values, 0.5)).toBe(3);
    expect(values).toEqual([5, 1, 4, 2, 3]);
  });
});

describe('PerfPercentileWindow', () => {
  it('窗口满后淘汰最旧样本', () => {
    const window = new PerfPercentileWindow(3);
    for (const value of [10, 20, 30, 40]) {
      window.record(value);
    }
    expect(window.size).toBe(3);
    expect(window.readSamples()).toEqual([20, 30, 40]);
    const snapshot = window.snapshot();
    expect(snapshot.count).toBe(3);
    expect(snapshot.min).toBe(20);
    expect(snapshot.max).toBe(40);
    expect(snapshot.p95).toBe(40);
  });

  it('环形缓冲按写入顺序读取且分位随新样本更新', () => {
    const window = new PerfPercentileWindow(5);
    for (const value of [1, 2, 3, 4, 5]) {
      window.record(value);
    }
    expect(window.snapshot().p95).toBe(5);
    window.record(6);
    expect(window.readSamples()).toEqual([2, 3, 4, 5, 6]);
    expect(window.snapshot().p95).toBe(6);
    expect(window.snapshot().p50).toBe(4);
  });

  it('非有限值与负值不进入窗口', () => {
    const window = new PerfPercentileWindow(4);
    expect(window.record(Number.NaN)).toBe(false);
    expect(window.record(Number.POSITIVE_INFINITY)).toBe(false);
    expect(window.record(-1)).toBe(false);
    expect(window.size).toBe(0);
    expect(window.snapshot().count).toBe(0);
  });

  it('clear 清空样本且保留容量', () => {
    const window = new PerfPercentileWindow(2);
    window.record(3);
    window.record(4);
    window.clear();
    expect(window.size).toBe(0);
    expect(window.capacity).toBe(2);
    expect(window.readSamples()).toEqual([]);
  });

  it('非法容量抛错', () => {
    expect(() => new PerfPercentileWindow(0)).toThrow(/容量/);
    expect(() => new PerfPercentileWindow(Number.NaN)).toThrow(/容量/);
  });

  it('默认容量为有界常量', () => {
    const window = new PerfPercentileWindow();
    expect(window.capacity).toBe(DEFAULT_PERCENTILE_WINDOW_CAPACITY);
  });
});
