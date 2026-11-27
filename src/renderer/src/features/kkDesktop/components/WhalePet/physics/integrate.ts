/**
 * physics/integrate — 半隐式欧拉积分 + 子步防穿透（纯函数）。
 *
 * 单帧流程：dt 夹取 → 按最大位移拆分子步 → 子步内先更新速度再位移，
 * 每子步做边界接触响应与静止判定。
 *
 * 注意：resting 早退不校验 bounds 变化——窗口 resize 后宠物可能
 * 悬空或越界，需调用方主动解除 resting（Task 6 接线负责）。
 */
import {
  DT_MAX,
  RESTING_VX,
  RESTING_VY,
  SUBSTEP_MAX,
  SUBSTEP_PX,
  Bounds,
  PetBody,
  PetPhysicsConfigInput,
} from './constants';
import { ContactSide, resolveContact } from './contact';

/**
 * 计算单帧子步数：按最大单轴位移除以 SUBSTEP_PX 向上取整，
 * 下限 1、上限 SUBSTEP_MAX。
 */
export function computeSubstepCount(vx: number, vy: number, dt: number): number {
  // 单帧最大单轴位移（px）
  const maxDisp = Math.max(Math.abs(vx), Math.abs(vy)) * dt;
  return Math.min(SUBSTEP_MAX, Math.max(1, Math.ceil(maxDisp / SUBSTEP_PX)));
}

/**
 * 推进单个刚体一个时间步：半隐式欧拉 + 子步防穿透。
 * x/y 为刚体中心坐标，size 为边长；resting 时保持静止（不累积重力）。
 */
export function stepBody(
  body: PetBody,
  bounds: Bounds,
  physics: PetPhysicsConfigInput,
  dt: number,
): PetBody {
  // 静止刚体直接归零速度返回，避免重力累积抖动
  if (body.resting) {
    return { ...body, vx: 0, vy: 0 };
  }

  // 时间步长夹取到 DT_MAX
  const clampedDt = Math.min(Math.max(dt, 0), DT_MAX);
  // 子步数与子步时长
  const substeps = computeSubstepCount(body.vx, body.vy, clampedDt);
  const stepDt = clampedDt / substeps;
  // 刚体半边长
  const half = body.size / 2;

  // 可变状态（局部副本，保持纯函数）
  let x = body.x;
  let y = body.y;
  let vx = body.vx;
  let vy = body.vy;
  let resting = false;

  // 子步循环：每子步积分一次并做接触响应
  for (let i = 0; i < substeps; i++) {
    // 半隐式欧拉：先更新速度
    vy += physics.gravity * stepDt;
    // 再按新速度位移
    x += vx * stepDt;
    y += vy * stepDt;

    // 水平越界检测
    let sideH: ContactSide | null = null;
    if (x - half < bounds.minX) {
      x = bounds.minX + half;
      sideH = 'left';
    } else if (x + half > bounds.maxX) {
      x = bounds.maxX - half;
      sideH = 'right';
    }

    // 垂直越界检测
    let sideV: ContactSide | null = null;
    if (y - half < bounds.minY) {
      y = bounds.minY + half;
      sideV = 'top';
    } else if (y + half > bounds.maxY) {
      y = bounds.maxY - half;
      sideV = 'bottom';
    }

    // 水平接触响应
    if (sideH !== null) {
      const resolved = resolveContact(vx, vy, sideH, physics, stepDt);
      vx = resolved.vx;
      vy = resolved.vy;
    }

    // 垂直接触响应
    if (sideV !== null) {
      const resolved = resolveContact(vx, vy, sideV, physics, stepDt);
      vx = resolved.vx;
      vy = resolved.vy;
      // 贴地低速判静止
      if (sideV === 'bottom' && Math.abs(vx) <= RESTING_VX && Math.abs(vy) <= RESTING_VY) {
        vx = 0;
        vy = 0;
        resting = true;
      }
    }
  }

  return { x, y, vx, vy, size: body.size, resting };
}
