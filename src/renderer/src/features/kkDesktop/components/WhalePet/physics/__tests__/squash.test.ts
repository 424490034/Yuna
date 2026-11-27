/**
 * physics/squash 单元测试 —— 落地挤压曲线。
 */
import { squashScale } from '../squash';
import { SQUASH_DEPTH_MAX, SQUASH_DEPTH_MIN, SQUASH_MS } from '../constants';

describe('physics/squash', () => {
  it('landSpeed=900, elapsed=99ms(45%) → scaleY≈压缩深度 0.65', () => {
    const out = squashScale(900, 99, false);
    expect(out).toBeCloseTo(0.65, 3);
  });

  it('elapsed=220ms → 回弹完成 ≈1.0', () => {
    expect(squashScale(900, SQUASH_MS, false)).toBeCloseTo(1, 6);
  });

  it('reducedMotion=true 恒为 1', () => {
    expect(squashScale(900, 50, true)).toBe(1);
    expect(squashScale(1500, 99, true)).toBe(1);
  });

  it('回弹段在 1 与深度之间平滑过渡', () => {
    const out = squashScale(900, 110, false);
    expect(out).toBeGreaterThan(0.65);
    expect(out).toBeLessThan(1);
  });

  it('easeOutBack 过冲峰值≈1.12', () => {
    // f 峰值出现在 p≈0.564 → elapsed≈99+121*0.564≈167
    const out = squashScale(900, 167, false);
    expect(out).toBeCloseTo(1.12, 2);
  });

  it('elapsed 超界（0 / 大于总时长）返回 1', () => {
    expect(squashScale(900, 0, false)).toBe(1);
    expect(squashScale(900, 300, false)).toBe(1);
  });

  it('落地速度越深挤压越深（速度映射线性）', () => {
    // 低于 300 → 深度上限 0.75
    expect(squashScale(10, 99, false)).toBeCloseTo(SQUASH_DEPTH_MAX, 6);
    // 高于 1500 → 深度下限 0.55
    expect(squashScale(5000, 99, false)).toBeCloseTo(SQUASH_DEPTH_MIN, 6);
    // 中间速度按线性插值
    expect(squashScale(1200, 99, false)).toBeCloseTo(0.6, 6);
  });
});
