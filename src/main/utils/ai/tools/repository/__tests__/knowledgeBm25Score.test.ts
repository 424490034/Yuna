/**
 * bm25 原始分归一化单元测试（覆盖边界与不变量：观测行为，不依赖 SQLite）
 */
import { normalizeBm25Scores } from '../knowledgeBm25Score';

describe('normalizeBm25Scores', () => {
  it('空输入返回空数组', () => {
    expect(normalizeBm25Scores([])).toEqual([]);
  });

  it('单条命中归一为 1（唯一结果即最相关，须能通过常规阈值）', () => {
    expect(normalizeBm25Scores([-3.2])).toEqual([1]);
  });

  it('bm25 越负（越相关）归一后分越高（保序性不变量）', () => {
    // info SQL 已按 ASC 排序：-10 最相关、-5 次之、-1 最弱
    const out = normalizeBm25Scores([-10, -5, -1]);
    expect(out[0]).toBe(1);
    expect(out[1]).toBeCloseTo(0.5, 6);
    expect(out[2]).toBeCloseTo(0.1, 6);
    // info 单调递减：下游按分数降序排序等价于按 bm25 升序
    expect(out[0]).toBeGreaterThan(out[1]);
    expect(out[1]).toBeGreaterThan(out[2]);
  });

  it('全部结果恒正（bm25 原始值为负，归一后不可再为负或零）', () => {
    const out = normalizeBm25Scores([-10, -5, -1, -0.2]);
    expect(out.every((s) => s > 0)).toBe(true);
  });

  it('输出值域落在 (0, 1]', () => {
    const out = normalizeBm25Scores([-100, -50, -1, -0.001]);
    for (const s of out) {
      expect(s).toBeGreaterThan(0);
      expect(s).toBeLessThanOrEqual(1);
    }
  });

  it('原始分全为 0（无区分度）时统一给 1，不产出 0 分（全 0 会被阈值滤掉）', () => {
    expect(normalizeBm25Scores([0, 0, 0])).toEqual([1, 1, 1]);
  });

  it('最大原始分恰为 -0（绝对完美匹配）不触发除零', () => {
    expect(normalizeBm25Scores([-0, -0])).toEqual([1, 1]);
  });

  it('非有限值（NaN / Infinity）按 0 处理，不污染归一化', () => {
    const out = normalizeBm25Scores([-4, NaN, Infinity]);
    expect(out[0]).toBe(1);
    expect(out[1]).toBe(0);
    expect(out[2]).toBe(0);
    expect(Number.isFinite(out[1])).toBe(true);
    expect(Number.isFinite(out[2])).toBe(true);
  });

  it('入参含正数（bm25 理论上不出现）时按绝对值处理，仍产出合法区间', () => {
    const out = normalizeBm25Scores([2, -1]);
    for (const s of out) {
      expect(Number.isFinite(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(1);
    }
  });

  it('不修改入参数组', () => {
    const input = [-10, -5];
    const snapshot = [...input];
    normalizeBm25Scores(input);
    expect(input).toEqual(snapshot);
  });
});