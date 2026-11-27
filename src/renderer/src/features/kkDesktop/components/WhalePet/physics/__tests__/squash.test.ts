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

  it('回弹段末端曲线本身收敛 1（elapsed=220-ε 容差 1e-9）', () => {
    // 曲线在 p2→1 时精确收敛 1，不依赖边界 clamp
    expect(Math.abs(squashScale(900, SQUASH_MS - 1e-9, false) - 1)).toBeLessThan(1e-9);
    // 接近末端帧（219ms）也无可见跳变
    expect(Math.abs(squashScale(900, 219, false) - 1)).toBeLessThan(0.01);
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

  it('过冲段最大值≈1.12（全段扫描峰值）', () => {
    // 在回弹段内以 0.25ms 步长扫描取 scaleY 最大值，峰值应恒为 1.12
    let peak = 0;
    for (let t = 99; t <= 219.9; t += 0.25) {
      peak = Math.max(peak, squashScale(900, t, false));
    }
    expect(peak).toBeCloseTo(1.12, 3);
  });

  it('不同深度下过冲峰值仍恒为 1.12', () => {
    // depth=0.75（低速落地）与 depth=0.55（高速落地）峰值一致
    for (const speed of [10, 5000]) {
      let peak = 0;
      for (let t = 99; t <= 219.9; t += 0.25) {
        peak = Math.max(peak, squashScale(speed, t, false));
      }
      expect(peak).toBeCloseTo(1.12, 3);
    }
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

  it('落地速度边界值：恰 = 300 / 1500 为映射端点', () => {
    // 恰 = SQUASH_SPEED_MIN=300 → 深度 0.75（speedRatio=0）
    expect(squashScale(300, 99, false)).toBeCloseTo(SQUASH_DEPTH_MAX, 6);
    // 恰 = SQUASH_SPEED_MAX=1500 → 深度 0.55（speedRatio=1）
    expect(squashScale(1500, 99, false)).toBeCloseTo(SQUASH_DEPTH_MIN, 6);
  });
});
