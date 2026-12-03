/**
 * petDriverTick — 桌宠物理驱动器单帧纯逻辑（无 React、可独立测试）。
 *
 * 单帧流程：逐实例推进（暂停冻结 / 拖拽弹簧或刚性跟手 / 自由重力积分）
 * → 两两 AABB 互撞（速度交换 + 位置分离防粘连）。
 *
 * 输入实例快照数组与帧间隔，输出推进后的新数组；不修改入参。
 */
import {
  Bounds,
  PetBody,
  PetPhysicsConfigInput,
  RESTING_VX,
  RESTING_VY,
} from '../physics/constants';
import { stepBody } from '../physics/integrate';
import { springStep } from '../physics/spring';
import { resolveCollision } from '../physics/collide';

/** 驱动器实例单帧入参快照 */
export interface PetDriverTickInstance {
  /** 实例唯一 id */
  id: string;
  /** 刚体状态（x/y 为窗口内中心坐标） */
  body: PetBody;
  /** 拖拽中（不受重力，弹簧/刚性跟手） */
  dragging: boolean;
  /** 拖拽目标（窗口内中心坐标；null=尚未收到首个 move，保持不动） */
  dragTarget: { x: number; y: number } | null;
  /** 对外 API 位置目标（非 null 时不受重力，朝目标移动） */
  apiTarget?: { x: number; y: number; mode: 'spring' | 'line' } | null;
  /** 暂停（睡觉/贴边/面板模式；完全冻结） */
  paused: boolean;
  /** 固定位置（不重力下落/不产生自由位移） */
  fixed?: boolean;
}

/** 单帧选项 */
export interface PetDriverTickOptions {
  /** 窗口内可活动边界 */
  bounds: Bounds;
  /** 物理配置（settings.physics） */
  physics: PetPhysicsConfigInput;
}

/** 对外 API 直线移动速度（px/s） */
const LINE_SPEED_PX = 600;

/** 把中心坐标夹取到边界内（半边长余量） */
const clampCenter = (
  x: number,
  y: number,
  size: number,
  bounds: Bounds,
): { x: number; y: number } => {
  // 刚体半边长
  const half = size / 2;
  return {
    x: Math.min(Math.max(x, bounds.minX + half), bounds.maxX - half),
    y: Math.min(Math.max(y, bounds.minY + half), bounds.maxY - half),
  };
};

/** 把刚体位置夹取到边界内（返回新对象） */
const clampBody = (body: PetBody, bounds: Bounds): PetBody => {
  const next = clampCenter(body.x, body.y, body.size, bounds);
  return { ...body, x: next.x, y: next.y };
};

/** 单实例推进：暂停冻结 / 拖拽跟手 / 对外位置移动 / 自由重力积分 */
const tickSingle = (
  inst: PetDriverTickInstance,
  dt: number,
  options: PetDriverTickOptions,
): PetDriverTickInstance => {
  // 暂停或尚未收到拖拽目标：完全冻结
  if (inst.paused || (inst.dragging && !inst.dragTarget)) {
    return { ...inst, body: { ...inst.body } };
  }

  // 拖拽分支：无重力，弹簧或刚性跟手
  if (inst.dragging && inst.dragTarget) {
    const target = inst.dragTarget;
    const body = { ...inst.body };
    if (options.physics.dragSpring) {
      // 过阻尼弹簧跟手（dt ≤ DT_MAX 由驱动器 rAF 保证）
      body.vx = springStep(body.vx, body.x, target.x, dt, 1);
      body.vy = springStep(body.vy, body.y, target.y, dt, 1);
      body.x += body.vx * dt;
      body.y += body.vy * dt;
    } else {
      // 刚性贴鼠标：位置直达目标，速度按单帧位移反推
      const next = clampCenter(target.x, target.y, body.size, options.bounds);
      body.vx = dt > 0 ? (next.x - body.x) / dt : 0;
      body.vy = dt > 0 ? (next.y - body.y) / dt : 0;
      body.x = next.x;
      body.y = next.y;
    }
    return { ...inst, body: clampBody(body, options.bounds) };
  }

  // 对外 API 位置分支：不受重力，spring 弹簧跟随 / line 匀速直线逼近
  if (inst.apiTarget) {
    const target = inst.apiTarget;
    const body = { ...inst.body };
    if (target.mode === 'spring') {
      body.vx = springStep(body.vx, body.x, target.x, dt, 1);
      body.vy = springStep(body.vy, body.y, target.y, dt, 1);
      body.x += body.vx * dt;
      body.y += body.vy * dt;
    } else {
      // 匀速直线：固定速度朝目标推进，单帧不越过目标
      const dx = target.x - body.x;
      const dy = target.y - body.y;
      const dist = Math.hypot(dx, dy);
      const step = LINE_SPEED_PX * dt;
      if (dist <= step || dist === 0) {
        body.x = target.x;
        body.y = target.y;
        body.vx = 0;
        body.vy = 0;
      } else {
        body.vx = (dx / dist) * LINE_SPEED_PX;
        body.vy = (dy / dist) * LINE_SPEED_PX;
        body.x += body.vx * dt;
        body.y += body.vy * dt;
      }
    }
    return { ...inst, body: clampBody(body, options.bounds) };
  }

  // 固定位置：拖拽/API 之外的自由运动全部冻结，保持落点不重力下坠
  if (inst.fixed) {
    const body = clampBody(inst.body, options.bounds);
    return { ...inst, body: { ...body, vx: 0, vy: 0, resting: true } };
  }

  // 自由运动：重力积分 + 边界接触（resting 由 stepBody 判定）
  return { ...inst, body: stepBody(inst.body, options.bounds, options.physics, dt) };
};

