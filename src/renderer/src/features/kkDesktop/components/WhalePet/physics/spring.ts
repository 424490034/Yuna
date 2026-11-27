/**
 * physics/spring — 过阻尼拖拽弹簧单步（纯函数）。
 *
 * 公式：v + ((target-x)*K - v*C)*power*dt，K/C 为弹簧刚度与阻尼，
 * power 为配置倍率（拖拽弹簧关闭时传 0 即速度不变）。
 *
 * 注意：显式欧拉未夹取 dt——调用方须保证 dt ≤ DT_MAX（或自行子步），
 * 过大 dt 会使 K 项发散。
 */
import { DRAG_SPRING_C, DRAG_SPRING_K } from './constants';

/**
 * 推进拖拽弹簧一个时间步，返回新速度。
 * ζ = C/(2√K) ≈ 1.06 过阻尼，无振荡回弹。
 */
export function springStep(v: number, x: number, target: number, dt: number, power: number): number {
  // 弹簧回复力与阻尼力的合成冲量
  return v + ((target - x) * DRAG_SPRING_K - v * DRAG_SPRING_C) * power * dt;
}
