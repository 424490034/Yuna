/**
 * physics/collide — 双 AABB 互撞（纯函数）。
 *
 * 法向（x 轴）按一维动量公式交换：v1n' = ((m1-e*m2)*v1n+(1+e)*m2*v2n)/(m1+m2)，
 * e = COLLISION_E，质量∝size²；切向分量保留；无重叠时不触发。
 *
 * 注意：仅做速度交换，不做位置分离——持续重叠场景的防粘连
 * （连续帧重复触发互撞且 e≈1 能量几乎不衰减）由调用方（Task 6 接线）处理。
 */
import { COLLISION_E, PetBody } from './constants';

/**
 * 处理两个刚体的 AABB 互撞：x 向为法向、y 向为切向。
 * 仅在两刚体 AABB 重叠时触发，返回新速度数组，不修改入参。
 */
export function resolveCollision(a: PetBody, b: PetBody): [PetBody, PetBody] {
  // AABB 重叠判定（半边长之和）
  const halfSum = (a.size + b.size) / 2;
  const overlapX = Math.abs(a.x - b.x) < halfSum;
  const overlapY = Math.abs(a.y - b.y) < halfSum;

  // 无重叠不触发
  if (!overlapX || !overlapY) {
    return [{ ...a }, { ...b }];
  }

  // 碰撞质量∝size²
  const m1 = a.size * a.size;
  const m2 = b.size * b.size;
  // 恢复系数
  const e = COLLISION_E;
  // 撞前法向速度
  const v1n = a.vx;
  const v2n = b.vx;

  // 一维动量公式（含恢复系数）
  const nv1 = ((m1 - e * m2) * v1n + (1 + e) * m2 * v2n) / (m1 + m2);
  const nv2 = ((m2 - e * m1) * v2n + (1 + e) * m1 * v1n) / (m1 + m2);

  return [
    { ...a, vx: nv1 },
    { ...b, vx: nv2 },
  ];
}