/** AABB 双轴是否重叠 */
const isOverlapping = (a: PetBody, b: PetBody): boolean => {
  // 半边长之和
  const halfSum = (a.size + b.size) / 2;
  return Math.abs(a.x - b.x) < halfSum && Math.abs(a.y - b.y) < halfSum;
};

/** 互撞获得显著速度时解除静止（静止刚体下一帧会清零速度，需先醒） */
const wakeIfMoving = (body: PetBody): PetBody => {
  if (body.resting && (Math.abs(body.vx) > RESTING_VX || Math.abs(body.vy) > RESTING_VY)) {
    return { ...body, resting: false };
  }
  return body;
};

/** 两两互撞：速度交换 + 沿 x 法向位置分离（防粘连）；拖拽/暂停实例不参与 */
const resolvePairCollisions = (
  list: PetDriverTickInstance[],
  bounds: Bounds,
): PetDriverTickInstance[] => {
  // 输出副本（逐对就地替换）
  const out = list.map((inst) => ({ ...inst }));
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i];
      const b = out[j];
      if (a.dragging || a.paused || b.dragging || b.paused) {
        continue;
      }
      if (!isOverlapping(a.body, b.body)) {
        continue;
      }
      // 速度按一维动量公式交换（e=0.995，质量∝size²）
      const [na, nb] = resolveCollision(a.body, b.body);
      // 位置分离：把 x 向重叠量对半推开（dx=0 时 a 向右 b 向左）
      const halfSum = (a.body.size + b.body.size) / 2;
      const dx = b.body.x - a.body.x;
      const overlapX = halfSum - Math.abs(dx);
      const sign = dx > 0 ? 1 : -1;
      const sepA = { ...na, x: na.x - (overlapX / 2) * sign };
      const sepB = { ...nb, x: nb.x + (overlapX / 2) * sign };
      out[i] = { ...a, body: wakeIfMoving(clampBody(sepA, bounds)) };
      out[j] = { ...b, body: wakeIfMoving(clampBody(sepB, bounds)) };
    }
  }
  return out;
};

/** 推进所有实例一帧：逐实例积分 → 两两互撞（分离） */
export function tickPetDriverInstances(
  instances: PetDriverTickInstance[],
  dt: number,
  options: PetDriverTickOptions,
): PetDriverTickInstance[] {
  // 逐实例推进（暂停/拖拽/自由分支）
  const stepped = instances.map((inst) => tickSingle(inst, dt, options));
  // 互撞开关关闭时跳过
  if (!options.physics.petCollision) {
    return stepped;
  }
  return resolvePairCollisions(stepped, options.bounds);
}
