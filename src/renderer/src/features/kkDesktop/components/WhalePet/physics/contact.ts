/**
 * physics/contact — AABB 边界接触响应（纯函数）。
 *
 * 法向按 restitution 反弹，切向按 groundFriction 指数衰减；
 * top 反弹受 physics.ceilingBounce 开关控制。
 */
import { PetPhysicsConfigInput } from './constants';

/** 接触面方向 */
export type ContactSide = 'left' | 'right' | 'top' | 'bottom';

/** 接触响应结果（法向反弹 + 切向摩擦后的速度） */
export interface ContactVelocity {
  /** 响应后水平速度 */
  vx: number;
  /** 响应后垂直速度 */
  vy: number;
}

/**
 * 处理单次边界接触：法向反弹 restitution、切向摩擦 groundFriction。
 * 调用方负责先把位置 clamp 到边界，再传入撞前速度。
 */
export function resolveContact(
  vx: number,
  vy: number,
  side: ContactSide,
  physics: PetPhysicsConfigInput,
  dt: number,
): ContactVelocity {
  // 输出速度（初始为入参值）
  let outVx = vx;
  let outVy = vy;

  // 按接触面分别处理法向与切向
  if (side === 'left') {
    // 左墙：仅当还在向墙运动时反弹
    if (outVx < 0) {
      outVx = -outVx * physics.restitution;
    }
  } else if (side === 'right') {
    // 右墙：仅当还在向墙运动时反弹
    if (outVx > 0) {
      outVx = -outVx * physics.restitution;
    }
  } else if (side === 'top') {
    // 触顶：受 ceilingBounce 开关控制，关闭时 clamp 不反弹
    if (outVy < 0) {
      outVy = physics.ceilingBounce ? -outVy * physics.restitution : 0;
    }
  } else {
    // 地面：法向反弹 + 切向水平摩擦指数衰减
    if (outVy > 0) {
      outVy = -outVy * physics.restitution;
    }
    outVx *= Math.exp(-physics.groundFriction * dt);
  }

  return { vx: outVx, vy: outVy };
}
